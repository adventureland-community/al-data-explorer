import type { TimelineTickContext } from "./combatTimelineTickState";
import {
  rollOutgoingReflectionSelfDamage,
  type ReflectionSelfDamageMonster,
  type ReflectionSelfDamagePlayer,
} from "./reflectionSelfDamage";

type HitGateCtx = Pick<
  TimelineTickContext,
  "rng" | "evasionChance" | "reflectionChance" | "missChance" | "avoidChance"
> & {
  /** When set, reflection self-damage runs the second complete_attack mitigation pass. */
  reflectionSelf?: {
    player: ReflectionSelfDamagePlayer;
    monster: ReflectionSelfDamageMonster;
  };
};

export type OutgoingHitOutcome = {
  landed: boolean;
  reflectionSelfDamage: number;
};

/** Server complete_attack reflection rewrite: ceil(attack × (0.9 + random × 0.2)). */
export function rollReflectionSelfDamage(commenceAttack: number, rng: () => number): number {
  if (commenceAttack <= 0) return 0;
  return Math.ceil(commenceAttack * (0.9 + rng() * 0.2));
}

/** Server avoidance roll shared by primary hits and splash secondaries. */
export function rollAvoidanceLanded(ctx: Pick<HitGateCtx, "rng" | "avoidChance">): boolean {
  return !(ctx.avoidChance > 0 && ctx.rng() * 100 < ctx.avoidChance);
}

/** Server complete_attack early returns: reflection (magical), evasion (physical), miss/avoid. */
export function rollOutgoingHitOutcome(
  ctx: HitGateCtx,
  damageType: string | undefined,
  commenceAttack = 0,
): OutgoingHitOutcome {
  if (
    damageType === "magical" &&
    ctx.reflectionChance > 0 &&
    ctx.rng() * 100 < ctx.reflectionChance
  ) {
    const reflectionSelfDamage = ctx.reflectionSelf
      ? rollOutgoingReflectionSelfDamage(
          commenceAttack,
          ctx.rng,
          ctx.reflectionSelf.player,
          ctx.reflectionSelf.monster,
        )
      : rollReflectionSelfDamage(commenceAttack, ctx.rng);
    return {
      landed: false,
      reflectionSelfDamage,
    };
  }
  if (damageType === "physical" && ctx.evasionChance > 0 && ctx.rng() * 100 < ctx.evasionChance) {
    return { landed: false, reflectionSelfDamage: 0 };
  }
  if (ctx.missChance > 0 && ctx.rng() * 100 < ctx.missChance) {
    return { landed: false, reflectionSelfDamage: 0 };
  }
  if (!rollAvoidanceLanded(ctx)) {
    return { landed: false, reflectionSelfDamage: 0 };
  }
  return { landed: true, reflectionSelfDamage: 0 };
}

/** @deprecated Use rollAvoidanceLanded — splash secondaries use the same avoidance gate. */
export function rollSplashSecondaryLanded(ctx: Pick<HitGateCtx, "rng" | "avoidChance">): boolean {
  return rollAvoidanceLanded(ctx);
}

/** @deprecated Prefer rollOutgoingHitOutcome when reflection self-damage matters. */
export function outgoingHitBlocked(ctx: HitGateCtx, damageType: string | undefined): boolean {
  return !rollOutgoingHitOutcome(ctx, damageType).landed;
}

export type MultiTargetSkillHitOutcome = {
  landedHits: number;
  reflectionSelfDamageTotal: number;
};

/** Independent complete_attack hit gates per target (cleave/cburst/3shot each commence_attack). */
export function resolveMultiTargetSkillHits(
  ctx: HitGateCtx,
  damageType: string | undefined,
  targetCount: number,
  commenceAttackPerTarget = 0,
): MultiTargetSkillHitOutcome {
  if (targetCount <= 0) return { landedHits: 0, reflectionSelfDamageTotal: 0 };
  let landedHits = 0;
  let reflectionSelfDamageTotal = 0;
  for (let i = 0; i < targetCount; i++) {
    const outcome = rollOutgoingHitOutcome(ctx, damageType, commenceAttackPerTarget);
    if (outcome.landed) {
      landedHits += 1;
    }
    reflectionSelfDamageTotal += outcome.reflectionSelfDamage;
  }
  return { landedHits, reflectionSelfDamageTotal };
}

/** Independent complete_attack hit gates per target (cleave/cburst/3shot each commence_attack). */
export function landedMultiTargetSkillHits(
  ctx: HitGateCtx,
  damageType: string | undefined,
  targetCount: number,
): number {
  return resolveMultiTargetSkillHits(ctx, damageType, targetCount).landedHits;
}
