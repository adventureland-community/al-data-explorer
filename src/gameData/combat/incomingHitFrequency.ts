import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { rotationProccingHitFrequency } from "./rotationProccingHits";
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
    throwItem?: string;
    targetImmune?: boolean;
    splashTargetCount?: number;
  },
): number {
  if (!options?.useSkillRotation || !options.classKey || autoFrequency <= 0) {
    return autoFrequency;
  }

  return rotationProccingHitFrequency(G, player, monster, autoFrequency, {
    classKey: options.classKey,
    playerLevel: options.playerLevel,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    gear: options.gear,
    throwItem: options.throwItem,
    targetImmune: options.targetImmune,
    splashTargetCount: options.splashTargetCount,
  });
}
