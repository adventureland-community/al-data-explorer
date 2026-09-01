import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine } from "./gConditions";
import {
  applyPoisonousMonsterHit,
  createPoisonousAttackState,
  monsterAppliesPoisonOnAttack,
} from "./monsterOnHitPlayerDebuffs";

export type PoisonousPlayerIncomingEventSim = {
  onMonsterAttack: (t: number) => void;
  accumulatePoisonedMs: (fromMs: number, toMs: number) => void;
  poisonedUptimeFraction: (durationMs: number) => number;
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/** Event-sim player poisoned from G.monsters.*.poisonous auto-attacks (incoming sustain). */
export function createPoisonousPlayerIncomingEventSim(
  G: CustomGData,
  monsterKey: string | undefined,
): PoisonousPlayerIncomingEventSim | null {
  const state = createPoisonousAttackState(G, monsterKey);
  if (!state) return null;

  let poisonedAccumMs = 0;
  let lastSampleT = 0;
  let hitCount = 0;

  const samplePoisonedWindow = (toMs: number) => {
    if (toMs <= lastSampleT) return;
    if (state.poisonedUntil > lastSampleT) {
      poisonedAccumMs += Math.min(state.poisonedUntil, toMs) - lastSampleT;
    }
    lastSampleT = toMs;
  };

  return {
    onMonsterAttack(t) {
      applyPoisonousMonsterHit(G, state, t);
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
