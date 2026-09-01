import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashIntensities, collectUnsimulatedOnHitEffects } from "./estimateAbilityDps";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import {
  expectedSplashDps,
  expectedSplashDpsPerTargets,
  resolveSplashSecondaryTargets,
  splashFactorsPerTarget,
  splashSecondaryAvoidFactor,
} from "./splashSecondary";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

function mixedSplashDetail(targetCount: number, mixedDefense: boolean): string {
  return mixedDefense ? `${targetCount} nearby · mixed defenses` : `${targetCount} nearby`;
}

export function buildSplashBreakdown(
  source: CombatEntity,
  target: Pick<CombatEntity, "armor" | "resistance" | "avoidance">,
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

  const splashDps = mixedDefense
    ? expectedSplashDpsPerTargets({
        freq,
        primaryHit: primaryHitDamage,
        factorsPerTarget,
        targets: secondaryTargets,
      })
    : expectedSplashDps({
        freq,
        splashTargetCount,
        perPrimarySplashTotal: perHit,
        avoidFactor: splashSecondaryAvoidFactor(target),
      });

  const splashLines = splashStats.map((row) => {
    const rowDps = mixedDefense
      ? secondaryTargets.reduce((sum, secondaryTarget, index) => {
          const rowFactor =
            (row.damagePerTarget / Math.max(perHit, 1)) * (factorsPerTarget[index] ?? 0);
          return (
            sum +
            freq *
              primaryHitDamage *
              rowFactor *
              splashSecondaryAvoidFactor(secondaryTarget)
          );
        }, 0)
      : expectedSplashDps({
          freq,
          splashTargetCount,
          perPrimarySplashTotal: row.damagePerTarget,
          avoidFactor: splashSecondaryAvoidFactor(target),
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
