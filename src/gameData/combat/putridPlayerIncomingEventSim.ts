import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, conditionIncDmgAmp, type ConditionResistStats } from "./gConditions";
import { incDmgAmpMult } from "./hitModifiers";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import {
  applyPutridOnProcHit,
  createPutridOnHitState,
  type PutridOnHitState,
} from "./monsterOnHitPlayerDebuffs";

export type PutridPlayerIncomingEventSim = {
  onPlayerProcHit: (t: number) => void;
  incDmgAmpMultiplierAt: (t: number) => number;
  accumulatePoisonedMs: (fromMs: number, toMs: number) => void;
  poisonedUptimeFraction: (durationMs: number) => number;
  /** Active player debuff aura windows at t (for Incoming Timeline). */
  playerDebuffAurasAt: (t: number) => { key: string; label: string; endMs: number }[];
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

function buildPutridIncomingDebuffLines(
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

/** Event-sim player cursed/poisoned from target.a.putrid on proc hits (incoming damage + sustain). */
export function createPutridPlayerIncomingEventSim(
  G: CustomGData,
  targetMonsterKey: string | undefined,
  monsterAbilities?: Record<string, MonsterAbilityDef>,
  playerResist?: ConditionResistStats,
  rng: () => number = Math.random,
): PutridPlayerIncomingEventSim | null {
  const state = createPutridOnHitState(targetMonsterKey, monsterAbilities);
  if (!state) return null;

  let poisonedAccumMs = 0;
  let lastSampleT = 0;
  const procCounts: Record<string, number> = {};
  const cursedAmp = conditionIncDmgAmp(G, "cursed");
  const poisonedLabel = G.conditions?.poisoned?.name ?? "Poisoned";
  const cursedLabel = G.conditions?.cursed?.name ?? "Cursed";

  const samplePoisonedWindow = (toMs: number) => {
    if (toMs <= lastSampleT) return;
    if (state.poisonedUntil > lastSampleT) {
      poisonedAccumMs += Math.min(state.poisonedUntil, toMs) - lastSampleT;
    }
    lastSampleT = toMs;
  };

  return {
    onPlayerProcHit(t) {
      applyPutridOnProcHit(G, state, t, procCounts, playerResist, rng);
    },
    incDmgAmpMultiplierAt(t) {
      return t < state.cursedUntil && cursedAmp > 0 ? incDmgAmpMult({ incdmgamp: cursedAmp }) : 1;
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
      const auras: { key: string; label: string; endMs: number }[] = [];
      if (t < state.poisonedUntil) {
        auras.push({ key: "poisoned", label: poisonedLabel, endMs: state.poisonedUntil });
      }
      if (t < state.cursedUntil) {
        auras.push({ key: "cursed", label: cursedLabel, endMs: state.cursedUntil });
      }
      return auras;
    },
    debuffLines(simG) {
      return buildPutridIncomingDebuffLines(simG, state, procCounts);
    },
  };
}
