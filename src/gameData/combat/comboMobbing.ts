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

/** Server ramps combo when pack > 3 (complete_attack target.targets). */
export function useDynamicMobbingCombo(
  options?: Pick<CombatSimOptions, "splashTargetCount" | "mobPackSize"> & { mode?: TotalDpsMode },
): boolean {
  return mobbingComboEligible(mobPackSizeFromOptions(options));
}

/** Expected combo_m over evenly spaced hits (formulation analogue of the event ramp). */
export function expectedMobbingComboMultiplier(
  attack: number,
  hitFrequency: number,
  durationMs: number,
): { comboMult: number; procCount: number } {
  if (!(hitFrequency > 0) || durationMs <= 0) return { comboMult: 1, procCount: 0 };
  const state = createMobbingComboState();
  const intervalMs = 1000 / hitFrequency;
  let sum = 0;
  let procCount = 0;
  for (let t = 0; t < durationMs; t += intervalMs) {
    sum += comboMultiplierForMobbingHit(state, t, attack);
    procCount += 1;
  }
  return { comboMult: procCount > 0 ? sum / procCount : 1, procCount };
}

export type FormulationComboResolution = {
  comboMult: number;
  dynamic: boolean;
  procCount: number;
  packSize: number;
};

/** Static slider combo, or expected pack ramp when target.targets > 3. */
export function resolveFormulationCombo(
  attack: number,
  frequency: number,
  durationMs: number,
  options?: Pick<CombatSimOptions, "comboStacks" | "splashTargetCount" | "mobPackSize">,
): FormulationComboResolution {
  const packSize = mobPackSizeFromOptions(options);
  if (mobbingComboEligible(packSize)) {
    const expected = expectedMobbingComboMultiplier(attack, frequency, durationMs);
    return {
      comboMult: expected.comboMult,
      dynamic: true,
      procCount: expected.procCount,
      packSize,
    };
  }
  return {
    comboMult: comboDamageMultiplier(options?.comboStacks ?? 1, attack),
    dynamic: false,
    procCount: 0,
    packSize,
  };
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
