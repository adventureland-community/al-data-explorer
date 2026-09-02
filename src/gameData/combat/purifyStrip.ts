import type { CustomGData } from "../../GDataContext";
import { collectMonsterSpawnConditionKeys } from "./monsterConditions";
import { collectHostileDebuffSchedules, collectUtilitySkillDebuffs } from "./timedSkillRotation";
import type { CombatSimOptions } from "./types";
import { gConditionEntry, type MonsterKey } from "./gIndexTypes";

/** Mirrors complete_attack purify strip: non-persistent G.conditions buff/debuff on target.s. */
export function isPurifyStrippableCondition(G: CustomGData, conditionKey: string): boolean {
  const cond = gConditionEntry(G, conditionKey);
  if (!cond) return false;
  if (cond.persistent) return false;
  return Boolean(cond.buff || cond.debuff);
}

export type PurifyStripResolveOptions = CombatSimOptions & {
  classKey?: string;
  targetMonsterKey?: MonsterKey;
};

/** Strippable conditions modeled as present on the target at purify cast. */
export function collectModeledPurifyStripKeys(
  G: CustomGData,
  options?: PurifyStripResolveOptions,
): string[] {
  const keys = new Set<string>();

  if (options?.targetMonsterKey) {
    const monsterDef = G.monsters?.[options.targetMonsterKey];
    if (monsterDef) {
      for (const key of collectMonsterSpawnConditionKeys(G, monsterDef)) {
        if (isPurifyStrippableCondition(G, key)) keys.add(key);
      }
    }
  }

  if (options?.assumeMarked && isPurifyStrippableCondition(G, "marked")) {
    keys.add("marked");
  }

  if (options?.useSkillRotation && options.classKey) {
    const rotOpts = {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      mainhandWtype: options.mainhandWtype,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
    };
    for (const sched of collectHostileDebuffSchedules(G, rotOpts)) {
      if (isPurifyStrippableCondition(G, sched.key)) keys.add(sched.key);
    }
    for (const line of collectUtilitySkillDebuffs(G, rotOpts)) {
      if (isPurifyStrippableCondition(G, line.key)) keys.add(line.key);
    }
  }

  return [...keys];
}

/** Manual strip slider + modeled strippable debuffs on target (server purify loop). */
export function resolvePurifyStripCount(
  G: CustomGData,
  options?: PurifyStripResolveOptions,
): number {
  const manual = options?.targetStripConditionCount ?? 0;
  return manual + collectModeledPurifyStripKeys(G, options).length;
}
