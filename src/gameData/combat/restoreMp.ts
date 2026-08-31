/**
 * Server consume_mp (server_functions.js): restore_mp gear ability.
 * On proc: gain rawMp×2 instead of spending; humanoid skill targets use ×5 proc rate.
 * Autos/heals pass no target → humanoid multiplier does not apply.
 */

export function restoreMpProcChance(attr0: number, humanoidSkillTarget?: boolean): number {
  if (attr0 <= 0) return 0;
  const mult = humanoidSkillTarget ? 5 : 1;
  return Math.min(1, (attr0 * mult) / 100);
}

/** Expected MP change from one consume_mp (negative = net spend). */
export function expectedMpDeltaFromConsume(args: {
  rawMp: number;
  attr0: number;
  mpReduction?: number;
  /** True only when consume_mp receives a monster/player target (skills). */
  humanoidSkillTarget?: boolean;
}): number {
  const rawMp = args.rawMp;
  if (rawMp <= 0 || args.attr0 <= 0) {
    if (rawMp <= 0) return 0;
    const spent = (rawMp * (100 - (args.mpReduction ?? 0))) / 100;
    return -spent;
  }
  const p = restoreMpProcChance(args.attr0, args.humanoidSkillTarget);
  const spent = (rawMp * (100 - (args.mpReduction ?? 0))) / 100;
  return p * (2 * rawMp) + (1 - p) * -spent;
}

/** MP uplift vs always-spending (what restore_mp adds). */
export function restoreMpUpliftPerConsume(args: {
  rawMp: number;
  attr0: number;
  mpReduction?: number;
  humanoidSkillTarget?: boolean;
}): number {
  const rawMp = args.rawMp;
  if (rawMp <= 0 || args.attr0 <= 0) return 0;
  const p = restoreMpProcChance(args.attr0, args.humanoidSkillTarget);
  const spent = (rawMp * (100 - (args.mpReduction ?? 0))) / 100;
  return p * (2 * rawMp + spent);
}

/** Sustained MP/s uplift from auto-attack consume_mp procs. */
export function restoreMpAutoUpliftPerSecond(args: {
  attr0: number;
  attackMpCost: number;
  frequency: number;
  mpReduction?: number;
}): { perSecond: number; detail: string } | null {
  if (args.attr0 <= 0 || args.attackMpCost <= 0 || args.frequency <= 0) return null;
  const uplift = restoreMpUpliftPerConsume({
    rawMp: args.attackMpCost,
    attr0: args.attr0,
    mpReduction: args.mpReduction,
  });
  if (uplift <= 0) return null;
  const chancePct = restoreMpProcChance(args.attr0) * 100;
  return {
    perSecond: uplift * args.frequency,
    detail: `${chancePct.toFixed(1)}% on attack MP · +${uplift.toFixed(1)} MP/hit expected`,
  };
}
