import type { ItemInfo, SlotType } from "typed-adventureland";
import type { CustomGData } from "../../GDataContext";
import { applyPlayerConditionStats } from "./playerConditions";
import { modifyPlayerStatsByAttributes, type LoadoutClassDef } from "../loadoutStats";
import type { PlayerStatBucket } from "./applyItemStats";
import { resolveSkillCastMpCost } from "./skillMpCost";
import { skillConsumeRequirementsMet, skillSlotRequirementsMet } from "./skillRequirements";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import { conditionDebuffLine, conditionIncDmgAmp, conditionOutputFactor } from "./gConditions";
import { resolveCombatStatsFromLoadout } from "./resolveCombatStats";
import type { CombatEntity } from "./types";
import { sustainedPlayerReflection } from "./reflectionCap";
import { SERVER_EVASION_CAP } from "./serverCombatOverrides";
import { gConditionEntry, gSkill, type SkillEntry, type SkillKey } from "./gIndexTypes";

function buffUptime(durationMs: number, cooldownMs: number): number {
  if (cooldownMs <= 0 || durationMs <= 0) return 0;
  return Math.min(1, durationMs / cooldownMs);
}

/** Strip str/int-derived armor and resistance so modifyPlayerStatsByAttributes is idempotent. */
function preDerivedFromResolved(stats: PlayerStatBucket): PlayerStatBucket {
  const str = stats.str ?? 0;
  const int = stats.int ?? 0;
  return {
    ...stats,
    armor: (stats.armor ?? 0) - Math.min(str, 160) - Math.max(0, str - 160) * 0.25,
    resistance: (stats.resistance ?? 0) - Math.min(int, 180) - Math.max(0, int - 180) * 0.25,
  };
}

function derivedArmorResistance(
  level: number,
  stats: PlayerStatBucket,
): { armor: number; resistance: number } {
  const bucket = { ...stats };
  modifyPlayerStatsByAttributes(level, bucket);
  return { armor: bucket.armor ?? 0, resistance: bucket.resistance ?? 0 };
}

export type IncomingClassBuffModifiers = {
  armorBonus: number;
  evasionBonus: number;
  resistanceBonus: number;
  /** Uptime-weighted reflection from buffs (e.g. mage Reflective Shield). */
  reflectionBonus: number;
  /** Reflective Shield uptime fraction (for server reflection cap blend). */
  reflectionBuffUptime: number;
  lines: { key: string; label: string; detail: string }[];
};

export type IncomingClassBuffOptions = {
  classKey?: string;
  playerLevel: number;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  /** Gear for slot-gated defensive buffs (e.g. shelter with lanternshield). */
  gear?: { [slot in SlotType]?: ItemInfo };
  /** Raw loadout stats before condition overlays (needs str/int for armor/resistance recompute). */
  playerStats: PlayerStatBucket;
  /**
   * Conditions already applied at full uptime on playerStats (Settings assume toggles).
   * Skip rotation uptime blend for those skills to avoid double-counting.
   */
  assumedFullUptimeConditions?: string[];
};

type DefensiveBuffCtx = {
  level: number;
  flatStats: PlayerStatBucket;
  baseArmor: number;
  baseResistance: number;
  baseEvasion: number;
  playerStats: PlayerStatBucket;
};

/** Full (non-uptime) defensive deltas while a self-buff condition is active. */
function defensiveBuffSkillRaw(
  G: CustomGData,
  key: string,
  skill: SkillEntry,
  ctx: DefensiveBuffCtx,
): {
  conditionKey: string;
  durationMs: number;
  cooldownMs: number;
  armor: number;
  resistance: number;
  evasion: number;
  reflection: number;
} | null {
  if (!skill.condition || !skill.cooldown || skill.cooldown <= 0) return null;

  const cond = gConditionEntry(G, skill.condition);
  if (!cond?.buff) return null;

  const hasDefensive =
    (typeof cond.armor === "number" && cond.armor !== 0) ||
    (typeof cond.evasion === "number" && cond.evasion !== 0) ||
    (typeof cond.resistance === "number" && cond.resistance !== 0) ||
    (typeof cond.reflection === "number" && cond.reflection !== 0);
  if (!hasDefensive) return null;

  const durationMs = skill.duration ?? cond.duration ?? 0;
  if (durationMs <= 0) return null;

  const buffBucket = { ...ctx.flatStats };
  applyPlayerConditionStats(buffBucket, G, [skill.condition]);
  const buffDerived = derivedArmorResistance(ctx.level, buffBucket);

  const armor = buffDerived.armor - ctx.baseArmor;
  const resistance = buffDerived.resistance - ctx.baseResistance;
  const buffEvasion = Math.min(
    SERVER_EVASION_CAP,
    (ctx.playerStats.evasion ?? 0) + (cond.evasion ?? 0),
  );
  const evasion = buffEvasion - ctx.baseEvasion;
  const reflection = cond.reflection ?? 0;

  if (armor === 0 && resistance === 0 && evasion === 0 && reflection === 0) {
    return null;
  }

  return {
    conditionKey: skill.condition,
    durationMs,
    cooldownMs: skill.cooldown,
    armor,
    resistance,
    evasion,
    reflection,
  };
}

function applyDefensiveBuffSkill(
  G: CustomGData,
  key: string,
  skill: SkillEntry,
  ctx: DefensiveBuffCtx,
): {
  armorBonus: number;
  resistanceBonus: number;
  evasionBonus: number;
  reflectionBonus: number;
  line?: IncomingClassBuffModifiers["lines"][number];
} | null {
  const raw = defensiveBuffSkillRaw(G, key, skill, ctx);
  if (!raw) return null;

  const uptime = buffUptime(raw.durationMs, raw.cooldownMs);
  if (uptime <= 0) return null;

  return {
    armorBonus: raw.armor * uptime,
    resistanceBonus: raw.resistance * uptime,
    evasionBonus: raw.evasion * uptime,
    reflectionBonus: raw.reflection * uptime,
    line: {
      key: `skill:${key}`,
      label: skill.name ?? key,
      detail: `${(uptime * 100).toFixed(0)}% uptime (${(raw.durationMs / 1000).toFixed(0)}s / ${(
        raw.cooldownMs / 1000
      ).toFixed(0)}s)`,
    },
  };
}

/** Self-buff schedule for Event Incoming remittigation (live armor/resistance/evasion/reflection). */
export type IncomingDefensiveSelfBuffSchedule = {
  skillKey: string;
  conditionKey: string;
  label: string;
  cooldownMs: number;
  durationMs: number;
  armor: number;
  resistance: number;
  evasion: number;
  /** Flat G.conditions reflection while the aura is up (Reflective Shield +20). */
  reflection: number;
};

/**
 * Class self-buffs that grant armor/resistance/evasion/reflection while active (server apply_stats).
 * Flat G deltas — Event Incoming remittigates during real cast windows.
 */
export function listIncomingDefensiveSelfBuffs(
  G: CustomGData,
  options: IncomingClassBuffOptions,
): IncomingDefensiveSelfBuffSchedule[] {
  const {
    classKey,
    playerLevel,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    assumeConsumables,
    inventory,
    gear,
    playerStats,
    assumedFullUptimeConditions,
  } = options;

  const level = playerLevel;
  const flatStats = preDerivedFromResolved(playerStats);
  const baseDerived = derivedArmorResistance(level, flatStats);
  const buffCtx = {
    level,
    flatStats,
    baseArmor: baseDerived.armor,
    baseResistance: baseDerived.resistance,
    baseEvasion: Math.min(SERVER_EVASION_CAP, playerStats.evasion ?? 0),
    playerStats,
  };

  const out: IncomingDefensiveSelfBuffSchedule[] = [];
  const seen = new Set<string>();

  const trySkill = (key: string, skill: SkillEntry) => {
    if (seen.has(key)) return;
    if (skill.type !== "skill") return;
    if (skill.hostile) return;
    if (skill.heal) return;
    if (skill.level != null && skill.level > playerLevel) return;
    if (skill.condition && assumedFullUptimeConditions?.includes(skill.condition)) {
      return;
    }
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables,
        inventory,
      })
    ) {
      return;
    }

    const castMp = resolveSkillCastMpCost(key, skill, playerAttackMpCost, mpReduction);
    if (castMp > 0 && playerMp != null && castMp > playerMp) return;

    const raw = defensiveBuffSkillRaw(G, key, skill, buffCtx);
    if (!raw) return;
    if (raw.armor === 0 && raw.resistance === 0 && raw.evasion === 0 && raw.reflection === 0) {
      return;
    }

    seen.add(key);
    out.push({
      skillKey: key,
      conditionKey: raw.conditionKey,
      label: skill.name ?? key,
      cooldownMs: raw.cooldownMs,
      durationMs: raw.durationMs,
      armor: raw.armor,
      resistance: raw.resistance,
      evasion: raw.evasion,
      reflection: raw.reflection,
    });
  };

  if (classKey) {
    for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
      if (!(skill.class as readonly string[] | undefined)?.includes(classKey)) continue;
      trySkill(key, skill);
    }
  }

  for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
    if (skill.class && skill.class.length > 0) continue;
    if (!skill.slot || (skill.slot as unknown[]).length === 0) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    trySkill(key, skill);
  }

  return out;
}

/**
 * Uptime-weighted defensive stats from self-buff rotation skills (hardshell, phaseout, shelter).
 * Uses G.conditions armor/evasion/resistance and skill duration/cooldown.
 */
export function estimateIncomingClassBuffModifiers(
  G: CustomGData,
  options: IncomingClassBuffOptions,
): IncomingClassBuffModifiers {
  const {
    classKey,
    playerLevel,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    assumeConsumables,
    inventory,
    gear,
    playerStats,
    assumedFullUptimeConditions,
  } = options;

  const level = playerLevel;
  const flatStats = preDerivedFromResolved(playerStats);
  const baseDerived = derivedArmorResistance(level, flatStats);
  const baseEvasion = Math.min(SERVER_EVASION_CAP, playerStats.evasion ?? 0);
  const baseArmor = baseDerived.armor;
  const baseResistance = baseDerived.resistance;

  let armorBonus = 0;
  let evasionBonus = 0;
  let resistanceBonus = 0;
  let reflectionBonus = 0;
  let reflectionBuffUptime = 0;
  const lines: IncomingClassBuffModifiers["lines"] = [];
  const seen = new Set<string>();

  const buffCtx = { level, flatStats, baseArmor, baseResistance, baseEvasion, playerStats };

  const trySkill = (key: string, skill: SkillEntry) => {
    if (seen.has(key)) return;
    if (skill.type !== "skill") return;
    if (skill.hostile) return;
    if (skill.heal) return;
    if (skill.level != null && skill.level > playerLevel) return;
    if (skill.condition && assumedFullUptimeConditions?.includes(skill.condition)) {
      return;
    }
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables,
        inventory,
      })
    ) {
      return;
    }

    const castMp = resolveSkillCastMpCost(key, skill, playerAttackMpCost, mpReduction);
    if (castMp > 0 && playerMp != null && castMp > playerMp) return;

    const applied = applyDefensiveBuffSkill(G, key, skill, buffCtx);
    if (!applied) return;

    seen.add(key);
    armorBonus += applied.armorBonus;
    resistanceBonus += applied.resistanceBonus;
    evasionBonus += applied.evasionBonus;
    reflectionBonus += applied.reflectionBonus;
    if (applied.reflectionBonus > 0 && skill.condition === "reflection") {
      const cond = gConditionEntry(G, skill.condition);
      const durationMs = skill.duration ?? cond?.duration ?? 0;
      reflectionBuffUptime = Math.max(
        reflectionBuffUptime,
        buffUptime(durationMs, skill.cooldown ?? 0),
      );
    }
    if (applied.line) lines.push(applied.line);
  };

  if (classKey) {
    for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
      if (!(skill.class as readonly string[] | undefined)?.includes(classKey)) continue;
      trySkill(key, skill);
    }
  }

  for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
    if (skill.class && skill.class.length > 0) continue;
    if (!skill.slot || (skill.slot as unknown[]).length === 0) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    trySkill(key, skill);
  }

  return {
    armorBonus,
    evasionBonus,
    resistanceBonus,
    reflectionBonus,
    reflectionBuffUptime,
    lines,
  };
}

export type MonsterAuraDebuffModifiers = {
  armorBonus: number;
  evasionBonus: number;
  resistanceBonus: number;
  incDmgAmpBonus: number;
  lines: { key: string; label: string; detail: string }[];
};

/** Monster aura conditions on the player (weakness_aura, curse_aura) at full uptime in range. */
export function monsterAuraPlayerDebuffModifiers(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  playerStats: PlayerStatBucket,
  playerLevel: number,
): MonsterAuraDebuffModifiers {
  const lines: MonsterAuraDebuffModifiers["lines"] = [];
  if (!abilities) {
    return { armorBonus: 0, evasionBonus: 0, resistanceBonus: 0, incDmgAmpBonus: 0, lines };
  }

  const flatStats = preDerivedFromResolved(playerStats);
  const baseDerived = derivedArmorResistance(playerLevel, flatStats);
  const baseArmor = baseDerived.armor;
  const baseResistance = baseDerived.resistance;
  const baseEvasion = Math.min(SERVER_EVASION_CAP, playerStats.evasion ?? 0);

  let armorBonus = 0;
  let evasionBonus = 0;
  let resistanceBonus = 0;
  let incDmgAmpBonus = 0;

  for (const [key, def] of Object.entries(abilities)) {
    const skillDef = gSkill(G, key);
    const auraCond = def.condition ?? skillDef?.condition;
    if (!(def.aura || skillDef?.aura) || !auraCond) continue;
    const cond = gConditionEntry(G, auraCond);
    if (!cond?.debuff) continue;

    const debuffBucket = { ...flatStats };
    applyPlayerConditionStats(debuffBucket, G, [auraCond]);
    const debuffDerived = derivedArmorResistance(playerLevel, debuffBucket);

    armorBonus += debuffDerived.armor - baseArmor;
    resistanceBonus += debuffDerived.resistance - baseResistance;
    const debuffEvasion = Math.min(
      SERVER_EVASION_CAP,
      (playerStats.evasion ?? 0) + (cond.evasion ?? 0),
    );
    evasionBonus += debuffEvasion - baseEvasion;
    incDmgAmpBonus += conditionIncDmgAmp(G, auraCond);

    const radius = def.radius ?? skillDef?.range;
    lines.push(conditionDebuffLine(G, auraCond, radius != null ? `${radius} range aura` : "aura"));
  }

  return { armorBonus, evasionBonus, resistanceBonus, incDmgAmpBonus, lines };
}

export type PlayerAuraResolveContext = {
  characterClass: LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
};

/** G condition keys from monster aura debuffs on the player (curse_aura → cursed, etc.). */
export function collectMonsterAuraPlayerConditionKeys(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
): string[] {
  if (!abilities) return [];
  const keys: string[] = [];
  for (const [key, def] of Object.entries(abilities)) {
    const skillDef = gSkill(G, key);
    const auraCond = def.condition ?? skillDef?.condition;
    if (!(def.aura || skillDef?.aura) || !auraCond) continue;
    if (!gConditionEntry(G, auraCond)?.debuff) continue;
    if (!keys.includes(auraCond)) keys.push(auraCond);
  }
  return keys;
}

function monsterAuraPlayerDebuffLines(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef>,
): { key: string; label: string; detail: string }[] {
  const lines: { key: string; label: string; detail: string }[] = [];
  for (const [key, def] of Object.entries(abilities)) {
    const skillDef = gSkill(G, key);
    const auraCond = def.condition ?? skillDef?.condition;
    if (!(def.aura || skillDef?.aura) || !auraCond) continue;
    if (!gConditionEntry(G, auraCond)?.debuff) continue;
    const radius = def.radius ?? skillDef?.range;
    lines.push(
      conditionDebuffLine(
        G,
        auraCond,
        radius != null ? `${radius} range aura on player` : "aura on player",
      ),
    );
  }
  return lines;
}

/**
 * Monster aura debuffs on the player that reduce outgoing attack / APS.
 * Uses full stat resolve (str/dex/output from G.conditions) when context is provided.
 */
export function monsterAuraPlayerOutgoingImpact(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  baseOutput: number,
  resolveContext?: PlayerAuraResolveContext,
): {
  attackMultiplier: number;
  frequencyMultiplier: number;
  lines: { key: string; label: string; detail: string }[];
} {
  if (!abilities) return { attackMultiplier: 1, frequencyMultiplier: 1, lines: [] };

  const conditionKeys = collectMonsterAuraPlayerConditionKeys(G, abilities);
  const lines = monsterAuraPlayerDebuffLines(G, abilities);
  if (conditionKeys.length === 0) {
    return { attackMultiplier: 1, frequencyMultiplier: 1, lines: [] };
  }

  if (resolveContext) {
    const base = resolveCombatStatsFromLoadout({
      characterClass: resolveContext.characterClass,
      level: resolveContext.level,
      gear: resolveContext.gear,
      G,
    });
    const debuffed = resolveCombatStatsFromLoadout({
      characterClass: resolveContext.characterClass,
      level: resolveContext.level,
      gear: resolveContext.gear,
      G,
      playerConditions: conditionKeys,
    });
    const attackMultiplier = base.attack > 0 ? debuffed.attack / base.attack : 1;
    const frequencyMultiplier =
      (base.frequency ?? 0) > 0 ? (debuffed.frequency ?? 0) / (base.frequency ?? 1) : 1;
    return { attackMultiplier, frequencyMultiplier, lines };
  }

  let attackMultiplier = 1;
  const fallbackLines: typeof lines = [];
  for (const condKey of conditionKeys) {
    const outputFactor = conditionOutputFactor(G, condKey, baseOutput);
    if (outputFactor < 1) {
      attackMultiplier *= outputFactor;
      const line = lines.find((l) => l.key === condKey);
      if (line) fallbackLines.push(line);
    }
  }
  return { attackMultiplier, frequencyMultiplier: 1, lines: fallbackLines };
}

/** Apply sustained buff/debuff overlays to player combat stats for incoming hit calc. */
export function playerForIncomingHits(
  player: CombatEntity,
  modifiers: {
    armorBonus?: number;
    evasionBonus?: number;
    resistanceBonus?: number;
    reflectionBonus?: number;
    reflectionBuffUptime?: number;
    incDmgAmpBonus?: number;
  },
  G?: CustomGData,
): CombatEntity {
  const evasion = Math.min(
    SERVER_EVASION_CAP,
    Math.max(0, (player.evasion ?? 0) + (modifiers.evasionBonus ?? 0)),
  );
  const reflectionShieldUptime = modifiers.reflectionBuffUptime ?? 0;
  // Only recompute reflection when Reflective Shield uptime is known; otherwise leave as-is
  // (caller applies the default server cap of 30).
  const reflection =
    reflectionShieldUptime > 0
      ? sustainedPlayerReflection(Math.max(0, player.reflection ?? 0), reflectionShieldUptime, G)
      : player.reflection;
  const incDmgAmp = (player.incdmgamp ?? 0) + (modifiers.incDmgAmpBonus ?? 0);
  return {
    ...player,
    armor: Math.max(0, (player.armor ?? 0) + (modifiers.armorBonus ?? 0)),
    resistance: Math.max(0, (player.resistance ?? 0) + (modifiers.resistanceBonus ?? 0)),
    evasion,
    reflection: reflection != null && reflection > 0 ? reflection : player.reflection,
    incdmgamp: incDmgAmp > 0 ? incDmgAmp : player.incdmgamp,
  };
}
