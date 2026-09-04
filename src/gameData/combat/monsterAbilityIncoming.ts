import type { CustomGData } from "../../GDataContext";
import {
  conditionAffectsIncomingDps,
  conditionDebuffLine,
  conditionDurationMs,
  conditionSchedulesOnPlayerFromMonsterAbility,
  playerOutgoingDebuffFromSchedules,
  type ConditionResistStats,
  type SkillUtilityDebuffSchedule,
} from "./gConditions";
import { burnTotalDamageFromProc, onHitConditionAppliesForKey } from "./conditionModel";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { onHitSustain } from "./hitModifiers";
import type { PeriodicIncomingHit } from "./mshieldModel";
import {
  serverSkillDef,
  serverConditionDef,
  SERVER_DEGEN_DAMAGE,
  SERVER_FIELDGEN_DAMPENED_MS,
} from "./serverCombatOverrides";
import type { CombatEntity, DamageType } from "./types";
import { gSkill, type ConditionKey } from "./gIndexTypes";
import type { MapProcMultipliers } from "./mapProcMultipliers";

export type MonsterAbilityDef = {
  cooldown?: number;
  heal?: number;
  damage?: number;
  amount?: number;
  /** On-hit proc chance % (monster.a.burn.attr0, etc.). */
  attr0?: number;
  pure?: boolean;
  radius?: number;
  unlimited?: boolean;
  aura?: boolean;
  condition?: string;
  /** Stun duration in ms (warpstomp magiport stomp). */
  stun?: number;
  /** Ability range (server dungeon abilities). */
  range?: number;
  /** Server assign_conditions — randomly applies one condition to spawned allies (bee queen). */
  assign_conditions?: string[];
};

const ATTACK_PROXY: Record<string, string> = {
  multi_burn: "fireball",
  multi_freeze: "frostball",
};

/** Monster ability → condition applied on hit (server atype / skill key overrides). */
export const MONSTER_ABILITY_CONDITION: Record<string, string> = {
  deepfreeze: "deepfreezed",
  multi_freeze: "frozen",
  multi_burn: "burned",
  mtangle: "tangled",
  /** ggreenpro uses tangle; server mtangle path — same G.conditions.tangled. */
  tangle: "tangled",
  warpstomp: "stunned",
  bee_sting: "poisoned",
};

/** Resolve G condition key for a monster ability debuff on the player. */
export function resolveMonsterAbilityConditionKey(
  G: CustomGData,
  abilityKey: string,
  abilityDef?: MonsterAbilityDef,
): string | undefined {
  return (
    MONSTER_ABILITY_CONDITION[abilityKey] ??
    abilityDef?.condition ??
    gSkill(G, abilityKey)?.condition
  );
}

const HEAL_ABILITIES = new Set(["self_healing", "healing", "heal"]);
const DEBUFF_ABILITIES = new Set(["mtangle", "tangle", "stone"]);
const STUN_ABILITIES = new Set(["warpstomp"]);
/** Non-DPS / non-TTK loop abilities (aggro, movement, reveal). */
const SKIP_ABILITIES = new Set(["portal", "anger", "mlight"]);

const SKIP_ABILITY_REASONS: Record<string, string> = {
  portal: "Teleport ability — not modeled in DPS/TTK",
  anger: "Aggro redirect — not DPS",
  mlight: "Reveals invisibility — not DPS",
};

/** Abilities intentionally omitted from DPS/TTK (still shown in UI as unsimulated). */
export function collectSkippedMonsterAbilityEffects(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
): { key: string; label: string; reason: string }[] {
  if (!abilities) return [];
  const rows: { key: string; label: string; reason: string }[] = [];
  for (const key of Object.keys(abilities)) {
    if (!SKIP_ABILITIES.has(key)) continue;
    const skill = gSkill(G, key);
    rows.push({
      key: `mability:${key}`,
      label: skill?.name ?? key,
      reason: SKIP_ABILITY_REASONS[key] ?? "Not modeled in DPS/TTK",
    });
  }
  return rows;
}

const SELF_HEAL_ABILITY_KEYS = ["self_healing", "heal", "healing"] as const;

/**
 * Monster regen HPS opposing outgoing TTK.
 * Includes self_healing, G-only `heal` (redfairy), and `healing` (solo: heals self when no focus).
 * Server halves heal while target.s.poisoned (conditions loop).
 */
export function monsterSelfHealPerSecond(
  abilities: Record<string, MonsterAbilityDef> | undefined,
  options?: { targetPoisoned?: boolean },
): {
  perSecond: number;
  lines: { key: string; label: string; perSecond: number; detail: string }[];
} {
  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  if (!abilities) return { perSecond: 0, lines };

  let perSecond = 0;
  for (const key of SELF_HEAL_ABILITY_KEYS) {
    const def = abilities[key];
    if (!def?.heal || !def.cooldown || def.cooldown <= 0) continue;
    let { heal } = def;
    if (options?.targetPoisoned) heal /= 2;
    const hps = heal / (def.cooldown / 1000);
    perSecond += hps;
    const label = key === "self_healing" ? "Self-healing" : key === "heal" ? "Heal" : "Healing";
    lines.push({
      key: `monster:${key}`,
      label,
      perSecond: hps,
      detail: options?.targetPoisoned
        ? `${def.heal} heal / ${(def.cooldown / 1000).toFixed(1)}s cd · halved (poisoned)`
        : `${def.heal} heal / ${(def.cooldown / 1000).toFixed(1)}s cd`,
    });
  }
  return { perSecond, lines };
}

/**
 * Monster lifesteal HPS opposing outgoing TTK (server complete_attack on procs).
 * Heal = ceil(min(mitigated_hit, player.hp) * lifesteal / 100) × frequency.
 */
export function monsterLifestealHealPerSecond(
  monster: Pick<
    CombatEntity,
    | "lifesteal"
    | "attack"
    | "frequency"
    | "damage_type"
    | "apiercing"
    | "rpiercing"
    | "crit"
    | "critdamage"
  >,
  player: HitDamageTarget & { hp?: number },
): {
  perSecond: number;
  lines: { key: string; label: string; perSecond: number; detail: string }[];
} {
  const pct = monster.lifesteal ?? 0;
  const frequency = monster.frequency ?? 0;
  if (pct <= 0 || frequency <= 0 || (monster.attack ?? 0) <= 0) {
    return { perSecond: 0, lines: [] };
  }

  const attacker: CombatEntity = {
    attack: monster.attack ?? 0,
    frequency,
    damage_type: monster.damage_type ?? "physical",
    apiercing: monster.apiercing,
    rpiercing: monster.rpiercing,
    crit: monster.crit,
    critdamage: monster.critdamage,
  };
  const { damage: hitDamage } = estimateHitDamage(attacker, player, {
    attackerIsPlayer: false,
  });
  const { lifestealHp } = onHitSustain({ lifesteal: pct }, hitDamage, player.hp);
  if (lifestealHp <= 0) return { perSecond: 0, lines: [] };

  const perSecond = lifestealHp * frequency;
  return {
    perSecond,
    lines: [
      {
        key: "monster:lifesteal",
        label: "Lifesteal",
        perSecond,
        detail: `${pct}% of hits vs player · ~${lifestealHp.toFixed(0)} HP/hit`,
      },
    ],
  };
}

/**
 * Monster degen self-damage HPS (helps outgoing TTK).
 * Server conditions loop hardcodes `monster.hp -= 60` (ignores G amount on zapper0).
 */
export function monsterDegenPerSecond(abilities: Record<string, MonsterAbilityDef> | undefined): {
  perSecond: number;
  lines: { key: string; label: string; perSecond: number; detail: string }[];
} {
  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  if (!abilities?.degen) return { perSecond: 0, lines };

  const def = abilities.degen;
  if (!def.cooldown || def.cooldown <= 0) return { perSecond: 0, lines };

  const amount = SERVER_DEGEN_DAMAGE;
  const perSecond = amount / (def.cooldown / 1000);
  lines.push({
    key: "monster:degen",
    label: "Degen",
    perSecond,
    detail: `${amount} self-damage / ${(def.cooldown / 1000).toFixed(1)}s cd (server fixed)`,
  });
  return { perSecond, lines };
}

/**
 * Seconds to kill using net DPS = playerDps - monsterHeal + monsterDegen.
 * Null when net ≤ 0 or no HP.
 */
export function estimateSecondsToKill(
  hp: number | undefined,
  totalDps: number,
  monsterHealPerSecond = 0,
  degenPerSecond = 0,
): number | null {
  if (hp == null || hp <= 0 || totalDps <= 0) return null;
  const net = totalDps - monsterHealPerSecond + degenPerSecond;
  if (net <= 0) return null;
  return hp / net;
}

/** Debuff duration for monster cooldown abilities (prefers ability.stun over G.conditions). */
export function monsterAbilityDebuffDurationMs(
  G: CustomGData,
  abilityKey: string,
  def: MonsterAbilityDef,
  condKey: string,
): number {
  if (def.stun != null && def.stun > 0) return def.stun;
  const skillDuration = gSkill(G, abilityKey)?.duration;
  if (typeof skillDuration === "number" && skillDuration > 0) return skillDuration;
  return conditionDurationMs(G, condKey);
}

function monsterAbilityDebuffLine(
  G: CustomGData,
  abilityKey: string,
  abilityDef: MonsterAbilityDef,
  cooldownMs: number,
): { key: string; label: string; detail: string } | null {
  const condKey = resolveMonsterAbilityConditionKey(G, abilityKey, abilityDef);
  if (!condKey) return null;
  const cdSec = (cooldownMs / 1000).toFixed(1);
  return conditionDebuffLine(G, condKey, `every ${cdSec}s`);
}

function monsterCastConditionApplies(
  condKey: string,
  mitigatedHit: number | undefined,
  targetHp?: number,
): boolean {
  if (mitigatedHit == null || mitigatedHit <= 0) return true;
  return onHitConditionAppliesForKey(condKey, mitigatedHit, targetHp);
}

/** Resolve raw cooldown ability damage (pre-mitigation) from G / ability def. */
export function resolveAbilityHit(
  abilityKey: string,
  abilityDef: MonsterAbilityDef,
  G: CustomGData,
  fallbackDamageType: DamageType,
): { rawDamage: number; damageType: DamageType; label: string } | null {
  const skillKey = ATTACK_PROXY[abilityKey] ?? abilityKey;
  const skillEntry = gSkill(G, skillKey);
  const fallbackSkill = serverSkillDef(skillKey);

  const rawDamage =
    abilityDef.damage ?? abilityDef.amount ?? skillEntry?.damage ?? fallbackSkill?.damage;
  if (!rawDamage || rawDamage <= 0) return null;

  let damageType: DamageType = fallbackDamageType;
  if (abilityDef.pure) {
    damageType = "pure";
  } else if (skillEntry?.damage_type) {
    damageType = skillEntry.damage_type as DamageType;
  } else if (fallbackSkill?.damage_type) {
    damageType = fallbackSkill.damage_type;
  }

  const label = skillEntry?.name ?? fallbackSkill?.name ?? abilityKey;
  return { rawDamage, damageType, label };
}

function monsterAbilityMitigatedHit(
  abilityKey: string,
  def: MonsterAbilityDef,
  G: CustomGData,
  monster: CombatEntity,
  player: HitDamageTarget,
): number | undefined {
  const hit = resolveAbilityHit(abilityKey, def, G, monster.damage_type ?? "physical");
  if (!hit) return undefined;
  const attacker: CombatEntity = {
    attack: hit.rawDamage,
    frequency: 0,
    damage_type: hit.damageType,
    crit: monster.crit,
    critdamage: monster.critdamage,
  };
  return estimateHitDamage(attacker, player, { attackerIsPlayer: false }).damage;
}

/** Expected incoming DPS from monster cooldown abilities (zap, multi_burn, deepfreeze, etc.). */
export function estimateMonsterAbilityIncoming(
  abilities: Record<string, MonsterAbilityDef> | undefined,
  G: CustomGData,
  monster: CombatEntity,
  player: CombatEntity,
  context?: { mapProc?: MapProcMultipliers; assumeFieldgenDampening?: boolean },
): {
  abilityDps: number;
  abilityLines: { key: string; label: string; dps: number; detail?: string }[];
  debuffLines: { key: string; label: string; detail: string }[];
  monsterSustainLines: { key: string; label: string; perSecond: number; detail: string }[];
  hitSchedules: PeriodicIncomingHit[];
} {
  const abilityLines: { key: string; label: string; dps: number; detail?: string }[] = [];
  const debuffLines: { key: string; label: string; detail: string }[] = [];
  const monsterSustainLines: { key: string; label: string; perSecond: number; detail: string }[] =
    [];
  const hitSchedules: PeriodicIncomingHit[] = [];

  if (!abilities) {
    return { abilityDps: 0, abilityLines, debuffLines, monsterSustainLines, hitSchedules };
  }

  let abilityDps = 0;
  const fallbackType = monster.damage_type ?? "physical";
  const monsterFreq = monster.frequency ?? 0;
  const burnMapMult = context?.mapProc?.burn ?? 1;

  for (const [key, def] of Object.entries(abilities)) {
    if (SKIP_ABILITIES.has(key)) continue;

    // On-hit burn from monster.a.burn (fireroamer / gredpro) — not a cooldown cast.
    // Server: Math.random() < (attr0 * (G.maps[map].burn_multiplier || 1)) / 100
    if (key === "burn" && (def.attr0 ?? 0) > 0 && monsterFreq > 0) {
      const procRate = Math.min(1, ((def.attr0 ?? 0) * burnMapMult) / 100);
      const { damage: autoHit } = estimateHitDamage(monster, player, {
        attackerIsPlayer: false,
      });
      if (autoHit > 0 && procRate > 0) {
        const burnTotal = burnTotalDamageFromProc(autoHit, {
          unlimited: def.unlimited,
          target: player,
          G,
        });
        const burnDps = burnTotal * procRate * monsterFreq;
        if (burnDps > 0) {
          abilityDps += burnDps;
          const mapNote = burnMapMult !== 1 ? ` · map ×${burnMapMult}` : "";
          abilityLines.push({
            key: "mability:burn",
            label: `${G.conditions?.burned?.name ?? "Burned"} (DoT)`,
            dps: burnDps,
            detail: `${(procRate * 100).toFixed(0)}% on hit · ~${burnTotal.toFixed(0)} dmg/proc${
              def.unlimited ? " · unlimited" : ""
            }${mapNote}`,
          });
          debuffLines.push(
            conditionDebuffLine(
              G,
              "burned",
              `${(procRate * 100).toFixed(0)}% on-hit proc from monster${mapNote}`,
            ),
          );
        }
      }
      continue;
    }

    if (def.unlimited) continue;

    if (HEAL_ABILITIES.has(key) && def.heal && def.cooldown) {
      monsterSustainLines.push({
        key,
        label: gSkill(G, key)?.name ?? key,
        perSecond: def.heal / (def.cooldown / 1000),
        detail: `${def.heal} heal / ${(def.cooldown / 1000).toFixed(1)}s cd`,
      });
      continue;
    }

    // Monster self-damage — handled by monsterDegenPerSecond / Timeline degen schedules.
    if (key === "degen") continue;

    if (DEBUFF_ABILITIES.has(key)) {
      const condKey = resolveMonsterAbilityConditionKey(G, key, def);
      if (condKey) {
        const cdNote = def.cooldown
          ? `every ${(def.cooldown / 1000).toFixed(1)}s`
          : "monster ability";
        debuffLines.push(conditionDebuffLine(G, condKey, cdNote));
      } else {
        const skill = gSkill(G, key);
        debuffLines.push({
          key,
          label: skill?.name ?? key,
          detail: skill?.explanation ?? `Every ${((def.cooldown ?? 0) / 1000).toFixed(1)}s`,
        });
      }
      continue;
    }

    if (STUN_ABILITIES.has(key) && def.cooldown) {
      // Server: fieldgen0 dampening skips warpstomp stomp (no stun on player).
      if (context?.assumeFieldgenDampening && key === "warpstomp") {
        debuffLines.push(
          conditionDebuffLine(
            G,
            "dampened",
            `fieldgen0 within 300 range — warpstomp suppressed · ${(
              SERVER_FIELDGEN_DAMPENED_MS / 1000
            ).toFixed(1)}s pulse (server)`,
          ),
        );
        continue;
      }
      const condKey = resolveMonsterAbilityConditionKey(G, key, def);
      if (condKey) {
        const stunMs = monsterAbilityDebuffDurationMs(G, key, def, condKey);
        const cdNote = `every ${(def.cooldown / 1000).toFixed(1)}s · ${stunMs}ms stun`;
        debuffLines.push(conditionDebuffLine(G, condKey, cdNote));
      }
      continue;
    }

    if (def.assign_conditions?.length) {
      const cdNote = def.cooldown
        ? `assign_conditions · every ${(def.cooldown / 1000).toFixed(1)}s`
        : "assign_conditions";
      for (const condKey of def.assign_conditions) {
        const serverCond = serverConditionDef(condKey);
        const gCond = G.conditions?.[condKey as ConditionKey];
        const label = gCond?.name ?? serverCond?.name ?? condKey;
        const explanation = gCond?.explanation ?? serverCond?.explanation ?? condKey;
        debuffLines.push({
          key: condKey,
          label,
          detail: `${explanation} (${cdNote})`,
        });
      }
      continue;
    }

    const skillDef = gSkill(G, key);
    const auraCond = def.condition ?? skillDef?.condition;
    if ((def.aura || skillDef?.aura) && auraCond) {
      const radius = def.radius ?? skillDef?.range;
      const radiusNote = radius != null ? `${radius} range` : "aura";
      debuffLines.push(conditionDebuffLine(G, auraCond, radiusNote));
      continue;
    }

    if (!def.cooldown || def.cooldown <= 0) continue;

    const hit = resolveAbilityHit(key, def, G, fallbackType);
    if (!hit) continue;

    const attacker: CombatEntity = {
      attack: hit.rawDamage,
      frequency: 0,
      damage_type: hit.damageType,
      crit: monster.crit,
      critdamage: monster.critdamage,
    };
    const { damage: mitigated } = estimateHitDamage(attacker, player, {
      attackerIsPlayer: false,
    });
    const usesPerSec = 1000 / def.cooldown;
    const dps = mitigated * usesPerSec;
    if (dps <= 0) continue;

    abilityDps += dps;
    abilityLines.push({
      key: `mability:${key}`,
      label: hit.label,
      dps,
      detail: `${hit.rawDamage} ${hit.damageType} · ${(def.cooldown / 1000).toFixed(1)}s cd`,
    });
    hitSchedules.push({
      key: `mability:${key}`,
      damage: mitigated,
      intervalMs: def.cooldown,
    });
    const condKey = resolveMonsterAbilityConditionKey(G, key, def);
    const condLine =
      condKey && monsterCastConditionApplies(condKey, mitigated, player.hp)
        ? monsterAbilityDebuffLine(G, key, def, def.cooldown)
        : null;
    if (condLine) debuffLines.push(condLine);

    if (condKey === "burned" && mitigated > 0) {
      const burnTotal = burnTotalDamageFromProc(mitigated, { target: player, G });
      const burnDps = burnTotal * usesPerSec;
      if (burnDps > 0) {
        abilityDps += burnDps;
        abilityLines.push({
          key: `mability:${key}:burn`,
          label: `${G.conditions?.burned?.name ?? "Burned"} (DoT)`,
          dps: burnDps,
          detail: `~${burnTotal.toFixed(0)} dmg/cast · ${(def.cooldown / 1000).toFixed(1)}s cd`,
        });
      }
    }
  }

  return { abilityDps, abilityLines, debuffLines, monsterSustainLines, hitSchedules };
}

/** Cooldown debuffs monster abilities apply on the player (deepfreeze → deepfreezed, etc.). */
export function collectMonsterAbilityPlayerDebuffSchedules(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  context?: {
    monster?: CombatEntity;
    player?: HitDamageTarget & { hp?: number };
    /**
     * When true, also schedule speed-only G debuffs (tangled) for Timeline / event auras.
     * Leave false for outgoing DPS impact so non-combat debuffs are not listed as DPS modifiers.
     */
    includeVisualOnlyDebuffs?: boolean;
    /**
     * Server: fieldgen0 within 300 applies dampened and skips warpstomp port/stomp.
     * @see adventureland_mongodb node/server.js warpstomp
     */
    assumeFieldgenDampening?: boolean;
  },
): SkillUtilityDebuffSchedule[] {
  const schedules: SkillUtilityDebuffSchedule[] = [];
  if (!abilities) return schedules;
  const includeVisual = Boolean(context?.includeVisualOnlyDebuffs);

  for (const [key, def] of Object.entries(abilities)) {
    if (def.unlimited) continue;
    if (SKIP_ABILITIES.has(key)) continue;
    // Server skips the whole warpstomp cast effect while dampened (no stun).
    if (context?.assumeFieldgenDampening && key === "warpstomp") continue;

    const skillDef = gSkill(G, key);
    const auraCond = def.condition ?? skillDef?.condition;
    if ((def.aura || skillDef?.aura) && auraCond) continue;

    if (!def.cooldown || def.cooldown <= 0) continue;

    const condKey = resolveMonsterAbilityConditionKey(G, key, def);
    if (!condKey) continue;
    const include = includeVisual
      ? conditionSchedulesOnPlayerFromMonsterAbility(G, condKey)
      : conditionAffectsIncomingDps(G, condKey);
    if (!include) continue;

    if (context?.monster && context.player) {
      const mitigated = monsterAbilityMitigatedHit(key, def, G, context.monster, context.player);
      if (!monsterCastConditionApplies(condKey, mitigated, context.player.hp)) continue;
    }

    const durationMs = monsterAbilityDebuffDurationMs(G, key, def, condKey);
    if (durationMs <= 0) continue;

    schedules.push({
      key: condKey,
      cooldownMs: def.cooldown,
      durationMs,
      sourceAbilityKey: key,
    });
  }

  return schedules;
}

/** Uptime-weighted player outgoing reduction from monster cooldown abilities. */
export function monsterAbilityPlayerOutgoingImpact(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  targetResist?: ConditionResistStats & { hp?: number; armor?: number; resistance?: number },
  monster?: CombatEntity,
  options?: { assumeFieldgenDampening?: boolean },
): {
  frequencyMultiplier: number;
  attackMultiplier: number;
  skillBlockMultiplier: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const assumeFieldgenDampening = Boolean(options?.assumeFieldgenDampening);
  const schedules = collectMonsterAbilityPlayerDebuffSchedules(G, abilities, {
    monster,
    player: targetResist,
    assumeFieldgenDampening,
  });
  return playerOutgoingDebuffFromSchedules(
    G,
    schedules,
    (schedule, uptime) => {
      const cdSec = (schedule.cooldownMs / 1000).toFixed(1);
      return `monster ability · ~${(uptime * 100).toFixed(0)}% uptime · ${cdSec}s cd`;
    },
    targetResist,
  );
}
