import type { CustomGData } from "../../GDataContext";
import {
  conditionDurationMs,
  conditionDurationResistScale,
  type ConditionResistStats,
  WOVEN_MAX_STACKS_MONSTER,
  WOVEN_MAX_STACKS_PLAYER,
  WOVEN_SPEED_PER_STACK_SERVER,
  wovenTotalSpeedDelta,
} from "./gConditions";

export type WovenStackState = {
  stacks: number;
  until: number;
};

export function createWovenStackState(): WovenStackState {
  return { stacks: 0, until: 0 };
}

/** Server add_condition woven: stack +1 per proc (cap 20 monster / 5 player), refresh duration. */
export function applyWovenProc(
  G: CustomGData,
  state: WovenStackState,
  t: number,
  targetResist: ConditionResistStats | undefined,
  targetIsMonster: boolean,
): void {
  const durationMs =
    conditionDurationMs(G, "woven") * conditionDurationResistScale(G, "woven", targetResist);
  if (durationMs <= 0) return;

  const maxStacks = targetIsMonster ? WOVEN_MAX_STACKS_MONSTER : WOVEN_MAX_STACKS_PLAYER;
  const stacked = t < state.until ? state.stacks + 1 : 1;
  state.stacks = Math.min(maxStacks, stacked);
  state.until = Math.max(state.until, t + durationMs);
}

export function wovenStacksAt(state: WovenStackState, t: number): number {
  return t < state.until ? state.stacks : 0;
}

export function wovenSpeedAt(state: WovenStackState, t: number, G: CustomGData): number {
  const stacks = wovenStacksAt(state, t);
  return stacks > 0 ? wovenTotalSpeedDelta(stacks, G) : 0;
}

export function wovenDebuffDetail(stacks: number, procCount: number, G: CustomGData): string {
  const speed = wovenTotalSpeedDelta(stacks, G);
  return `${procCount} procs · ~${stacks} stacks (${speed} speed, −${WOVEN_SPEED_PER_STACK_SERVER}/stack + G.woven.speed) (event sim)`;
}
