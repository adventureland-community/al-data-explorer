import type { CustomGData } from "../../GDataContext";
import type { GearAbility } from "./estimateAbilityDps";
import { abilityProcRateOnMap, type MapProcMultipliers } from "./mapProcMultipliers";
import type { ConditionKey } from "./gIndexTypes";

function gearAbilityProcRate(ability: GearAbility, mapProc?: MapProcMultipliers): number {
  return abilityProcRateOnMap(ability, mapProc);
}
/** Subset of G.conditions fields used by combat sim. */
export type GConditionEntry = {
  name?: string;
  explanation?: string;
  duration?: number;
  interval?: number;
  /** Multiplier applied to frequency while active (server: calculate_common_stats). */
  frequencym?: number;
  /** While active, blocks auto-attacks (stunned, frozen, etc.). */
  blocked?: boolean;
  /** Potion restore multiplier while active. */
  potionsm?: number;
  healm?: number;
  speed?: number;
  /** Cap entity.speed while active (server calculate_common_stats for tangled). */
  set_speed?: number;
  frequency?: number;
  output?: number;
  /** Attack mp_cost delta while buff is active (server → a_mp_cost). */
  mp_cost?: number;
  /** Reflection chance while Reflective Shield is up. */
  reflection?: number;
  /** Server reflection cap while this condition is active (player.s.reflection). */
  cap_reflection?: number;
  incdmgamp?: number;
  debuff?: boolean;
  buff?: boolean;
  /** Server purify skips persistent spawn buffs (fullguardx, etc.). */
  persistent?: boolean;
  armor?: number;
  evasion?: number;
  resistance?: number;
  range?: number;
  /** Primary attributes applied via apply_stats (purifier str, weakness dex/str, …). */
  str?: number;
  dex?: number;
  int?: number;
  vit?: number;
  for?: number;
  courage?: number;
  mcourage?: number;
  pcourage?: number;
  /** Target stat that resists application (server add_condition). */
  defense?: string;
};

export function gCondition(G: CustomGData, key: string): GConditionEntry | undefined {
  return G.conditions?.[key as ConditionKey] as GConditionEntry | undefined;
}

/**
 * Server `apply_stats`: `player.frequency += prop.frequency / 100`.
 * G.conditions / item props store frequency in G units; combat APS uses this scale.
 * (Item loadout already divides in applyItemStats; condition buffs must too.)
 */
export function gFrequencyToAps(gFrequency: number): number {
  return gFrequency / 100;
}

/** Format a G.conditions frequency delta for Buffs UI (G units, not APS). */
export function formatGFrequencyDelta(gFrequency: number): string {
  return `${gFrequency > 0 ? "+" : ""}${gFrequency} frequency`;
}

/**
 * Combat-relevant self-buff stats on a G.conditions entry.
 * Some skill conditions (e.g. charging) omit `buff: true` in public G but still apply via
 * player.s.* → apply_stats on the server.
 */
export function conditionGrantsSelfBuffStats(cond: GConditionEntry | undefined): boolean {
  if (!cond) return false;
  return (
    (typeof cond.frequency === "number" && cond.frequency !== 0) ||
    (typeof cond.output === "number" && cond.output !== 0) ||
    (typeof cond.armor === "number" && cond.armor !== 0) ||
    (typeof cond.evasion === "number" && cond.evasion !== 0) ||
    (typeof cond.resistance === "number" && cond.resistance !== 0) ||
    (typeof cond.reflection === "number" && cond.reflection !== 0) ||
    (typeof cond.speed === "number" && cond.speed !== 0) ||
    (typeof cond.mp_cost === "number" && cond.mp_cost !== 0) ||
    (typeof cond.courage === "number" && cond.courage !== 0) ||
    (typeof cond.mcourage === "number" && cond.mcourage !== 0) ||
    (typeof cond.pcourage === "number" && cond.pcourage !== 0)
  );
}

/** Stats checked by G.conditions.*.defense and duration resists. */
export type ConditionResistStats = {
  firesistance?: number;
  pnresistance?: number;
  fzresistance?: number;
  phresistance?: number;
  stresistance?: number;
};

/**
 * Chance a condition lands after the server defense resist roll
 * (`Math.random() < target[def.defense]/100` → fail).
 */
export function conditionApplyChance(
  G: CustomGData,
  conditionKey: string,
  target?: ConditionResistStats,
): number {
  if (!target) return 1;
  const defense = gCondition(G, conditionKey)?.defense;
  if (!defense) return 1;
  const resist = (target as Record<string, number | undefined>)[defense] ?? 0;
  if (!Number.isFinite(resist) || resist <= 0) return 1;
  return Math.max(0, 1 - Math.min(100, resist) / 100);
}

/**
 * Duration scale after land: poisoned ×(100−pnresistance)/100;
 * any debuff ×(100−stresistance)/100 (server add_condition).
 */
export function conditionDurationResistScale(
  G: CustomGData,
  conditionKey: string,
  target?: ConditionResistStats,
): number {
  if (!target) return 1;
  let scale = 1;
  if (conditionKey === "poisoned" && (target.pnresistance ?? 0) > 0) {
    scale *= Math.max(0, (100 - Math.min(100, target.pnresistance ?? 0)) / 100);
  }
  if (gCondition(G, conditionKey)?.debuff && (target.stresistance ?? 0) > 0) {
    scale *= Math.max(0, (100 - Math.min(100, target.stresistance ?? 0)) / 100);
  }
  return scale;
}

/** Server add_condition woven stacks use −3 speed per stack (G.speed is not per-stack). */
export const WOVEN_SPEED_PER_STACK_SERVER = 3;
export const WOVEN_MAX_STACKS_MONSTER = 20;
export const WOVEN_MAX_STACKS_PLAYER = 5;

export function conditionLabel(G: CustomGData, key: string): string {
  return gCondition(G, key)?.name ?? key;
}

export function conditionExplanation(G: CustomGData, key: string): string {
  return gCondition(G, key)?.explanation ?? key;
}

export function conditionDurationMs(G: CustomGData, key: string, fallbackMs = 5000): number {
  const d = gCondition(G, key)?.duration;
  return typeof d === "number" && d > 0 ? d : fallbackMs;
}

/** Frequency multiplier while condition is active; prefers G.conditions.frequencym. */
export function conditionFrequencyMultiplier(G: CustomGData, key: string): number {
  const cond = gCondition(G, key);
  if (cond?.frequencym != null && cond.frequencym > 0) return cond.frequencym;
  return 1;
}

/** Potion effectiveness while poisoned; from G.conditions.poisoned.potionsm. */
export function poisonedPotionMultiplier(G: CustomGData): number {
  return gCondition(G, "poisoned")?.potionsm ?? 0.5;
}

/** Heal effectiveness while poisoned; from G.conditions.poisoned.healm. */
export function poisonedHealMultiplier(G: CustomGData): number {
  return gCondition(G, "poisoned")?.healm ?? 0.25;
}

/** Stack G.conditions.frequencym for active debuff keys (mirrors calculate_common_stats). */
export function stackedFrequencyMultiplier(G: CustomGData, conditionKeys: string[]): number {
  let mult = 1;
  for (const key of conditionKeys) {
    const fm = conditionFrequencyMultiplier(G, key);
    if (fm < 1) mult *= fm;
  }
  return mult;
}

/** Player poisoned sim option — G.conditions.poisoned.frequencym slows autos. */
export function playerPoisonedFrequencyMultiplier(G: CustomGData, poisoned?: boolean): number {
  return poisoned ? conditionFrequencyMultiplier(G, "poisoned") : 1;
}

/** Server add_condition burned uses 5000ms duration (not in G.conditions.burned). */
export const BURN_DURATION_MS_SERVER = 5000;

/** Burn tick interval from G.conditions.burned.interval. */
export function burnTickIntervalMs(G: CustomGData): number {
  const interval = gCondition(G, "burned")?.interval;
  return typeof interval === "number" && interval > 0 ? interval : 210;
}

export function burnDurationMs(G: CustomGData): number {
  const fromG = gCondition(G, "burned")?.duration;
  if (typeof fromG === "number" && fromG > 0) return fromG;
  return BURN_DURATION_MS_SERVER;
}

/** Charge glove buff frequency in G units (for Buffs display). */
export function chargeBuffFrequencyGUnits(
  G: CustomGData,
  abilities: Record<string, { key: string }>,
): number {
  if (abilities.xpower) {
    const freq = gCondition(G, "xpower")?.frequency;
    return typeof freq === "number" ? freq : 480;
  }
  if (abilities.power) {
    const freq = gCondition(G, "power")?.frequency;
    return typeof freq === "number" ? freq : 360;
  }
  return 0;
}

/** Charge glove buff APS from G.conditions.power / xpower (`apply_stats` ÷100). */
export function chargeBuffFrequencyFromG(
  G: CustomGData,
  abilities: Record<string, { key: string }>,
): number {
  return gFrequencyToAps(chargeBuffFrequencyGUnits(G, abilities));
}

/**
 * Attack mp_cost delta while charge glove buff is assumed up
 * (G.conditions.power/xpower.mp_cost → a_mp_cost on server).
 */
export function chargeBuffAttackMpCostDelta(
  G: CustomGData,
  abilities: Record<string, { key: string }>,
): number {
  const key = abilities.xpower ? "xpower" : abilities.power ? "power" : null;
  if (!key) return 0;
  const mpCost = gCondition(G, key)?.mp_cost;
  return typeof mpCost === "number" ? mpCost : 0;
}

export function chargeBuffDurationMs(G: CustomGData, abilityKey: "power" | "xpower"): number {
  const skill = G.skills?.[abilityKey];
  const fromSkill = skill?.duration;
  if (typeof fromSkill === "number" && fromSkill > 0) return fromSkill;
  const fromCond = gCondition(G, abilityKey)?.duration;
  return typeof fromCond === "number" && fromCond > 0
    ? fromCond
    : abilityKey === "xpower"
    ? 6000
    : 4000;
}

/** Sugar rush frequency in G units (for Buffs display). */
export function sugarrushFrequencyGUnits(G: CustomGData): number {
  const freq = gCondition(G, "sugarrush")?.frequency;
  return typeof freq === "number" ? freq : 240;
}

/** Sugar rush APS bonus from G.conditions.sugarrush.frequency (`apply_stats` ÷100). */
export function sugarrushFrequencyBonus(G: CustomGData): number {
  return gFrequencyToAps(sugarrushFrequencyGUnits(G));
}

export function sugarrushDurationMs(G: CustomGData): number {
  return conditionDurationMs(G, "sugarrush", 10_000);
}

/** Attack mp_cost delta while sugarrush is active (G.conditions.sugarrush.mp_cost → a_mp_cost). */
export function sugarrushAttackMpCostDelta(G: CustomGData): number {
  const mpCost = gCondition(G, "sugarrush")?.mp_cost;
  return typeof mpCost === "number" ? mpCost : 0;
}

/** Extra damage taken % from G.conditions.*.incdmgamp (e.g. marked +10, cursed +20). */
export function conditionIncDmgAmp(G: CustomGData, key: string): number {
  const amp = gCondition(G, key)?.incdmgamp;
  return typeof amp === "number" ? amp : 0;
}

/** Numeric stat from a G condition entry (frequency, mp_cost, etc.). */
export function conditionStat(G: CustomGData, key: string, stat: keyof GConditionEntry): number {
  const value = gCondition(G, key)?.[stat];
  return typeof value === "number" ? value : 0;
}

export function conditionDebuffLine(
  G: CustomGData,
  key: string,
  suffix?: string,
): { key: string; label: string; detail: string } {
  const detail = suffix
    ? `${conditionExplanation(G, key)} · ${suffix}`
    : conditionExplanation(G, key);
  return { key, label: conditionLabel(G, key), detail };
}

/** Gear ability key → condition applied on successful proc. */
export function abilityProcConditionKey(abilityKey: string): string | null {
  switch (abilityKey) {
    case "poison":
      return "poisoned";
    case "freeze":
      return "frozen";
    case "weave":
      return "woven";
    case "bash":
      return "stunned";
    default:
      return null;
  }
}

/** Steady-state proc uptime from hit rate and condition duration. */
export function estimateConditionUptime(
  procRatePerHit: number,
  hitFrequency: number,
  durationMs: number,
): number {
  if (procRatePerHit <= 0 || hitFrequency <= 0 || durationMs <= 0) return 0;
  return Math.min(1, procRatePerHit * hitFrequency * (durationMs / 1000));
}

/** Average woven stacks with 100% weave proc (server stack cap). */
export function estimateWovenAvgStacks(
  hitFrequency: number,
  G: CustomGData,
  targetIsMonster = true,
): number {
  const durationMs = conditionDurationMs(G, "woven", 1000);
  const maxStacks = targetIsMonster ? WOVEN_MAX_STACKS_MONSTER : WOVEN_MAX_STACKS_PLAYER;
  return Math.min(maxStacks, Math.max(1, hitFrequency * (durationMs / 1000)));
}

export function wovenSpeedPenalty(stacks: number): number {
  return -WOVEN_SPEED_PER_STACK_SERVER * stacks;
}

/** Server calculate_common_stats: entity.speed floor. */
export const SERVER_MIN_ENTITY_SPEED = 1;

/** G.conditions.woven.speed applied once while woven is active (in addition to per-stack). */
export function wovenGConditionSpeed(G: CustomGData): number {
  return gCondition(G, "woven")?.speed ?? 0;
}

/**
 * Server calculate_monster_stats apply_stats: instance C.speed (−3/stack) plus G.conditions.woven.speed.
 * G.explanation says 3/stack; G.speed (−10) is also applied — both are live on main.
 */
export function wovenTotalSpeedDelta(stacks: number, G: CustomGData): number {
  if (stacks <= 0) return 0;
  return wovenGConditionSpeed(G) + wovenSpeedPenalty(stacks);
}

export function effectiveMonsterSpeedAfterWoven(
  baseSpeed: number,
  stacks: number,
  G: CustomGData,
): number {
  return Math.max(SERVER_MIN_ENTITY_SPEED, baseSpeed + wovenTotalSpeedDelta(stacks, G));
}

/** G.conditions.frozen.speed (−40) via apply_stats while frozen is active. */
export function frozenConditionSpeed(G: CustomGData): number {
  return gCondition(G, "frozen")?.speed ?? 0;
}

/**
 * Expected charge speed with frozen uptime (apply_stats Δspeed × uptime).
 * Runs with other conditions (woven) before night / tangled on the server.
 */
export function applyExpectedFrozenSpeed(
  speed: number,
  frozenUptime: number,
  G: CustomGData,
): number {
  const u = Math.min(1, Math.max(0, frozenUptime));
  if (u <= 0) return speed;
  const delta = frozenConditionSpeed(G);
  if (delta === 0) return speed;
  return Math.max(SERVER_MIN_ENTITY_SPEED, speed + delta * u);
}

/** G.conditions.cursed.speed (−20) via apply_stats while cursed is active. */
export function cursedConditionSpeed(G: CustomGData): number {
  return gCondition(G, "cursed")?.speed ?? 0;
}

/**
 * Expected charge speed with cursed uptime (apply_stats Δspeed × uptime).
 * Runs with other conditions (woven/frozen) before night / tangled on the server.
 */
export function applyExpectedCursedSpeed(
  speed: number,
  cursedUptime: number,
  G: CustomGData,
): number {
  const u = Math.min(1, Math.max(0, cursedUptime));
  if (u <= 0) return speed;
  const delta = cursedConditionSpeed(G);
  if (delta === 0) return speed;
  return Math.max(SERVER_MIN_ENTITY_SPEED, speed + delta * u);
}

/**
 * Steady-state frozen uptime from gear freeze procs (ability key → frozen).
 */
export function gearAbilityFrozenUptime(
  G: CustomGData,
  abilities: Record<string, GearAbility> | undefined,
  hitFrequency: number,
  options?: {
    targetImmune?: boolean;
    targetResist?: ConditionResistStats;
    mapProc?: MapProcMultipliers;
  },
): number {
  if (options?.targetImmune || hitFrequency <= 0 || !abilities?.freeze) return 0;
  const applyChance = conditionApplyChance(G, "frozen", options?.targetResist);
  if (applyChance <= 0) return 0;
  const procRate = gearAbilityProcRate(abilities.freeze, options?.mapProc) * applyChance;
  const durationMs =
    conditionDurationMs(G, "frozen") *
    conditionDurationResistScale(G, "frozen", options?.targetResist);
  return estimateConditionUptime(procRate, hitFrequency, durationMs);
}

/**
 * Server calculate_common_stats: if (entity.s.tangled) entity.speed = min(speed, 24).
 * Prefer G.conditions.tangled.set_speed when present.
 */
export function tangledSpeedCap(G: CustomGData): number {
  return gCondition(G, "tangled")?.set_speed ?? 24;
}

/**
 * Expected speed while tangled for a fraction of fight time (formulation average).
 * Server applies the hard cap after night in calculate_common_stats — call this last.
 */
export function applyExpectedTangledSpeed(
  speed: number,
  tangledUptime: number,
  G: CustomGData,
): number {
  const u = Math.min(1, Math.max(0, tangledUptime));
  if (u <= 0) return speed;
  const capped = Math.min(speed, tangledSpeedCap(G));
  return speed * (1 - u) + capped * u;
}

/**
 * Expected charge speed with woven stacks and expected tangled uptime (speed cap while tangled).
 * Does not apply night — server night runs before tangled; callers that model night must
 * apply `applyServerNightMonsterSpeed` between woven and tangled.
 */
export function effectiveMonsterSpeedAfterWovenAndTangled(
  baseSpeed: number,
  wovenStacks: number,
  tangledUptime: number,
  G: CustomGData,
): number {
  const wovenSpeed = effectiveMonsterSpeedAfterWoven(baseSpeed, wovenStacks, G);
  return applyExpectedTangledSpeed(wovenSpeed, tangledUptime, G);
}

/** Average woven stacks from 100% weave procs, or 0 when immune / no weave gear. */
export function wovenStacksFromAbilities(
  G: CustomGData,
  abilities: Record<string, GearAbility> | undefined,
  hitFrequency: number,
  targetImmune = false,
  targetIsMonster = true,
): number {
  if (targetImmune || !abilities?.weave || hitFrequency <= 0) return 0;
  return estimateWovenAvgStacks(hitFrequency, G, targetIsMonster);
}

/** Server stunned duration on gear stun proc (complete_attack), not G.conditions.stunned.duration. */
export const STUN_PROC_DURATION_MS_SERVER = 2000;

export function conditionBlocksAttacks(G: CustomGData, key: string): boolean {
  return Boolean(gCondition(G, key)?.blocked);
}

/**
 * Server is_disabled(entity) for monsters — blocks warp_on_hit among other actions.
 * @see adventureland_mongodb js/old_common_functions.js is_disabled
 */
export function conditionDisablesMonster(G: CustomGData, key: string): boolean {
  if (conditionBlocksAttacks(G, key)) return true;
  // Server checks sleeping even though G.conditions.sleeping lacks blocked.
  if (key === "sleeping") return true;
  return false;
}

/** Attack frequency multiplier while condition is fully active (0 when blocked). */
export function conditionActiveFrequencyFactor(G: CustomGData, key: string): number {
  if (conditionBlocksAttacks(G, key)) return 0;
  return conditionFrequencyMultiplier(G, key);
}

export type SkillUtilityDebuffSchedule = {
  key: string;
  cooldownMs: number;
  durationMs: number;
  /** Monster/player ability that applies this condition (for Timeline cast markers). */
  sourceAbilityKey?: string;
};

export type MonsterIncomingDebuffOptions = {
  G: CustomGData;
  playerAbilities?: Record<string, GearAbility>;
  playerHitFrequency?: number;
  playerStun?: number;
  playerDamageType?: string;
  skillUtilityDebuffs?: SkillUtilityDebuffSchedule[];
  /** G.monsters.*.immune — gear condition procs do not apply. */
  targetImmune?: boolean;
  /** Target status resists (G.conditions.*.defense / pnresistance duration). */
  targetResist?: ConditionResistStats;
  /** Map freeze/poison/burn proc multipliers. */
  mapProc?: MapProcMultipliers;
};

/** Monster output multiplier while condition is fully active (base output 100). */
export function conditionOutputFactor(G: CustomGData, key: string, baseOutput = 100): number {
  const delta = gCondition(G, key)?.output;
  if (typeof delta !== "number" || delta >= 0) return 1;
  return Math.max(5, baseOutput + delta) / baseOutput;
}

function applyConditionUptimeToFactor(
  factor: number,
  G: CustomGData,
  condKey: string,
  uptime: number,
  detailSuffix: string,
  lines: { key: string; label: string; detail: string }[],
): number {
  if (uptime <= 0) return factor;
  const activeFactor = conditionActiveFrequencyFactor(G, condKey);
  if (activeFactor >= 1) return factor;
  const next = factor * (1 - uptime + uptime * activeFactor);
  lines.push(conditionDebuffLine(G, condKey, detailSuffix));
  return next;
}

function applyConditionUptimeToOutputFactor(
  outputFactor: number,
  G: CustomGData,
  condKey: string,
  uptime: number,
  detailSuffix: string,
  lines: { key: string; label: string; detail: string }[],
): number {
  if (uptime <= 0) return outputFactor;
  const activeFactor = conditionOutputFactor(G, condKey);
  if (activeFactor >= 1) return outputFactor;
  const next = outputFactor * (1 - uptime + uptime * activeFactor);
  if (!lines.some((line) => line.key === condKey)) {
    lines.push(conditionDebuffLine(G, condKey, detailSuffix));
  }
  return next;
}

/** Whether a G condition reduces monster incoming DPS (attack rate or hit damage). */
export function conditionAffectsIncomingDps(G: CustomGData, key: string): boolean {
  if (conditionBlocksAttacks(G, key)) return true;
  if (conditionFrequencyMultiplier(G, key) < 1) return true;
  if (conditionOutputFactor(G, key) < 1) return true;
  return false;
}

/**
 * Debuffs to paint / event-sim on the player from monster abilities.
 * Includes combat-relevant conditions plus speed-only G debuffs (tangled).
 */
export function conditionSchedulesOnPlayerFromMonsterAbility(G: CustomGData, key: string): boolean {
  if (conditionAffectsIncomingDps(G, key)) return true;
  const cond = gCondition(G, key);
  return Boolean(cond?.debuff && conditionDurationMs(G, key) > 0);
}

/**
 * Monster attack-frequency and output reduction from player debuffs on the target.
 * Uses G.conditions (frequencym, blocked, output) plus server overrides (stun proc duration, woven speed).
 */
export function monsterIncomingDebuffImpact(options: MonsterIncomingDebuffOptions): {
  factor: number;
  outputFactor: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const {
    G,
    playerAbilities,
    playerHitFrequency = 0,
    playerStun,
    playerDamageType,
    skillUtilityDebuffs,
    targetImmune,
    targetResist,
    mapProc,
  } = options;
  const lines: { key: string; label: string; detail: string }[] = [];
  let factor = 1;
  let outputFactor = 1;

  if (targetImmune) {
    return { factor, outputFactor, lines };
  }

  for (const ability of Object.values(playerAbilities ?? {})) {
    const condKey = abilityProcConditionKey(ability.key);
    if (!condKey) continue;

    const applyChance = conditionApplyChance(G, condKey, targetResist);
    if (applyChance <= 0) continue;

    const rawProcRate = ability.key === "weave" ? 1 : gearAbilityProcRate(ability, mapProc);
    const procRate = rawProcRate * applyChance;
    const durationMs =
      conditionDurationMs(G, condKey) * conditionDurationResistScale(G, condKey, targetResist);
    const uptime = estimateConditionUptime(procRate, playerHitFrequency, durationMs);
    if (uptime <= 0) continue;

    if (ability.key === "weave") {
      const stacks = estimateWovenAvgStacks(playerHitFrequency, G, true);
      const speedDelta = wovenTotalSpeedDelta(stacks, G);
      lines.push(
        conditionDebuffLine(
          G,
          condKey,
          `${(procRate * 100).toFixed(0)}% proc · ~${stacks.toFixed(
            0,
          )} stacks (${speedDelta} speed, −${WOVEN_SPEED_PER_STACK_SERVER}/stack + G.woven.speed)`,
        ),
      );
      continue;
    }

    const resistNote = applyChance < 1 ? ` · ${(applyChance * 100).toFixed(0)}% land (resist)` : "";
    factor = applyConditionUptimeToFactor(
      factor,
      G,
      condKey,
      uptime,
      `${(rawProcRate * 100).toFixed(0)}% proc${resistNote} · ~${(uptime * 100).toFixed(
        0,
      )}% uptime on target`,
      lines,
    );
  }

  if (playerStun && playerStun > 0 && playerDamageType === "physical" && playerHitFrequency > 0) {
    const applyChance = conditionApplyChance(G, "stunned", targetResist);
    if (applyChance > 0) {
      const rawProcRate = Math.min(1, playerStun / 100);
      const procRate = rawProcRate * applyChance;
      const durationMs =
        STUN_PROC_DURATION_MS_SERVER * conditionDurationResistScale(G, "stunned", targetResist);
      const uptime = estimateConditionUptime(procRate, playerHitFrequency, durationMs);
      const resistNote =
        applyChance < 1 ? ` · ${(applyChance * 100).toFixed(0)}% land (resist)` : "";
      factor = applyConditionUptimeToFactor(
        factor,
        G,
        "stunned",
        uptime,
        `${playerStun}% proc${resistNote} · ~${(uptime * 100).toFixed(0)}% uptime on target`,
        lines,
      );
    }
  }

  for (const debuff of skillUtilityDebuffs ?? []) {
    if (debuff.cooldownMs <= 0 || debuff.durationMs <= 0) continue;
    const applyChance = conditionApplyChance(G, debuff.key, targetResist);
    if (applyChance <= 0) continue;
    const durationMs =
      debuff.durationMs * conditionDurationResistScale(G, debuff.key, targetResist);
    const uptime = Math.min(1, (durationMs / debuff.cooldownMs) * applyChance);
    const resistNote = applyChance < 1 ? ` · ${(applyChance * 100).toFixed(0)}% land (resist)` : "";
    const detail = `skill rotation · ~${(uptime * 100).toFixed(0)}% uptime${resistNote}`;
    factor = applyConditionUptimeToFactor(factor, G, debuff.key, uptime, detail, lines);
    outputFactor = applyConditionUptimeToOutputFactor(
      outputFactor,
      G,
      debuff.key,
      uptime,
      detail,
      lines,
    );
  }

  return { factor, outputFactor, lines };
}

export type MonsterDisabledUptimeOptions = {
  G: CustomGData;
  playerAbilities?: Record<string, GearAbility>;
  playerStun?: number;
  playerDamageType?: string;
  playerHitFrequency: number;
  skillDebuffSchedules?: SkillUtilityDebuffSchedule[];
  targetImmune?: boolean;
  targetResist?: ConditionResistStats;
  mapProc?: MapProcMultipliers;
};

/**
 * Expected fraction of time the target is server-disabled (is_disabled),
 * from player stun stat, gear procs, and rotation debuffs on the monster.
 */
export function estimateMonsterDisabledUptime(options: MonsterDisabledUptimeOptions): number {
  const {
    G,
    playerAbilities,
    playerStun,
    playerDamageType,
    playerHitFrequency,
    skillDebuffSchedules,
    targetImmune,
    targetResist,
    mapProc,
  } = options;
  if (targetImmune || playerHitFrequency <= 0) return 0;

  let notDisabled = 1;
  const applyDisablingUptime = (condKey: string, uptime: number) => {
    if (uptime <= 0 || !conditionDisablesMonster(G, condKey)) return;
    notDisabled *= 1 - uptime;
  };

  for (const ability of Object.values(playerAbilities ?? {})) {
    const condKey = abilityProcConditionKey(ability.key);
    if (!condKey) continue;
    const applyChance = conditionApplyChance(G, condKey, targetResist);
    if (applyChance <= 0) continue;
    const rawProcRate = ability.key === "weave" ? 1 : gearAbilityProcRate(ability, mapProc);
    const procRate = rawProcRate * applyChance;
    const durationMs =
      conditionDurationMs(G, condKey) * conditionDurationResistScale(G, condKey, targetResist);
    applyDisablingUptime(
      condKey,
      estimateConditionUptime(procRate, playerHitFrequency, durationMs),
    );
  }

  if (playerStun && playerStun > 0 && playerDamageType === "physical") {
    const applyChance = conditionApplyChance(G, "stunned", targetResist);
    if (applyChance > 0) {
      const procRate = Math.min(1, playerStun / 100) * applyChance;
      const durationMs =
        STUN_PROC_DURATION_MS_SERVER * conditionDurationResistScale(G, "stunned", targetResist);
      applyDisablingUptime(
        "stunned",
        estimateConditionUptime(procRate, playerHitFrequency, durationMs),
      );
    }
  }

  for (const debuff of skillDebuffSchedules ?? []) {
    if (debuff.cooldownMs <= 0 || debuff.durationMs <= 0) continue;
    const applyChance = conditionApplyChance(G, debuff.key, targetResist);
    if (applyChance <= 0) continue;
    const durationMs =
      debuff.durationMs * conditionDurationResistScale(G, debuff.key, targetResist);
    const uptime = Math.min(1, (durationMs / debuff.cooldownMs) * applyChance);
    applyDisablingUptime(debuff.key, uptime);
  }

  return 1 - notDisabled;
}

function applyScheduledPlayerOutgoingDebuff(
  G: CustomGData,
  schedule: SkillUtilityDebuffSchedule,
  detailFor: (uptime: number) => string,
  targetResist?: ConditionResistStats,
): {
  frequencyMultiplier: number;
  attackMultiplier: number;
  skillBlockMultiplier: number;
  lines: { key: string; label: string; detail: string }[];
} | null {
  if (schedule.cooldownMs <= 0 || schedule.durationMs <= 0) return null;
  const applyChance = conditionApplyChance(G, schedule.key, targetResist);
  if (applyChance <= 0) return null;
  const durationMs =
    schedule.durationMs * conditionDurationResistScale(G, schedule.key, targetResist);
  const uptime = Math.min(1, (durationMs / schedule.cooldownMs) * applyChance);
  if (uptime <= 0) return null;

  const lines: { key: string; label: string; detail: string }[] = [];
  const detail = detailFor(uptime);
  let frequencyMultiplier = 1;
  let attackMultiplier = 1;
  let skillBlockMultiplier = 1;

  frequencyMultiplier = applyConditionUptimeToFactor(
    frequencyMultiplier,
    G,
    schedule.key,
    uptime,
    detail,
    lines,
  );
  attackMultiplier = applyConditionUptimeToOutputFactor(
    attackMultiplier,
    G,
    schedule.key,
    uptime,
    detail,
    lines,
  );
  if (conditionBlocksAttacks(G, schedule.key)) {
    skillBlockMultiplier = 1 - uptime + uptime * 0;
  }

  if (frequencyMultiplier >= 1 && attackMultiplier >= 1 && skillBlockMultiplier >= 1) {
    return null;
  }
  return { frequencyMultiplier, attackMultiplier, skillBlockMultiplier, lines };
}

/** Player outgoing reduction from cooldown/duration debuff schedules (G.conditions). */
export function playerOutgoingDebuffFromSchedules(
  G: CustomGData,
  schedules: SkillUtilityDebuffSchedule[],
  detailFor: (schedule: SkillUtilityDebuffSchedule, uptime: number) => string,
  targetResist?: ConditionResistStats,
): {
  frequencyMultiplier: number;
  attackMultiplier: number;
  skillBlockMultiplier: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const lines: { key: string; label: string; detail: string }[] = [];
  let frequencyMultiplier = 1;
  let attackMultiplier = 1;
  let skillBlockMultiplier = 1;

  for (const schedule of schedules) {
    const applied = applyScheduledPlayerOutgoingDebuff(
      G,
      schedule,
      (uptime) => detailFor(schedule, uptime),
      targetResist,
    );
    if (!applied) continue;
    frequencyMultiplier *= applied.frequencyMultiplier;
    attackMultiplier *= applied.attackMultiplier;
    skillBlockMultiplier *= applied.skillBlockMultiplier;
    lines.push(...applied.lines);
  }

  return { frequencyMultiplier, attackMultiplier, skillBlockMultiplier, lines };
}

/**
 * @deprecated Use monsterIncomingDebuffImpact
 */
export function monsterFrequencyFactorFromPlayerDebuffs(
  G: CustomGData,
  abilities: Record<string, GearAbility>,
  playerHitFrequency: number,
): {
  factor: number;
  outputFactor: number;
  lines: { key: string; label: string; detail: string }[];
} {
  return monsterIncomingDebuffImpact({
    G,
    playerAbilities: abilities,
    playerHitFrequency,
  });
}
