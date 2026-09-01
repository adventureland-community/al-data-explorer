import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine } from "./gConditions";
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
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/** Event-sim facade for target.a.putrid (mirrors killBuffEventSim wiring). */
export function createPutridEventSim(
  G: CustomGData,
  targetMonsterKey: string | undefined,
  monsterAbilities?: Record<string, MonsterAbilityDef>,
): PutridEventSim | null {
  const state = createPutridOnHitState(targetMonsterKey, monsterAbilities);
  if (!state) return null;

  const procCounts: Record<string, number> = {};

  return {
    onProcHit(t, procs) {
      if (!procs) return;
      applyPutridOnProcHit(G, state, t, procCounts);
    },
    frequencyMultiplier(t) {
      return putridOutgoingMultipliersAt(G, state, t).frequencyMultiplier;
    },
    attackMultiplier(t) {
      return putridOutgoingMultipliersAt(G, state, t).attackMultiplier;
    },
    debuffLines(simG) {
      return buildPutridDebuffLines(simG, state, procCounts);
    },
  };
}

function buildPutridDebuffLines(
  G: CustomGData,
  state: PutridOnHitState,
  procCounts: Record<string, number>,
): { key: string; label: string; detail: string }[] {
  const lines: { key: string; label: string; detail: string }[] = [];
  for (const key of state.conditionKeys) {
    const count = procCounts[key];
    if (!count) continue;
    lines.push(
      conditionDebuffLine(G, key, `on hit from target · ${count} proc hits (event sim)`),
    );
  }
  return lines;
}
