import type { GearAbility } from "./estimateAbilityDps";
import type { CustomGData } from "../../GDataContext";
import {
  abilityProcConditionKey,
  burnDurationMs,
  burnTickIntervalMs,
  chargeBuffAttackMpCostDelta as chargeBuffAttackMpCostDeltaFromG,
  chargeBuffFrequencyFromG,
  BURN_DURATION_MS_SERVER,
  conditionDebuffLine,
  estimateWovenAvgStacks,
  sugarrushAttackMpCostDelta,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
  WOVEN_SPEED_PER_STACK_SERVER,
} from "./gConditions";
import { burnResistanceScale, type HitTarget } from "./hitModifiers";

/** @deprecated Use burnTickIntervalMs(G) — default matches G.conditions.burned.interval. */
export const BURN_TICK_MS = 210;
/** @deprecated Use burnDurationMs(G) — server uses 5000ms when G has no duration. */
export const BURN_DURATION_MS = BURN_DURATION_MS_SERVER;
/** Server G.conditions.sugarrush.duration */
export const SUGARRUSH_DURATION_MS = 10_000;
/** Server G.conditions.sugarrush.frequency bonus. */
export const SUGARRUSH_FREQUENCY_BONUS = 240;

/** @deprecated Use chargeBuffFrequencyFromG(G, abilities). */
export const POWER_BUFF = { frequency: 360, durationMs: 4000 };
/** @deprecated Use chargeBuffFrequencyFromG(G, abilities). */
export const XPOWER_BUFF = { frequency: 480, durationMs: 6000 };

export function chargeBuffFrequencyBonus(
  abilities: Record<string, { key: string }>,
  G?: CustomGData,
): number {
  if (G) return chargeBuffFrequencyFromG(G, abilities);
  if (abilities.xpower) return XPOWER_BUFF.frequency;
  if (abilities.power) return POWER_BUFF.frequency;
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

export function burnTicksInDuration(durationMs: number, tickMs = BURN_TICK_MS): number {
  return Math.floor(durationMs / tickMs);
}

/** Total burn damage from one proc at given hit intensity. */
export function burnTotalDamageFromProc(
  hitDamage: number,
  options?: { durationMs?: number; unlimited?: boolean; target?: HitTarget; G?: CustomGData },
): number {
  if (hitDamage <= 0) return 0;
  const G = options?.G;
  const durationMs = options?.durationMs ?? (G ? burnDurationMs(G) : BURN_DURATION_MS);
  const tickMs = G ? burnTickIntervalMs(G) : BURN_TICK_MS;
  const scale = options?.target ? burnResistanceScale(options.target) : 1;
  const intensity = hitDamage * scale;
  const ticks = burnTicksInDuration(durationMs, tickMs);
  let total = burnTickDamage(intensity) * ticks;
  if (options?.unlimited) {
    total = Math.round(total * 1.15);
  }
  return total;
}

/** Apply a burn proc; stacks intensity per server add_condition divider logic (simplified). */
export function applyBurnProc(
  burns: ActiveBurn[],
  hitDamage: number,
  unlimited?: boolean,
  target?: HitTarget,
  G?: CustomGData,
): ActiveBurn[] {
  if (hitDamage <= 0) return burns;
  const scaledHit = hitDamage * (target ? burnResistanceScale(target) : 1);
  const divider = unlimited ? 1.5 : 3;
  const existing = burns[0];
  const intensity = existing
    ? Math.max(existing.intensity, Math.floor(existing.intensity / divider) + scaledHit)
    : scaledHit;
  const durationMs = G ? burnDurationMs(G) : BURN_DURATION_MS;
  const tickMs = G ? burnTickIntervalMs(G) : BURN_TICK_MS;
  return [{ intensity, msRemaining: durationMs, msUntilNextTick: tickMs, tickIntervalMs: tickMs }];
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
