import type { CustomGData } from "../../GDataContext";
import {
  collectModeledTargetConditionKeys,
  type ModeledTargetDebuffOptions,
} from "./targetDebuffs";
import type { CombatSimOptions } from "./types";
import { gConditionEntry } from "./gIndexTypes";

/** Mirrors complete_attack purify strip: non-persistent G.conditions buff/debuff on target.s. */
export function isPurifyStrippableCondition(G: CustomGData, conditionKey: string): boolean {
  const cond = gConditionEntry(G, conditionKey);
  if (!cond) return false;
  if (cond.persistent) return false;
  return Boolean(cond.buff || cond.debuff);
}

export type PurifyStripResolveOptions = ModeledTargetDebuffOptions &
  Pick<CombatSimOptions, "targetStripConditionCount">;

/** Strippable conditions modeled as present on the target at purify cast. */
export function collectModeledPurifyStripKeys(
  G: CustomGData,
  options?: PurifyStripResolveOptions,
): string[] {
  return collectModeledTargetConditionKeys(G, options).filter((key) =>
    isPurifyStrippableCondition(G, key),
  );
}

/** Manual strip slider + modeled strippable debuffs on target (server purify loop). */
export function resolvePurifyStripCount(
  G: CustomGData,
  options?: PurifyStripResolveOptions,
): number {
  const manual = options?.targetStripConditionCount ?? 0;
  return manual + collectModeledPurifyStripKeys(G, options).length;
}
