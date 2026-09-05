import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, type ConditionResistStats } from "./gConditions";
import {
  applyPoisonousMonsterHit,
  createPoisonousAttackState,
  poisonousAttackOutgoingMultipliersAt,
} from "./monsterOnHitPlayerDebuffs";

export type PoisonousAttackEventSim = {
  /** Server: each monster auto-attack vs player refreshes poisoned. */
  tick: (t: number) => void;
  frequencyMultiplier: (t: number) => number;
  attackMultiplier: (t: number) => number;
  isPoisonedAt: (t: number) => boolean;
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

function buildPoisonousDebuffLines(
  G: CustomGData,
  hitCounts: Record<string, number>,
): { key: string; label: string; detail: string }[] {
  const count = hitCounts.poisoned;
  if (!count) return [];
  return [
    conditionDebuffLine(G, "poisoned", `poisonous monster attacks · ${count} hits (event sim)`),
  ];
}

/** Event-sim facade for G.monsters.*.poisonous (mirrors putridEventSim wiring). */
export function createPoisonousAttackEventSim(
  G: CustomGData,
  monsterKey: string | undefined,
  monsterAttackFrequency: number,
  playerResist?: ConditionResistStats,
  rng: () => number = Math.random,
): PoisonousAttackEventSim | null {
  const state = createPoisonousAttackState(G, monsterKey);
  if (!state || monsterAttackFrequency <= 0) return null;

  const hitCounts: Record<string, number> = {};
  const cooldownMs = 1000 / monsterAttackFrequency;
  let nextAttackAt = 0;

  return {
    tick(t) {
      while (t >= nextAttackAt) {
        applyPoisonousMonsterHit(G, state, t, hitCounts, playerResist, rng);
        nextAttackAt += cooldownMs;
      }
    },
    frequencyMultiplier(t) {
      return poisonousAttackOutgoingMultipliersAt(G, state, t).frequencyMultiplier;
    },
    attackMultiplier(t) {
      return poisonousAttackOutgoingMultipliersAt(G, state, t).attackMultiplier;
    },
    isPoisonedAt(t) {
      return t < state.poisonedUntil;
    },
    debuffLines(simG) {
      return buildPoisonousDebuffLines(simG, hitCounts);
    },
  };
}
