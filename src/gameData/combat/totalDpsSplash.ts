import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashIntensities, collectUnsimulatedOnHitEffects } from "./estimateAbilityDps";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import { expectedSplashDps, splashSecondaryAvoidFactor } from "./splashSecondary";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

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

  const splashAvoidFactor = splashSecondaryAvoidFactor(target);
  const splashDps = expectedSplashDps({
    freq,
    splashTargetCount,
    perPrimarySplashTotal: perHit,
    avoidFactor: splashAvoidFactor,
  });
  const splashLines = splashStats.map((row) => ({
    key: row.key,
    label: row.label,
    dps: expectedSplashDps({
      freq,
      splashTargetCount,
      perPrimarySplashTotal: row.damagePerTarget,
      avoidFactor: splashAvoidFactor,
    }),
    detail: `${splashTargetCount} nearby · radius ${row.radius.toFixed(
      1,
    )} · ${row.damagePerTarget.toFixed(1)} dmg/hit/target`,
  }));

  return { splashDps, splashLines, unsimulatedEffects: undefined };
}
