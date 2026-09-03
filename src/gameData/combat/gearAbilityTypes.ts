/** Stacked gear ability attrs (mirrors server player.a merge). */
export type GearAbility = {
  key: string;
  attr0: number;
  attr1?: number;
  unlimited?: boolean;
};

/** On-hit gear proc abilities modeled in DPS sim (burn, poison, freeze, …). */
export const GEAR_PROC_ABILITIES = new Set([
  "burn",
  "poison",
  "freeze",
  "bash",
  "sugarrush",
  "weave",
]);
