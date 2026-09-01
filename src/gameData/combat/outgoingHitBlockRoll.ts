import type { TimelineTickContext } from "./combatTimelineTickState";

/** Server complete_attack early returns: reflection (magical), evasion (physical), miss/avoid. */
export function outgoingHitBlocked(
  ctx: Pick<
    TimelineTickContext,
    "rng" | "evasionChance" | "reflectionChance" | "missChance" | "avoidChance"
  >,
  damageType: string | undefined,
): boolean {
  if (
    damageType === "magical" &&
    ctx.reflectionChance > 0 &&
    ctx.rng() * 100 < ctx.reflectionChance
  ) {
    return true;
  }
  if (damageType === "physical" && ctx.evasionChance > 0 && ctx.rng() * 100 < ctx.evasionChance) {
    return true;
  }
  if (
    (ctx.missChance > 0 && ctx.rng() * 100 < ctx.missChance) ||
    (ctx.avoidChance > 0 && ctx.rng() * 100 < ctx.avoidChance)
  ) {
    return true;
  }
  return false;
}

/** Independent complete_attack hit gates per target (cleave/cburst/3shot each commence_attack). */
export function landedMultiTargetSkillHits(
  ctx: Pick<
    TimelineTickContext,
    "rng" | "evasionChance" | "reflectionChance" | "missChance" | "avoidChance"
  >,
  damageType: string | undefined,
  targetCount: number,
): number {
  if (targetCount <= 0) return 0;
  let landed = 0;
  for (let i = 0; i < targetCount; i++) {
    if (!outgoingHitBlocked(ctx, damageType)) {
      landed += 1;
    }
  }
  return landed;
}
