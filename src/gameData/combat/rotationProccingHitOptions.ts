import type { ItemInfo, SlotType } from "typed-adventureland";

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
