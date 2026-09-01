import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { proccingPlayerHitFrequency } from "./hitModifiers";
import { collectTimedClassSkills } from "./timedSkillRotation";
import type { CombatEntity } from "./types";

/** Player hit rate that can proc gear/putrid (autos + G.skills[key].procs only). */
export function incomingProccingHitFrequency(
  G: CustomGData,
  player: CombatEntity,
  monster: HitDamageTarget,
  autoFrequency: number,
  options?: {
    useSkillRotation?: boolean;
    classKey?: string;
    playerLevel?: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
    gear?: { [slot in SlotType]?: ItemInfo };
  },
): number {
  if (!options?.useSkillRotation || !options.classKey || autoFrequency <= 0) {
    return autoFrequency;
  }

  const timed = collectTimedClassSkills(player, monster, G, {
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

  const skillLines = timed
    .filter((skill) => !("conditionOnly" in skill && skill.conditionOnly))
    .map((skill) => ({ key: `skill:${skill.key}`, dps: 1 }));

  return proccingPlayerHitFrequency(G, autoFrequency, skillLines);
}
