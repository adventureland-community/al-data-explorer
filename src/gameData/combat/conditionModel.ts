import type { GearAbility } from "./estimateAbilityDps";
import type { CustomGData } from "../../GDataContext";
import {
  abilityProcConditionKey,
  burnDurationMs,
  burnTickIntervalMs,
  chargeBuffAttackMpCostDelta as chargeBuffAttackMpCostDeltaFromG,
  chargeBuffFrequencyFromG,
  BURN_DURATION_MS_SERVER,
  conditionApplyChance,
  conditionDebuffLine,
  conditionDurationResistScale,
  estimateWovenAvgStacks,
  sugarrushAttackMpCostDelta,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
  WOVEN_SPEED_PER_STACK_SERVER,
} from "./gConditions";
import { burnResistanceScale, type HitTarget } from "./hitModifiers";
import type { HitDamageTarget } from "./estimateHitDamage";
import { gConditionEntry, gSkill } from "./gIndexTypes";
import { resolveSkillDebuffCondition } from "./skillDebuffCondition";

/** @deprecated Use burnTickIntervalMs(G) — default matches G.conditions.burned.interval. */
export const BURN_TICK_MS = 210;
/** @deprecated Use burnDurationMs(G) — server uses 5000ms when G has no duration. */
export const BURN_DURATION_MS = BURN_DURATION_MS_SERVER;
/** Server G.conditions.sugarrush.duration */
export const SUGARRUSH_DURATION_MS = 10_000;
/** Server G.conditions.sugarrush.frequency → APS (`apply_stats` ÷100). */
export const SUGARRUSH_FREQUENCY_BONUS = 2.4;

/** @deprecated Use chargeBuffFrequencyFromG(G, abilities). G units before ÷100. */
export const POWER_BUFF = { frequency: 360, durationMs: 4000 };
/** @deprecated Use chargeBuffFrequencyFromG(G, abilities). G units before ÷100. */
export const XPOWER_BUFF = { frequency: 480, durationMs: 6000 };

export function chargeBuffFrequencyBonus(
  abilities: Record<string, { key: string }>,
  G?: CustomGData,
): number {
  if (G) return chargeBuffFrequencyFromG(G, abilities);
  if (abilities.xpower) return XPOWER_BUFF.frequency / 100;
  if (abilities.power) return POWER_BUFF.frequency / 100;
  return 0;
}

/** Attack mp_cost delta while charge buff is assumed (G.conditions.power/xpower.mp_cost). */
export function chargeBuffAttackMpCostDelta(
  abilities: Record<string, { key: string }>,
  G?: CustomGData,
): number {
  if (!G) return 0;
  return chargeBuffAttackMpCostDeltaFromG(G, abilities);
}

export type ActiveBurn = {
  intensity: number;
  msRemaining: number;
  msUntilNextTick: number;
  tickIntervalMs: number;
};

/** Burn tick damage: ceil(intensity / 5) per server conditions loop. */
export function burnTickDamage(intensity: number): number {
  return Math.ceil(intensity / 5);
}

/**
 * Server complete_attack: burned / stunned / most debuffs only when `target.hp > attack`
 * (non-lethal hit). Formulation uses expected mitigated hit vs remaining HP.
 */
export function conditionAppliesBeforeKill(hitDamage: number, targetHp?: number): boolean {
  if (targetHp == null || targetHp <= 0) return true;
  if (hitDamage <= 0) return false;
  return targetHp > hitDamage;
}

/** Alias for on-hit condition policy (burn, poison, stun, etc.). */
export const onHitConditionApplies = conditionAppliesBeforeKill;

/**
 * Server complete_attack lethal guard per condition key.
 * `woven` is exempt — applied even when `target.hp <= attack`.
 */
export function onHitConditionAppliesForKey(
  conditionKey: string,
  hitDamage: number,
  targetHp?: number,
): boolean {
  if (conditionKey === "woven") return true;
  return conditionAppliesBeforeKill(hitDamage, targetHp);
}

/**
 * Server commence_attack / complete_attack: hostile skills with G.skills[key].condition
 * (poisonarrow → poisoned, snowball → frozen, etc.).
 */
/** Server commence_attack: zero-damage utility skills apply when target.hp > 0. */
export function utilityConditionApplies(targetHp?: number): boolean {
  if (targetHp == null) return true;
  return targetHp > 0;
}

export function recordSkillConditionProc(
  G: CustomGData,
  skillKey: string,
  hitDamage: number,
  procTarget: HitDamageTarget,
  debuffProcCounts: Record<string, number>,
  mode: "onHit" | "utility" = "onHit",
  onApplied?: (conditionKey: string, durationMs?: number) => void,
): void {
  if (procTarget.immune) return;
  const skill = gSkill(G, skillKey);
  const resolved = resolveSkillDebuffCondition(G, skillKey, skill);
  const condKey = resolved?.conditionKey;
  if (!condKey) return;
  const cond = gConditionEntry(G, condKey);
  if (cond?.buff) return;
  const applies =
    mode === "utility"
      ? utilityConditionApplies(procTarget.hp)
      : onHitConditionAppliesForKey(condKey, hitDamage, procTarget.hp);
  if (!applies) return;
  debuffProcCounts[condKey] = (debuffProcCounts[condKey] ?? 0) + 1;
  onApplied?.(condKey, resolved?.durationMs);
}

export function burnTicksInDuration(durationMs: number, tickMs = BURN_TICK_MS): number {
  return Math.floor(durationMs / tickMs);
}

/**
 * Expected burn DoT from one proc (formulation).
 * Server: firesistance resist roll may fail the apply; new-hit intensity is unscaled;
 * FR only scales existing intensity on stack (see applyBurnProc).
 */
export function burnTotalDamageFromProc(
  hitDamage: number,
  options?: {
    durationMs?: number;
    unlimited?: boolean;
    target?: HitTarget;
    G?: CustomGData;
  },
): number {
  if (hitDamage <= 0) return 0;
  if (!conditionAppliesBeforeKill(hitDamage, options?.target?.hp)) return 0;
  const G = options?.G;
  const landChance = G && options?.target ? conditionApplyChance(G, "burned", options.target) : 1;
  if (landChance <= 0) return 0;

  let durationMs = options?.durationMs ?? (G ? burnDurationMs(G) : BURN_DURATION_MS);
  if (G && options?.target) {
    durationMs *= conditionDurationResistScale(G, "burned", options.target);
  }
  const tickMs = G ? burnTickIntervalMs(G) : BURN_TICK_MS;
  const ticks = burnTicksInDuration(durationMs, tickMs);
  let total = burnTickDamage(hitDamage) * ticks;
  if (options?.unlimited) {
    total = Math.round(total * 1.15);
  }
  return total * landChance;
}

/**
 * Apply a burn proc (server add_condition burned).
 * Resist via G.conditions.burned.defense (firesistance). Intensity:
 * `max(existing||1, trunc(scale*existing/divider + hit))` — new hit unscaled; scale only on existing.
 */
export function applyBurnProc(
  burns: ActiveBurn[],
  hitDamage: number,
  unlimited?: boolean,
  target?: HitTarget,
  G?: CustomGData,
  rng: () => number = Math.random,
): ActiveBurn[] {
  if (hitDamage <= 0) return burns;
  if (!conditionAppliesBeforeKill(hitDamage, target?.hp)) return burns;
  if (G && target) {
    const landChance = conditionApplyChance(G, "burned", target);
    if (landChance <= 0 || rng() >= landChance) return burns;
  }

  const scale = target ? burnResistanceScale(target) : 1;
  const divider = unlimited ? 1.5 : 3;
  const existingBurn = burns[0];
  const existingIntensity = existingBurn?.intensity ?? 0;
  const existingMs = existingBurn?.msRemaining ?? 0;
  const intensity = Math.max(
    existingIntensity || 1,
    Math.trunc((scale * existingIntensity) / divider + hitDamage),
  );

  const baseDurationMs = G ? burnDurationMs(G) : BURN_DURATION_MS;
  let durationMs = baseDurationMs;
  if (G && target) {
    durationMs *= conditionDurationResistScale(G, "burned", target);
  }
  // Server add_condition burned: extend duration when restacking (divider 3 gear only).
  if (divider === 3 && existingMs > 0) {
    durationMs = Math.trunc(
      scale *
        Math.min(
          12000,
          Math.max(
            baseDurationMs + 400,
            Math.min(8000, baseDurationMs / 4 + (50 * hitDamage) / (existingIntensity + 200)),
          ),
        ),
    );
    if (G && target) {
      durationMs *= conditionDurationResistScale(G, "burned", target);
    }
  }
  durationMs = Math.max(existingMs, durationMs);

  const tickMs = G ? burnTickIntervalMs(G) : BURN_TICK_MS;
  const msUntilNextTick = existingBurn?.msUntilNextTick ?? tickMs;
  return [{ intensity, msRemaining: durationMs, msUntilNextTick, tickIntervalMs: tickMs }];
}

/** Advance burn timers and return tick damage dealt this step. */
export function tickBurnDoTs(
  burns: ActiveBurn[],
  deltaMs: number,
): { damage: number; burns: ActiveBurn[] } {
  if (burns.length === 0 || deltaMs <= 0) {
    return { damage: 0, burns };
  }

  let damage = 0;
  const next: ActiveBurn[] = [];

  for (const burn of burns) {
    const msRemaining = burn.msRemaining - deltaMs;
    let msUntilTick = burn.msUntilNextTick - deltaMs;

    while (msRemaining > 0 && msUntilTick <= 0) {
      damage += burnTickDamage(burn.intensity);
      msUntilTick += burn.tickIntervalMs;
    }

    if (msRemaining > 0) {
      next.push({
        intensity: burn.intensity,
        msRemaining,
        msUntilNextTick: msUntilTick,
        tickIntervalMs: burn.tickIntervalMs,
      });
    }
  }

  return { damage, burns: next };
}

/** G.conditions.* flat tick effect (eburn damage, eheal heal from merchant throw). */
export type ActiveFixedDot = {
  damagePerTick: number;
  healPerTick: number;
  msRemaining: number;
  msUntilNextTick: number;
  tickIntervalMs: number;
};

export function applyFixedConditionDot(
  dots: ActiveFixedDot[],
  G: CustomGData,
  conditionKey: string,
): ActiveFixedDot[] {
  const cond = G.conditions?.[conditionKey as keyof CustomGData["conditions"]] as
    | { damage?: number; heal?: number; interval?: number; duration?: number }
    | undefined;
  const damagePerTick = cond?.damage ?? 0;
  const healPerTick = cond?.heal ?? 0;
  const tickIntervalMs = cond?.interval ?? 0;
  const durationMs = cond?.duration ?? 0;
  if ((damagePerTick <= 0 && healPerTick <= 0) || tickIntervalMs <= 0 || durationMs <= 0) {
    return dots;
  }
  return [
    {
      damagePerTick,
      healPerTick,
      msRemaining: durationMs,
      msUntilNextTick: tickIntervalMs,
      tickIntervalMs,
    },
  ];
}

export function tickFixedDoTs(
  dots: ActiveFixedDot[],
  deltaMs: number,
): { damage: number; heal: number; dots: ActiveFixedDot[] } {
  if (dots.length === 0 || deltaMs <= 0) {
    return { damage: 0, heal: 0, dots };
  }

  let damage = 0;
  let heal = 0;
  const next: ActiveFixedDot[] = [];

  for (const dot of dots) {
    const msRemaining = dot.msRemaining - deltaMs;
    let msUntilTick = dot.msUntilNextTick - deltaMs;

    while (msRemaining > 0 && msUntilTick <= 0) {
      damage += dot.damagePerTick;
      heal += dot.healPerTick;
      msUntilTick += dot.tickIntervalMs;
    }

    if (msRemaining > 0) {
      next.push({
        damagePerTick: dot.damagePerTick,
        healPerTick: dot.healPerTick,
        msRemaining,
        msUntilNextTick: msUntilTick,
        tickIntervalMs: dot.tickIntervalMs,
      });
    }
  }

  return { damage, heal, dots: next };
}

/** Expected sugarrush uptime fraction over a window (independent procs). */
export function sugarrushUptimeFactor(
  procRate: number,
  simDurationMs: number,
  G?: CustomGData,
): number {
  if (procRate <= 0 || simDurationMs <= 0) return 0;
  const buffDurationMs = G ? sugarrushDurationMs(G) : SUGARRUSH_DURATION_MS;
  const coverage = Math.min(1, buffDurationMs / simDurationMs);
  return Math.min(1, procRate * coverage * 4);
}

/** Effective frequency with sugarrush buff uptime. */
export function effectiveFrequencyWithSugarrush(
  baseFrequency: number,
  sugarrushAttr0: number,
  simDurationMs = 30_000,
  G?: CustomGData,
): number {
  const procRate = Math.min(1, sugarrushAttr0 / 100);
  const uptime = sugarrushUptimeFactor(procRate, simDurationMs, G);
  const freqBonus = G ? sugarrushFrequencyBonus(G) : SUGARRUSH_FREQUENCY_BONUS;
  return baseFrequency + freqBonus * uptime;
}

/**
 * Sustained attack mp_cost delta from sugarrush uptime
 * (G.conditions.sugarrush.mp_cost × expected uptime).
 */
export function sugarrushAttackMpCostDeltaWeighted(
  sugarrushAttr0: number,
  simDurationMs = 30_000,
  G?: CustomGData,
): number {
  if (!G || sugarrushAttr0 <= 0) return 0;
  const procRate = Math.min(1, sugarrushAttr0 / 100);
  const uptime = sugarrushUptimeFactor(procRate, simDurationMs, G);
  if (uptime <= 0) return 0;
  return sugarrushAttackMpCostDelta(G) * uptime;
}

export type ProcOutcome =
  | { kind: "burn"; hitDamage: number; unlimited?: boolean }
  | { kind: "sugarrush" }
  | { kind: "debuff"; key: string; label: string; detail: string };

/** Classify on-hit proc — only burn and sugarrush add to outgoing DPS. */
export function classifyAbilityProc(
  ability: GearAbility,
  hitDamage: number,
  G?: CustomGData,
): ProcOutcome | null {
  const condKey = abilityProcConditionKey(ability.key);
  if (condKey && G) {
    const line = conditionDebuffLine(G, condKey);
    if (ability.key === "weave") {
      const stacks = estimateWovenAvgStacks(1, G, true);
      return {
        kind: "debuff",
        key: condKey,
        label: line.label,
        detail: `${line.detail} · ~${stacks.toFixed(
          0,
        )} stacks (−${WOVEN_SPEED_PER_STACK_SERVER}/stack)`,
      };
    }
    return { kind: "debuff", key: condKey, label: line.label, detail: line.detail };
  }

  if (ability.attr0 <= 0) return null;

  switch (ability.key) {
    case "burn":
      return { kind: "burn", hitDamage, unlimited: ability.unlimited };
    case "sugarrush":
      return { kind: "sugarrush" };
    default:
      return null;
  }
}
