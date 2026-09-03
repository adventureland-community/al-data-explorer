import type { SplashHitStats } from "./abilityProc";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import { avoidanceHitFactor } from "./hitModifiers";
import { rollAvoidanceLanded } from "./outgoingHitBlockRoll";
import type { CombatEntity, SplashSecondaryTarget } from "./types";

export type { SplashSecondaryTarget };

export type SplashSecondaryRollCtx = {
  rng: () => number;
  avoidChance: number;
};

export type SplashSecondaryPerTargetRollCtx = {
  rng: () => number;
  avoidChances: number[];
  oneHpPerTarget: boolean[];
};

/**
 * Server complete_attack splash secondaries reuse o_attack (first=false).
 * Each secondary rolls avoidance only — no evasion, miss, or reflection.
 * Damage is ceil(o_attack * factor); 1hp secondaries deal 1.
 * @see adventureland_mongodb node/server.js complete_attack ~3802–3808
 */
export function splashSecondaryHitDamage(
  primaryHit: number,
  factor: number,
  oneHp?: boolean,
): number {
  if (primaryHit <= 0 || factor <= 0) return 0;
  if (oneHp) return 1;
  return Math.ceil(primaryHit * factor) || 0;
}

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

/** One row per nearby target; defaults to primary target stats when overrides are shorter. */
export function resolveSplashSecondaryTargets(
  primaryTarget: SplashSecondaryTarget,
  splashTargetCount: number,
  overrides?: SplashSecondaryTarget[],
): SplashSecondaryTarget[] {
  if (splashTargetCount <= 0) return [];
  return Array.from(
    { length: splashTargetCount },
    (_, index) => overrides?.[index] ?? primaryTarget,
  );
}

/** Server splash factor per target: Σ intensity × damage_multiplier(target defense) / 100 at primaryHit=1. */
export function splashFactorPerPrimaryHitForTarget(
  source: Pick<CombatEntity, "damage_type">,
  target: SplashSecondaryTarget,
  intensities: { key: string; label: string; intensity: number }[],
): number {
  return totalSplashPerHit(collectSplashHitStats(source, target, intensities, 1));
}

export function splashFactorsPerTarget(
  source: Pick<CombatEntity, "damage_type">,
  targets: SplashSecondaryTarget[],
  intensities: { key: string; label: string; intensity: number }[],
): number[] {
  return targets.map((target) => splashFactorPerPrimaryHitForTarget(source, target, intensities));
}

/** Formulation splash DPS when nearby targets have different defenses. */
export function expectedSplashDpsPerTargets(args: {
  freq: number;
  primaryHit: number;
  factorsPerTarget: number[];
  targets: SplashSecondaryTarget[];
}): number {
  const { freq, primaryHit, factorsPerTarget, targets } = args;
  if (freq <= 0 || primaryHit <= 0 || targets.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < targets.length; i++) {
    const factor = factorsPerTarget[i] ?? 0;
    if (factor <= 0) continue;
    total +=
      freq *
      splashSecondaryHitDamage(primaryHit, factor, Boolean(targets[i]?.["1hp"])) *
      splashSecondaryAvoidFactor(targets[i]);
  }
  return total;
}

/** Event sim with per-target splash factors and avoidance. Returns damage per secondary (0 if avoided). */
export function rollSplashSecondaryHitDamages(args: {
  primaryHit: number;
  factorsPerTarget: number[];
  ctx: SplashSecondaryPerTargetRollCtx;
}): number[] {
  const { primaryHit, factorsPerTarget, ctx } = args;
  if (primaryHit <= 0 || factorsPerTarget.length === 0) {
    return factorsPerTarget.map(() => 0);
  }

  return factorsPerTarget.map((factor, i) => {
    if (factor <= 0) return 0;
    if (
      !rollAvoidanceLanded({
        rng: ctx.rng,
        avoidChance: ctx.avoidChances[i] ?? 0,
      })
    ) {
      return 0;
    }
    return splashSecondaryHitDamage(primaryHit, factor, ctx.oneHpPerTarget[i]);
  });
}

/** Event sim with per-target splash factors and avoidance. */
export function rollSplashSecondariesDamagePerTarget(args: {
  primaryHit: number;
  factorsPerTarget: number[];
  ctx: SplashSecondaryPerTargetRollCtx;
}): number {
  const damages = rollSplashSecondaryHitDamages(args);
  let total = 0;
  for (let i = 0; i < damages.length; i++) {
    total += damages[i] ?? 0;
  }
  return total;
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
  return rollSplashSecondariesDamagePerTarget({
    primaryHit,
    factorsPerTarget: Array(splashTargetCount).fill(splashFactorPerPrimaryHit),
    ctx: {
      rng: ctx.rng,
      avoidChances: Array(splashTargetCount).fill(ctx.avoidChance),
      oneHpPerTarget: Array(splashTargetCount).fill(false),
    },
  });
}

/**
 * Each complete_attack first-hit with procs splash-hits nearby secondaries from o_attack.
 * Multi-target skills (cleave) roll splash once per landed primary.
 * Returns total splash damage and per-secondary damages (flattened across landedHits waves).
 */
export function rollSplashFromProcHits(args: {
  primaryHitPerTarget: number;
  landedHits: number;
  factorsPerTarget: number[];
  ctx: SplashSecondaryPerTargetRollCtx;
}): { total: number; secondaryDamages: number[] } {
  const { primaryHitPerTarget, landedHits, factorsPerTarget, ctx } = args;
  if (primaryHitPerTarget <= 0 || landedHits <= 0 || factorsPerTarget.length === 0) {
    return { total: 0, secondaryDamages: [] };
  }
  let total = 0;
  const secondaryDamages: number[] = [];
  for (let hit = 0; hit < landedHits; hit++) {
    const wave = rollSplashSecondaryHitDamages({
      primaryHit: primaryHitPerTarget,
      factorsPerTarget,
      ctx,
    });
    for (let i = 0; i < wave.length; i++) {
      const dmg = wave[i] ?? 0;
      total += dmg;
      secondaryDamages.push(dmg);
    }
  }
  return { total, secondaryDamages };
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
