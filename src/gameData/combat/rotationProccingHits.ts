import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { proccingPlayerHitFrequency } from "./hitModifiers";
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
  splashTargetCount?: number;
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
  const gear = options.gear ?? {};
  const merged = collectMergedTimedSkills(G, source, target, gear, {
    classKey: options.classKey,
    playerLevel: options.playerLevel,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    throwItem: options.throwItem,
    targetImmune: options.targetImmune,
  });
  return timedSkillsToProccingLines(merged);
}

export function rotationProccingHitFrequency(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  autoFrequency: number,
  options: RotationProccingHitOptions,
): number {
  const lines = collectRotationProccingSkillLines(G, source, target, options);
  return proccingPlayerHitFrequency(G, autoFrequency, lines, options.splashTargetCount ?? 0);
}
