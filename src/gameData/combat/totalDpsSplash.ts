import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashIntensities, collectUnsimulatedOnHitEffects } from "./estimateAbilityDps";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import {
  expectedSplashDpsPerTargets,
  resolveSplashSecondaryTargets,
  splashFactorsPerTarget,
  splashSecondaryAvoidFactor,
  splashSecondaryHitDamage,
} from "./splashSecondary";
import type { CombatEntity, DpsBreakdown, SplashSecondaryTarget } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

function mixedSplashDetail(targetCount: number, mixedDefense: boolean): string {
  return mixedDefense ? `${targetCount} nearby · mixed defenses` : `${targetCount} nearby`;
}

function splashLineDpsPerTarget(args: {
  freq: number;
  primaryHitDamage: number;
  rowDamagePerTarget: number;
  perHit: number;
  factorsPerTarget: number[];
  secondaryTargets: SplashSecondaryTarget[];
}): number {
  const { freq, primaryHitDamage, rowDamagePerTarget, perHit, factorsPerTarget, secondaryTargets } =
    args;
  return secondaryTargets.reduce((sum, secondaryTarget, index) => {
    const share = rowDamagePerTarget / Math.max(perHit, 1);
    const targetSplash = splashSecondaryHitDamage(
      primaryHitDamage,
      factorsPerTarget[index] ?? 0,
      Boolean(secondaryTarget["1hp"]),
    );
    return sum + freq * targetSplash * share * splashSecondaryAvoidFactor(secondaryTarget);
  }, 0);
}

export function buildSplashBreakdown(
  source: CombatEntity,
  target: SplashSecondaryTarget,
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  options: TotalDpsOptions | undefined,
  freq: number,
  primaryHitDamage: number,
): {
  splashDps: number;
  splashLines: DpsBreakdown["splashLines"];
  unsimulatedEffects: DpsBreakdown["unsimulatedEffects"];
} {
  const splashTargetCount = options?.splashTargetCount ?? 0;
  const intensities = collectSplashIntensities(gear, G, options?.classKey, source.damage_type);
  const splashStats = collectSplashHitStats(source, target, intensities, primaryHitDamage);
  const perHit = totalSplashPerHit(splashStats);
  const secondaryTargets = resolveSplashSecondaryTargets(
    target,
    splashTargetCount,
    options?.splashSecondaryTargets,
  );
  const mixedDefense = secondaryTargets.some(
    (row) =>
      row.armor !== (target.armor ?? 0) ||
      row.resistance !== (target.resistance ?? 0) ||
      row.avoidance !== (target.avoidance ?? 0),
  );
  const factorsPerTarget = splashFactorsPerTarget(source, secondaryTargets, intensities);

  if (splashTargetCount <= 0 || perHit <= 0 || freq <= 0) {
    return {
      splashDps: 0,
      splashLines: undefined,
      unsimulatedEffects: collectUnsimulatedOnHitEffects(
        gear,
        G,
        options?.classKey,
        source.damage_type,
        0,
        options?.assumeChargeBuffs,
        options?.useSkillRotation,
      ),
    };
  }

  const splashDps = expectedSplashDpsPerTargets({
    freq,
    primaryHit: primaryHitDamage,
    factorsPerTarget,
    targets: secondaryTargets,
  });

  const splashLines = splashStats.map((row) => {
    const rowDps = splashLineDpsPerTarget({
      freq,
      primaryHitDamage,
      rowDamagePerTarget: row.damagePerTarget,
      perHit,
      factorsPerTarget,
      secondaryTargets,
    });
    return {
      key: row.key,
      label: row.label,
      dps: rowDps,
      detail: `${mixedSplashDetail(splashTargetCount, mixedDefense)} · radius ${row.radius.toFixed(
        1,
      )} · ${row.damagePerTarget.toFixed(1)} dmg/hit/target`,
    };
  });

  return { splashDps, splashLines, unsimulatedEffects: undefined };
}
