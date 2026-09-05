import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, conditionIncDmgAmp, type ConditionResistStats } from "./gConditions";
import { incDmgAmpMult } from "./hitModifiers";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import {
  applyPutridOnProcHit,
  createPutridOnHitState,
  putridOutgoingMultipliersAt,
  type PutridOnHitState,
} from "./monsterOnHitPlayerDebuffs";

export type PutridEventSim = {
  /** Server: info.procs hits vs target.a.putrid refresh player poisoned/cursed. */
  onProcHit: (t: number, procs: boolean) => void;
  frequencyMultiplier: (t: number) => number;
  attackMultiplier: (t: number) => number;
  /** Player takes +incdmgamp while putrid cursed is up (Incoming parity). */
  incDmgAmpMultiplierAt: (t: number) => number;
  /** True while G.conditions.cursed window from putrid is open. */
  isCursedAt: (t: number) => boolean;
  /** True while G.conditions.poisoned window from putrid is open. */
  isPoisonedAt: (t: number) => boolean;
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

function buildPutridDebuffLines(
  G: CustomGData,
  state: PutridOnHitState,
  procCounts: Record<string, number>,
): { key: string; label: string; detail: string }[] {
  const lines: { key: string; label: string; detail: string }[] = [];
  for (const key of state.conditionKeys) {
    const count = procCounts[key];
    if (!count) continue;
    lines.push(conditionDebuffLine(G, key, `on hit from target · ${count} proc hits (event sim)`));
  }
  return lines;
}

/** Event-sim facade for target.a.putrid (mirrors killBuffEventSim wiring). */
export function createPutridEventSim(
  G: CustomGData,
  targetMonsterKey: string | undefined,
  monsterAbilities?: Record<string, MonsterAbilityDef>,
  playerResist?: ConditionResistStats,
  rng: () => number = Math.random,
): PutridEventSim | null {
  const state = createPutridOnHitState(targetMonsterKey, monsterAbilities);
  if (!state) return null;

  const procCounts: Record<string, number> = {};
  const cursedAmp = conditionIncDmgAmp(G, "cursed");

  return {
    onProcHit(t, procs) {
      if (!procs) return;
      applyPutridOnProcHit(G, state, t, procCounts, playerResist, rng);
    },
    frequencyMultiplier(t) {
      return putridOutgoingMultipliersAt(G, state, t).frequencyMultiplier;
    },
    attackMultiplier(t) {
      return putridOutgoingMultipliersAt(G, state, t).attackMultiplier;
    },
    isCursedAt(t) {
      return t < state.cursedUntil;
    },
    isPoisonedAt(t) {
      return t < state.poisonedUntil;
    },
    incDmgAmpMultiplierAt(t) {
      return t < state.cursedUntil && cursedAmp > 0 ? incDmgAmpMult({ incdmgamp: cursedAmp }) : 1;
    },
    debuffLines(simG) {
      return buildPutridDebuffLines(simG, state, procCounts);
    },
  };
}
