import {
  expectedCompleteAttackMitigatedDamage,
  expectedCritAttackMultiplier,
} from "./completeAttackDamage";
import {
  avoidanceHitFactor,
  evasionHitFactor,
  incDmgAmpMult,
  incomingReflectionFactor,
  missHitFactor,
  targetFortitudeMult,
} from "./hitModifiers";
import { mitigationMultiplier } from "./damageMultiplier";
import { targetIsInvincible } from "./targetInvincible";
import type { CombatEntity, CombatSimOptions } from "./types";

/** Target stats for one hit (all combat fields optional — tests pass partial mocks). */
export type HitDamageTarget = Partial<
  Pick<
    CombatEntity,
    | "armor"
    | "resistance"
    | "evasion"
    | "for"
    | "firesistance"
    | "avoidance"
    | "incdmgamp"
    | "damage_type"
    | "dreturn"
    | "reflection"
    | "hp"
    | "mp"
  >
> & {
  /** Server monster/player flag: damage collapses to 1 (2 on crit). */
  "1hp"?: boolean;
  immune?: boolean;
  invincible?: boolean;
};

/** Server complete_attack: pure uses ceil(first_attack), ignoring mitigation/variance/incdmgamp. */
export function pureFirstAttackDamage(
  firstAttack: number,
  target: HitDamageTarget,
  source: Pick<CombatEntity, "crit" | "critdamage">,
  options?: Pick<CombatSimOptions, "expectedCrit">,
): number {
  let damage = Math.ceil(firstAttack);
  const useCrit = options?.expectedCrit !== false;
  let critChance = 0;
  if (useCrit && source.crit) {
    critChance = source.crit / 100;
  }
  if (target["1hp"]) {
    damage = useCrit && source.crit ? 1 + critChance : 1;
  }
  return damage;
}

export type HitDamageEstimate = {
  damage: number;
  /** Hit damage before monster/player reflection (for reflect self-damage risk). */
  damageBeforeReflection: number;
  mitigationMult: number;
  evasionFactor: number;
  forMult: number;
  /** Fraction of magical hits that land (1 − reflection%). */
  reflectionFactor: number;
};

/** Expected damage for one auto-attack (formulation; optional expected crit uplift). */
export function estimateHitDamage(
  source: CombatEntity,
  target: HitDamageTarget,
  options?: CombatSimOptions & {
    attackerIsPlayer?: boolean;
    /** Skill bonus pierce subtracted once (piercingshot +500), not doubled. */
    extraPiercing?: number;
    /** Event timeline setup — keep nominal hit for display; invincible zeroes dealt damage in loop. */
    ignoreInvincible?: boolean;
  },
): HitDamageEstimate {
  if (source.damage_type === "pure") {
    const damage = pureFirstAttackDamage(source.attack, target, source, options);
    return {
      damage,
      damageBeforeReflection: damage,
      mitigationMult: 1,
      evasionFactor: 1,
      forMult: 1,
      reflectionFactor: 1,
    };
  }

  const mitigationMult = mitigationMultiplier(source, target, {
    extraPiercing: options?.extraPiercing,
  });
  const evasionFactor =
    options?.expectedEvasion === false
      ? 1
      : evasionHitFactor(source, target, options?.attackerIsPlayer !== false);
  const forMult = targetFortitudeMult(target, options?.attackerIsPlayer !== false);
  const missFactor = options?.expectedEvasion === false ? 1 : missHitFactor(source);
  const avoidFactor = options?.expectedEvasion === false ? 1 : avoidanceHitFactor(target);
  const ampMult = incDmgAmpMult(target);
  // Server complete_attack: magical + target.reflection roll → 0 damage to target (early return).
  const reflectionFactor =
    options?.expectedEvasion === false ? 1 : incomingReflectionFactor(source, target);

  // Server: crit on raw attack before combo/variance/mitigation (complete_attack first hit).
  const useCrit = options?.expectedCrit !== false;
  const critChance = useCrit && source.crit ? source.crit / 100 : 0;
  const preComboAttack = useCrit
    ? source.attack * expectedCritAttackMultiplier(source)
    : source.attack;

  // Land factors (evasion/miss/avoid) stay outside complete_attack; for/mit/amp/variance inside.
  let damage = expectedCompleteAttackMitigatedDamage({
    preComboAttack,
    comboMult: 1,
    mitigationMult,
    forMult,
    ampMult,
  });
  damage *= evasionFactor * missFactor * avoidFactor;

  if (target["1hp"]) {
    // Server: attack = (def.crit && 2) || 1 — expected value with crit chance.
    damage = useCrit && source.crit ? 1 + critChance : 1;
  }

  if (!options?.ignoreInvincible && targetIsInvincible(target)) {
    damage = 0;
  }

  const damageBeforeReflection = damage;
  damage *= reflectionFactor;

  return {
    damage,
    damageBeforeReflection,
    mitigationMult,
    evasionFactor,
    forMult,
    reflectionFactor,
  };
}
