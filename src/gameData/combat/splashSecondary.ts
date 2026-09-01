import type { SplashHitStats } from "./abilityProc";
import { totalSplashPerHit } from "./abilityProc";
import { avoidanceHitFactor } from "./hitModifiers";
import { rollAvoidanceLanded } from "./outgoingHitBlockRoll";
import type { CombatEntity } from "./types";

export type SplashSecondaryRollCtx = {
  rng: () => number;
  avoidChance: number;
};

/**
 * Server complete_attack splash secondaries reuse o_attack (first=false).
 * Each secondary rolls avoidance only — no evasion, miss, or reflection.
 */

/** Expected per-secondary hit rate for formulation (1 − avoidance%). */
export function splashSecondaryAvoidFactor(target: Pick<CombatEntity, "avoidance">): number {
  return avoidanceHitFactor(target);
}

/** Formulation splash DPS: freq × nearby × per-primary splash × avoidance factor. */
export function expectedSplashDps(args: {
  freq: number;
  splashTargetCount: number;
  perPrimarySplashTotal: number;
  avoidFactor: number;
}): number {
  const { freq, splashTargetCount, perPrimarySplashTotal, avoidFactor } = args;
  if (splashTargetCount <= 0 || perPrimarySplashTotal <= 0 || freq <= 0) return 0;
  return freq * splashTargetCount * perPrimarySplashTotal * avoidFactor;
}

/** Event sim: roll avoidance independently per nearby secondary target. */
export function rollSplashSecondariesDamage(args: {
  primaryHit: number;
  splashFactorPerPrimaryHit: number;
  splashTargetCount: number;
  ctx: SplashSecondaryRollCtx;
}): number {
  const { primaryHit, splashFactorPerPrimaryHit, splashTargetCount, ctx } = args;
  if (primaryHit <= 0 || splashTargetCount <= 0 || splashFactorPerPrimaryHit <= 0) return 0;

  const splashPerTarget = primaryHit * splashFactorPerPrimaryHit;
  let total = 0;
  for (let i = 0; i < splashTargetCount; i++) {
    if (rollAvoidanceLanded(ctx)) {
      total += splashPerTarget;
    }
  }
  return total;
}

/** Split measured splash DPS across blast/explosion intensity rows. */
export function allocateSplashLines(
  measuredSplashDps: number,
  stats: SplashHitStats[],
  detailSuffix = "",
): { key: string; label: string; dps: number; detail: string }[] {
  const splashPerHitTotal = totalSplashPerHit(stats);
  if (measuredSplashDps <= 0 || splashPerHitTotal <= 0) return [];

  return stats.map((row) => ({
    key: row.key,
    label: row.label,
    dps: (row.damagePerTarget / splashPerHitTotal) * measuredSplashDps,
    detail: `${row.damagePerTarget.toFixed(1)} dmg/hit/target · measured splash${detailSuffix}`,
  }));
}
