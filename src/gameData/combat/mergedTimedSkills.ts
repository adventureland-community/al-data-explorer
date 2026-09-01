import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import {
  collectMerchantThrowTimedSkill,
  collectSlotGatedTimedSkills,
  type SlotTimedSkill,
} from "./gearSkillDps";
import { collectTimedClassSkills, type TimedClassSkill } from "./timedSkillRotation";
import type { CombatEntity, CombatSimOptions } from "./types";

export type MergedTimedSkill = TimedClassSkill | SlotTimedSkill;

export type MergedTimedSkillCollectOptions = {
  classKey: string;
  playerLevel?: number;
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  splashTargetCount?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  throwItem?: string;
  targetImmune?: boolean;
  /** Event timeline only — class skill MP pool / manasteal during casts. */
  mpState?: { current: number; max: number };
  manasteal?: number;
  autoHitDamage?: number;
  autoFrequency?: number;
  targetHp?: number;
  targetMp?: number;
  simDurationMs?: number;
  simOptions?: CombatSimOptions;
  restoreMpAttr0?: number;
  humanoidSkillTarget?: boolean;
};

export function sortMergedTimedSkills(skills: MergedTimedSkill[]): MergedTimedSkill[] {
  return [...skills].sort((a, b) => {
    const aUtil = "conditionOnly" in a && a.conditionOnly ? 0 : 1;
    const bUtil = "conditionOnly" in b && b.conditionOnly ? 0 : 1;
    if (aUtil !== bUtil) return aUtil - bUtil;
    return (a.killMpGain ? 0 : 1) - (b.killMpGain ? 0 : 1);
  });
}

/** Class + slot + merchant throw skills for rotation (event sim and proccing hit-rate fan-in). */
export function collectMergedTimedSkills(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  gear: { [slot in SlotType]?: ItemInfo },
  options: MergedTimedSkillCollectOptions,
): MergedTimedSkill[] {
  const classSkills = collectTimedClassSkills(source, target, G, {
    classKey: options.classKey,
    playerLevel: options.playerLevel ?? 80,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    splashTargetCount: options.splashTargetCount ?? 0,
    mpState: options.mpState,
    manasteal: options.manasteal,
    autoHitDamage: options.autoHitDamage,
    autoFrequency: options.autoFrequency,
    targetHp: options.targetHp,
    targetMp: options.targetMp,
    simDurationMs: options.simDurationMs,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    simOptions: options.simOptions,
    gear,
    restoreMpAttr0: options.restoreMpAttr0,
    humanoidSkillTarget: options.humanoidSkillTarget,
  });

  const slotSkills = collectSlotGatedTimedSkills(
    G,
    gear,
    {
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
    },
    target,
  );

  const throwSkills: MergedTimedSkill[] = [];
  if (options.classKey === "merchant") {
    const throwSkill = collectMerchantThrowTimedSkill(
      G,
      {
        classKey: options.classKey,
        playerLevel: options.playerLevel,
        playerMp: options.playerMp,
        playerAttackMpCost: options.playerAttackMpCost,
        mpReduction: options.mpReduction,
        inventory: options.inventory,
        assumeConsumables: options.assumeConsumables,
        throwItem: options.throwItem,
        targetImmune: options.targetImmune,
      },
      target,
    );
    if (throwSkill) throwSkills.push(throwSkill);
  }

  return sortMergedTimedSkills([...classSkills, ...slotSkills, ...throwSkills]);
}
