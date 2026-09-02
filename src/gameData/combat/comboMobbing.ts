import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import { comboDamageMultiplier } from "./comboMultiplier";
import type { CombatSimOptions } from "./types";
import type { TotalDpsMode } from "./totalDpsTypes";

/** Server resets target.combo when last_combo is older than 5s. */
export const MOBBING_COMBO_STALE_MS = 5000;

/** Server uses target.targets > 3 for mobbing combo (complete_attack). */
export function mobbingComboEligible(packSize: number): boolean {
  return packSize > 3;
}

/** Primary target + nearby splash targets unless mobPackSize is set explicitly. */
export function mobPackSizeFromOptions(
  options?: Pick<CombatSimOptions, "splashTargetCount" | "mobPackSize">,
): number {
  return options?.mobPackSize ?? (options?.splashTargetCount ?? 0) + 1;
}

export type MobbingComboState = {
  targetCombo: number;
  lastComboAtMs: number;
};

export function createMobbingComboState(): MobbingComboState {
  return { targetCombo: 1, lastComboAtMs: Number.NEGATIVE_INFINITY };
}

/**
 * Advance server mobbing combo and return the `combo` value used for combo_m lookup.
 * Mirrors complete_attack: combo starts at 1, then combo += target.combo when mobbing.
 */
export function advanceMobbingCombo(state: MobbingComboState, hitTimeMs: number): number {
  if (hitTimeMs - state.lastComboAtMs > MOBBING_COMBO_STALE_MS) {
    state.targetCombo = 1;
  }
  const comboValue = 1 + state.targetCombo;
  state.lastComboAtMs = hitTimeMs;
  state.targetCombo += 1;
  return comboValue;
}

export function comboMultiplierForMobbingHit(
  state: MobbingComboState,
  hitTimeMs: number,
  attack: number,
): number {
  return comboDamageMultiplier(advanceMobbingCombo(state, hitTimeMs), attack);
}

/** Event sim uses dynamic ramp when pack > 3; formulation keeps the comboStacks slider. */
export function useDynamicMobbingCombo(
  options?: Pick<CombatSimOptions, "splashTargetCount" | "mobPackSize"> & { mode?: TotalDpsMode },
): boolean {
  return options?.mode === "event" && mobbingComboEligible(mobPackSizeFromOptions(options));
}

/** Static combo mult or dynamic mobbing ramp for auto-attacks and proc skills. */
export function resolveHitComboMult(
  ctx: Pick<TimelineTickContext, "dynamicMobbingCombo" | "comboMult" | "source">,
  tickState: Pick<TimelineTickState, "mobbingCombo">,
  hitTimeMs: number,
  advancesCombo: boolean,
): number {
  if (!advancesCombo) return 1;
  if (ctx.dynamicMobbingCombo) {
    return comboMultiplierForMobbingHit(tickState.mobbingCombo, hitTimeMs, ctx.source.attack);
  }
  return ctx.comboMult;
}

export function recordMobbingComboProc(
  tickState: Pick<TimelineTickState, "mobbingComboMultSum" | "mobbingComboProcCount">,
  dynamicMobbingCombo: boolean,
  comboMult: number,
): void {
  if (!dynamicMobbingCombo || comboMult === 1) return;
  tickState.mobbingComboMultSum += comboMult;
  tickState.mobbingComboProcCount += 1;
}
