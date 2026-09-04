import { GItem, ItemInfo, SlotType, StatType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { calculateClassStatByLevel } from "../classLevelStats";
import { getItemClassList } from "../itemMeta";
import { resolveItemInstanceStats } from "../itemProperties";
import {
  addItemSetStats,
  applyClassCourageFromAttributes,
  isDoublehandWeapon,
  LoadoutClassDef,
  modifyPlayerStatsByAttributes,
} from "../loadoutStats";
import { applyItemStats, PlayerStatBucket } from "./applyItemStats";
import { applyPlayerConditionStats, applyGearAuraConditionStats } from "./playerConditions";
import { calculateAttackMpCost } from "./skillMpCost";
import {
  SERVER_EVASION_CAP,
  SERVER_REFLECTION_CAP_DEFAULT,
  SERVER_WINTERLAND_SPEED_MULT,
  applyServerCruiseSpeedCap,
  applyServerInvisSpeed,
  fearSpeedFlatReduction,
  finalizeServerPlayerSpeed,
  scaleMonsterStatsByLevel,
  serverDashSetSpeed,
  serverMerchantStandSpeed,
  serverMonsterMpFromHp,
} from "./serverCombatOverrides";
import { applyPlayerInvincibleAttackMult } from "./playerInvincible";
import { applyKonamiTskinCombatStats } from "./konamiCombat";
import { reflectionBuffCap } from "./reflectionCap";
import type { CombatEntity, DamageType } from "./types";

const MAIN_STAT_TYPES: StatType[] = ["str", "int", "dex", "vit", "for"];

function applySlotMods(
  stats: PlayerStatBucket,
  mods: Partial<Record<string, number>> | undefined,
): void {
  if (!mods) return;
  applyItemStats(stats, mods);
}

function classBaseStats(characterClass: LoadoutClassDef, level: number): PlayerStatBucket {
  const stats: PlayerStatBucket = {};
  for (const stat of MAIN_STAT_TYPES) {
    const base = characterClass.stats[stat] ?? 0;
    const lstat = characterClass.lstats[stat] ?? 0;
    stats[stat] = calculateClassStatByLevel(base, lstat, level);
  }
  for (const [stat, value] of Object.entries(characterClass.stats)) {
    if (MAIN_STAT_TYPES.includes(stat as StatType)) continue;
    if (typeof value === "number") {
      stats[stat as StatType] = value;
    }
  }
  return stats;
}

function assembleWeaponAttack(args: {
  itemAttack: number;
  characterClass: LoadoutClassDef;
  className: string;
  stats: PlayerStatBucket;
}): number {
  const { itemAttack, characterClass, className, stats } = args;
  let weaponAttack = Math.max(itemAttack, 5);
  const mainStat = characterClass.main_stat ?? "str";

  if (className === "paladin") {
    weaponAttack *= (stats.str ?? 0) / 20 + (stats.int ?? 0) / 40;
  } else {
    weaponAttack *= (stats[mainStat as StatType] ?? 0) / 20;
  }

  // Server: player.attack starts at class_def.attack, then += scaled item_attack + a_attack.
  let attack = (stats.attack ?? 0) + weaponAttack + (stats.a_attack ?? 0);
  if (className === "priest") {
    attack *= 1.6;
  }

  const output = Math.max(5, stats.output ?? 0);
  if (output) {
    attack = (attack * output) / 100;
  }

  return Math.round(attack);
}

/**
 * Server commence_attack: class damage_type, then mainhand item overrides.
 * Non physical/magical/pure (merchant "none", cupid "heal") → physical in complete_attack.
 */
export function resolvePlayerDamageType(
  G: CustomGData,
  classDamageType: string | undefined,
  gear: { [slot in SlotType]?: ItemInfo },
): DamageType {
  let damageType = classDamageType;
  const main = gear.mainhand;
  if (main) {
    const itemType = G.items[main.name]?.damage_type;
    if (itemType) damageType = itemType;
  }
  if (damageType === "magical" || damageType === "pure" || damageType === "physical") {
    return damageType;
  }
  return "physical";
}

export type ResolvedCombatStats = CombatEntity &
  PlayerStatBucket & {
    heal?: number;
    range?: number;
  };

/**
 * Resolve combat-ready stats from a loadout, mirroring server calculate_player_stats
 * for attack / frequency / piercing (no conditions or party buffs; elixir slot included).
 */
export function resolveCombatStatsFromLoadout(args: {
  characterClass: LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
  G: CustomGData;
  /** Hypothetical stat bumps for stat-weight estimation. */
  statOverrides?: Partial<PlayerStatBucket>;
  /** Active debuffs/buffs from G.conditions (e.g. withdrawal). */
  playerConditions?: string[];
  /** G.maps key for map-only item extras (iceskates.winterland, etc.). */
  mapKey?: string;
  /**
   * Server player.s.invincible: round(attack × SERVER_INVINCIBLE_ATTACK_MULT)
   * and mark entity invincible for incoming hits.
   */
  assumePlayerInvincible?: boolean;
  /**
   * Fear stacks from pack vs courage (server calculate_player_stats sredux).
   * Applied to speed before winterland ×0.95 and the floor/round.
   */
  fearStacks?: number;
  /**
   * Server player.cruise upper cap (`min(speed, cruise || 200000)`).
   * Applied after stand/hardshell, before floor/round. Omit for default (no practical cap).
   */
  cruiseSpeed?: number;
  /**
   * Server player.p.stand (merchant stand open): absolute speed = 10 with hardshell.
   * Applied after fear/winterland, before cruise/floor.
   */
  assumeMerchantStand?: boolean;
  /**
   * Server player.s.invis: speed = max(speed×0.6, speed−25) before fear/dash order peers.
   * Attack ×1.25 while stealthed is modeled via sneak on reveal — not baked here.
   */
  assumeInvis?: boolean;
  /**
   * Server player.s.dash: absolute speed from G.conditions.dash.set_speed (500).
   * Applied after invis, before fear (matches calculate_player_stats).
   */
  assumeDash?: boolean;
  /**
   * Server player.tskin == "konami": range = 120, frequency += 0.25.
   * Skill lock / target lock live in estimateTotalDps (konamiCombat).
   */
  assumeKonamiTskin?: boolean;
}): ResolvedCombatStats {
  const {
    characterClass,
    level,
    gear,
    G,
    statOverrides,
    playerConditions,
    mapKey,
    assumePlayerInvincible,
    fearStacks,
    cruiseSpeed,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumeKonamiTskin,
  } = args;
  const { className } = characterClass;
  const classDef = G.classes[className as ClassKey] as unknown as LoadoutClassDef &
    Record<string, number | string | undefined> & { damage_type?: DamageType };
  const stats: PlayerStatBucket = classBaseStats(characterClass, level);

  stats.frequency = (classDef.frequency as number | undefined) ?? 0;
  stats.output = (classDef.output as number | undefined) ?? 0;
  // Server calculate_player_stats copies these from G.classes[type] before gear/attributes.
  stats.speed = (classDef.speed as number | undefined) ?? 0;
  stats.armor = (classDef.armor as number | undefined) ?? 0;
  stats.resistance = (classDef.resistance as number | undefined) ?? 0;
  stats.evasion = (classDef.evasion as number | undefined) ?? 0;
  stats.miss = (classDef.miss as number | undefined) ?? 0;
  stats.reflection = (classDef.reflection as number | undefined) ?? 0;
  stats.dreturn = (classDef.dreturn as number | undefined) ?? 0;
  stats.pnresistance = (classDef.pnresistance as number | undefined) ?? 0;
  stats.firesistance = (classDef.firesistance as number | undefined) ?? 0;
  stats.fzresistance = (classDef.fzresistance as number | undefined) ?? 0;
  stats.phresistance = (classDef.phresistance as number | undefined) ?? 0;
  stats.stresistance = (classDef.stresistance as number | undefined) ?? 0;
  stats.hp = (classDef.hp as number | undefined) ?? 0;
  stats.mp = (classDef.mp as number | undefined) ?? 0;
  stats.attack = (classDef.attack as number | undefined) ?? 0;
  stats.a_attack = 0;
  stats.apiercing = (classDef.apiercing as number | undefined) ?? 0;
  stats.rpiercing = (classDef.rpiercing as number | undefined) ?? 0;
  stats.crit = (classDef.crit as number | undefined) ?? 0;
  stats.critdamage = (classDef.critdamage as number | undefined) ?? 0;
  stats.range = (classDef.range as number | undefined) ?? 0;
  stats.mp_cost = (classDef.mp_cost as number | undefined) ?? 0;
  stats.courage = (classDef.courage as number | undefined) ?? 0;
  stats.mcourage = (classDef.mcourage as number | undefined) ?? 0;
  stats.pcourage = (classDef.pcourage as number | undefined) ?? 0;

  let itemAttack = 0;
  const slotOrder: SlotType[] = [
    "ring1",
    "ring2",
    "earring1",
    "earring2",
    "belt",
    "mainhand",
    "offhand",
    "helmet",
    "chest",
    "pants",
    "shoes",
    "gloves",
    "amulet",
    "orb",
    "cape",
    "elixir",
  ];

  for (const slot of slotOrder) {
    const itemInfo = gear[slot];
    if (!itemInfo) continue;
    const gItem = G.items[itemInfo.name] as GItem | undefined;
    if (!gItem) continue;

    const prop = resolveItemInstanceStats({
      def: gItem,
      itemInfo,
      G,
      classKey: className,
      map: mapKey,
    }) as Partial<Record<string, number>> & { class?: string[] };

    const classRestricted = getItemClassList(gItem);
    if (classRestricted.length > 0 && !classRestricted.includes(className)) {
      continue;
    }

    const noRange = slot === "offhand" && gItem.type === "weapon";
    applyItemStats(stats, prop, { noRange });

    if (prop.attack) {
      if (slot === "offhand") {
        itemAttack += prop.attack * 0.7;
      } else {
        itemAttack += prop.attack;
      }
    }

    if (slot === "mainhand" && gItem.wtype) {
      const slotMods =
        characterClass.doublehand?.[gItem.wtype] ?? characterClass.mainhand?.[gItem.wtype];
      applySlotMods(stats, slotMods);
    }
    if (slot === "offhand") {
      const { wtype } = gItem;
      const { type } = gItem;
      const slotMods =
        (wtype && characterClass.offhand?.[wtype]) ||
        (type && characterClass.offhand?.[type]) ||
        (!gear.mainhand ? { no_range: 1 } : undefined);
      if (slotMods) {
        applySlotMods(stats, slotMods as Partial<Record<string, number>>);
      }
    }
  }

  addItemSetStats(G, stats as { [T in StatType]?: number }, gear);

  const main = gear.mainhand;
  const off = gear.offhand;
  if (
    main &&
    off &&
    G.items[main.name]?.wtype === "stars" &&
    G.items[off.name]?.wtype !== "stars"
  ) {
    itemAttack /= 3;
  }

  if (statOverrides) {
    for (const [key, value] of Object.entries(statOverrides)) {
      if (typeof value === "number") {
        stats[key as StatType] = value;
      }
    }
  }

  if (playerConditions?.length) {
    applyPlayerConditionStats(stats, G, playerConditions);
  }
  applyGearAuraConditionStats(stats, G, gear, className);

  modifyPlayerStatsByAttributes(level, stats as { [T in StatType]?: number });
  const courageScratch = {
    courage: stats.courage,
    mcourage: stats.mcourage,
    pcourage: stats.pcourage,
    str: stats.str,
    int: stats.int,
  };
  applyClassCourageFromAttributes(className, courageScratch);
  stats.courage = courageScratch.courage;
  stats.mcourage = courageScratch.mcourage;
  stats.pcourage = courageScratch.pcourage;

  let attack = assembleWeaponAttack({ itemAttack, characterClass, className, stats });
  if (assumePlayerInvincible) {
    attack = applyPlayerInvincibleAttackMult(attack);
  }
  const heal = className === "priest" ? attack : 0;
  const damageType = resolvePlayerDamageType(G, classDef.damage_type, gear);
  const mp_cost = calculateAttackMpCost({
    level,
    baseMpCost: stats.mp_cost ?? 0,
    aMpCost: stats.a_mp_cost ?? 0,
    crit: stats.crit,
    lifesteal: stats.lifesteal,
    manasteal: stats.manasteal,
    apiercing: stats.apiercing,
    rpiercing: stats.rpiercing,
    damageType,
  });

  // Server: after output/attack round, before invis — tskin konami range + frequency.
  if (assumeKonamiTskin) {
    applyKonamiTskinCombatStats(stats);
  }

  // Server: min(50, evasion), min((s.reflection && 50) || 30, reflection).
  if (typeof stats.evasion === "number") {
    stats.evasion = Math.min(SERVER_EVASION_CAP, Math.max(0, stats.evasion));
  }
  if (typeof stats.reflection === "number") {
    const reflectionCap = playerConditions?.includes("reflection")
      ? reflectionBuffCap(G)
      : SERVER_REFLECTION_CAP_DEFAULT;
    stats.reflection = Math.min(reflectionCap, Math.max(0, stats.reflection));
  }
  // Server speed pipeline (calculate_player_stats):
  // invis → dash → fear sredux → winterland ×0.95 → stand/hardshell → cruise → floor.
  const invisActive = assumeInvis || playerConditions?.includes("invis");
  const dashActive = assumeDash || playerConditions?.includes("dash");
  if (invisActive && typeof stats.speed === "number") {
    stats.speed = applyServerInvisSpeed(stats.speed);
  }
  if (dashActive && typeof stats.speed === "number") {
    stats.speed = serverDashSetSpeed(G);
  }
  if (typeof fearStacks === "number" && fearStacks > 0 && typeof stats.speed === "number") {
    stats.speed -= fearSpeedFlatReduction(fearStacks);
  }
  // After item map extras (iceskates.winterland): winterland hardcodes speed *= 0.95.
  if (mapKey === "winterland" && typeof stats.speed === "number") {
    stats.speed *= SERVER_WINTERLAND_SPEED_MULT;
  }
  // Server: stand || hardshell → speed = 10 (after fear/winterland; before cruise/floor).
  if (
    (assumeMerchantStand || playerConditions?.includes("hardshell")) &&
    typeof stats.speed === "number"
  ) {
    stats.speed = serverMerchantStandSpeed(G);
  }
  // Server: min(speed, cruise || 200000) after stand/hardshell.
  if (typeof stats.speed === "number") {
    stats.speed = applyServerCruiseSpeedCap(stats.speed, cruiseSpeed);
  }
  // Server calculate_player_stats: round(max(5, speed)) after map/fear/stand/cruise clamps.
  if (typeof stats.speed === "number") {
    stats.speed = finalizeServerPlayerSpeed(stats.speed);
  }

  // Server: round attack/heal/hp/mp/range/mp_cost/resistance/armor (attack/heal/mp_cost already).
  for (const key of ["armor", "resistance", "hp", "mp", "range"] as const) {
    const value = stats[key];
    if (typeof value === "number") {
      stats[key] = Math.round(value);
    }
  }

  return {
    ...(stats as PlayerStatBucket),
    attack,
    heal,
    frequency: stats.frequency ?? 0,
    damage_type: damageType,
    mp_cost,
    invincible: assumePlayerInvincible ? true : undefined,
  } as unknown as ResolvedCombatStats;
}

/** Swap one slot's item and resolve combat stats (profileset-style compare). */
export function resolveCombatStatsWithSwap(args: {
  characterClass: LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
  G: CustomGData;
  slot: SlotType;
  itemInfo: ItemInfo | undefined;
}): ReturnType<typeof resolveCombatStatsFromLoadout> {
  const nextGear = { ...args.gear };
  if (args.itemInfo == null) {
    delete nextGear[args.slot];
  } else {
    nextGear[args.slot] = args.itemInfo;
  }
  if (
    args.slot === "mainhand" &&
    args.itemInfo &&
    isDoublehandWeapon(args.characterClass, args.G.items[args.itemInfo.name])
  ) {
    delete nextGear.offhand;
  }
  return resolveCombatStatsFromLoadout({
    characterClass: args.characterClass,
    level: args.level,
    gear: nextGear,
    G: args.G,
  });
}

export function mainhandWtypeFromGear(
  gear: { mainhand?: ItemInfo },
  G: CustomGData,
): string | undefined {
  const name = gear.mainhand?.name;
  if (!name) return undefined;
  return G.items[name]?.wtype;
}

/** Build a combat entity from raw game data (monsters). */
export function monsterToCombatEntity(
  monster: {
    attack?: number;
    frequency?: number;
    damage_type?: string;
    armor?: number;
    resistance?: number;
    hp?: number;
    for?: number;
    evasion?: number;
    firesistance?: number;
    pnresistance?: number;
    fzresistance?: number;
    phresistance?: number;
    stresistance?: number;
    reflection?: number;
    dreturn?: number;
    apiercing?: number;
    rpiercing?: number;
    crit?: number;
    critdamage?: number;
    avoidance?: number;
    miss?: number;
    lifesteal?: number;
    manasteal?: number;
    range?: number;
    "1hp"?: boolean;
    immune?: boolean;
    invincible?: boolean;
    humanoid?: boolean;
  },
  options?: { level?: number; grow?: boolean },
): CombatEntity & { "1hp"?: boolean; immune?: boolean; invincible?: boolean; humanoid?: boolean } {
  const scaled = scaleMonsterStatsByLevel(
    { attack: monster.attack ?? 0, frequency: monster.frequency ?? 0 },
    options?.level ?? 1,
    { grow: options?.grow },
  );
  return {
    attack: scaled.attack,
    frequency: scaled.frequency,
    damage_type: (monster.damage_type ?? "physical") as DamageType,
    armor: monster.armor,
    resistance: monster.resistance,
    hp: monster.hp,
    for: monster.for,
    evasion: monster.evasion,
    firesistance: monster.firesistance,
    pnresistance: monster.pnresistance,
    fzresistance: monster.fzresistance,
    phresistance: monster.phresistance,
    stresistance: monster.stresistance,
    reflection: monster.reflection,
    dreturn: monster.dreturn,
    apiercing: monster.apiercing,
    rpiercing: monster.rpiercing,
    crit: monster.crit,
    critdamage: monster.critdamage,
    avoidance: monster.avoidance,
    miss: monster.miss,
    lifesteal: monster.lifesteal,
    manasteal: monster.manasteal,
    range: monster.range,
    mp: serverMonsterMpFromHp(monster.hp),
    "1hp": monster["1hp"] ? true : undefined,
    immune: monster.immune ? true : undefined,
    invincible: monster.invincible ? true : undefined,
    humanoid: monster.humanoid ? true : undefined,
  };
}

/** Minimal naked loadout for matrix weapon-only comparison. */
export function defaultMatrixGear(mainhand: ItemInfo | undefined): {
  [slot in SlotType]?: ItemInfo;
} {
  if (!mainhand) return {};
  return { mainhand };
}

/** Legacy shorthand keys that are not G.items keys but used in matrix/tests. */
const MATRIX_ITEM_KEY_ALIASES: Record<string, string> = {
  axe: "bataxe",
};

export function matrixItemAtLevel(itemKey: string, level: number): ItemInfo {
  const resolved = (MATRIX_ITEM_KEY_ALIASES[itemKey] ?? itemKey) as ItemInfo["name"];
  return { name: resolved, level };
}
