import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, type ConditionResistStats } from "./gConditions";
import {
  applyPoisonousMonsterHit,
  createPoisonousAttackState,
  monsterAppliesPoisonOnAttack,
} from "./monsterOnHitPlayerDebuffs";

export type PoisonousPlayerIncomingEventSim = {
  onMonsterAttack: (t: number) => void;
  accumulatePoisonedMs: (fromMs: number, toMs: number) => void;
  poisonedUptimeFraction: (durationMs: number) => number;
  /** Active player debuff aura windows at t (for Incoming Timeline). */
  playerDebuffAurasAt: (t: number) => { key: string; label: string; endMs: number }[];
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/** Event-sim player poisoned from G.monsters.*.poisonous auto-attacks (incoming sustain). */
export function createPoisonousPlayerIncomingEventSim(
  G: CustomGData,
  monsterKey: string | undefined,
  playerResist?: ConditionResistStats,
  rng: () => number = Math.random,
): PoisonousPlayerIncomingEventSim | null {
  const state = createPoisonousAttackState(G, monsterKey);
  if (!state) return null;

  let poisonedAccumMs = 0;
  let lastSampleT = 0;
  let hitCount = 0;
  const poisonedLabel = G.conditions?.poisoned?.name ?? "Poisoned";

  const samplePoisonedWindow = (toMs: number) => {
    if (toMs <= lastSampleT) return;
    if (state.poisonedUntil > lastSampleT) {
      poisonedAccumMs += Math.min(state.poisonedUntil, toMs) - lastSampleT;
    }
    lastSampleT = toMs;
  };

  return {
    onMonsterAttack(t) {
      applyPoisonousMonsterHit(G, state, t, undefined, playerResist, rng);
      hitCount += 1;
    },
    accumulatePoisonedMs(fromMs, toMs) {
      if (toMs <= fromMs) return;
      if (state.poisonedUntil > fromMs) {
        poisonedAccumMs += Math.min(state.poisonedUntil, toMs) - fromMs;
      }
    },
    poisonedUptimeFraction(durationMs) {
      samplePoisonedWindow(durationMs);
      return durationMs > 0 ? poisonedAccumMs / durationMs : 0;
    },
    playerDebuffAurasAt(t) {
      if (t >= state.poisonedUntil) return [];
      return [{ key: "poisoned", label: poisonedLabel, endMs: state.poisonedUntil }];
    },
    debuffLines(simG) {
      if (!hitCount) return [];
      return [
        conditionDebuffLine(
          simG,
          "poisoned",
          `poisonous monster attacks · ${hitCount} hits (event sim)`,
        ),
      ];
    },
  };
}

export function poisonousPlayerIncomingEnabled(G: CustomGData, monsterKey?: string): boolean {
  return monsterAppliesPoisonOnAttack(G, monsterKey);
}
