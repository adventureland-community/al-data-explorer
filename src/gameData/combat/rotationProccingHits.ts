import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMerchantThrowTimedSkill, collectSlotGatedTimedSkills } from "./gearSkillDps";
import { proccingPlayerHitFrequency } from "./hitModifiers";
import { collectTimedClassSkills } from "./timedSkillRotation";
import type { CombatEntity } from "./types";

export type RotationProccingHitOptions = {
  classKey: string;
  playerLevel?: number;
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  gear?: { [slot in SlotType]?: ItemInfo };
  throwItem?: string;
  targetImmune?: boolean;
};

type ProccingSkillLine = { key: string; dps: number };

function timedSkillsToProccingLines(
  skills: Array<{ key: string; conditionOnly?: boolean }>,
): ProccingSkillLine[] {
  return skills
    .filter((skill) => !("conditionOnly" in skill && skill.conditionOnly))
    .map((skill) => ({ key: `skill:${skill.key}`, dps: 1 }));
}

/** Skill lines for proccing hit-rate math (autos + G.skills[key].procs), mirroring event timeline skill fan-in. */
export function collectRotationProccingSkillLines(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: RotationProccingHitOptions,
): ProccingSkillLine[] {
  const classSkills = collectTimedClassSkills(source, target, G, {
    classKey: options.classKey,
    playerLevel: options.playerLevel ?? 80,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    splashTargetCount: 0,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    gear: options.gear,
  });

  const slotSkills = options.gear
    ? collectSlotGatedTimedSkills(
        G,
        options.gear,
        {
          playerMp: options.playerMp,
          playerAttackMpCost: options.playerAttackMpCost,
          mpReduction: options.mpReduction,
        },
        target,
      )
    : [];

  const throwSkills: Array<{ key: string; conditionOnly?: boolean }> = [];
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

  return timedSkillsToProccingLines([...classSkills, ...slotSkills, ...throwSkills]);
}

export function rotationProccingHitFrequency(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  autoFrequency: number,
  options: RotationProccingHitOptions,
): number {
  const lines = collectRotationProccingSkillLines(G, source, target, options);
  return proccingPlayerHitFrequency(G, autoFrequency, lines);
}
