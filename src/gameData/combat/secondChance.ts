/**
 * Server complete_attack: on lethal hit, target.a.secondchance.attr0% chance
 * restores HP to max. Expected full HP bars until permanent death is geometric:
 * 1 + p + p² + … = 1/(1-p).
 */

/** Proc chance in [0, 1] from stacked gear attr0 percent. */
export function secondChanceProcRate(attr0Percent: number): number {
  if (!Number.isFinite(attr0Percent) || attr0Percent <= 0) return 0;
  return Math.min(1, attr0Percent / 100);
}

/** Effective HP multiplier vs sustained incoming DPS (∞ when attr0 ≥ 100). */
export function secondChanceEffectiveHpMultiplier(attr0Percent: number): number {
  const p = secondChanceProcRate(attr0Percent);
  if (p <= 0) return 1;
  if (p >= 1) return Number.POSITIVE_INFINITY;
  return 1 / (1 - p);
}

export function secondChanceBuffLine(attr0Percent: number): {
  key: string;
  label: string;
  detail: string;
} {
  const p = secondChanceProcRate(attr0Percent);
  const mult = secondChanceEffectiveHpMultiplier(attr0Percent);
  const multNote =
    mult === Number.POSITIVE_INFINITY ? "∞× effective HP" : `${mult.toFixed(2)}× effective HP`;
  return {
    key: "secondchance",
    label: "Second Chance",
    detail: `${(p * 100).toFixed(0)}% on lethal hit · ${multNote}`,
  };
}
