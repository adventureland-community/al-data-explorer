import {
  avoidanceHitFactor,
  evasionHitFactor,
  incDmgAmpMult,
  missHitFactor,
  targetFortitudeMult,
} from "./hitModifiers";
import { mitigationMultiplier } from "./damageMultiplier";
import { targetIsInvincible } from "./targetInvincible";
import type { CombatEntity, CombatSimOptions } from "./types";

export type HitDamageTarget = Pick<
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

/** Expected damage for one auto-attack (formulation; optional expected crit uplift). */
export function estimateHitDamage(
  source: CombatEntity,
  target: HitDamageTarget,
  options?: CombatSimOptions & {
    attackerIsPlayer?: boolean;
    /** Skill bonus pierce subtracted once (piercingshot +500), not doubled. */
    extraPiercing?: number;
  },
): { damage: number; mitigationMult: number; evasionFactor: number; forMult: number } {
  if (source.damage_type === "pure") {
    const damage = pureFirstAttackDamage(source.attack, target, source, options);
    return { damage, mitigationMult: 1, evasionFactor: 1, forMult: 1 };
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

  let damage =
    mitigationMult * source.attack * evasionFactor * forMult * missFactor * avoidFactor * ampMult;

  const useCrit = options?.expectedCrit !== false;
  let critChance = 0;
  if (useCrit && source.crit) {
    const critMult = 2 + (source.critdamage ?? 0) / 100;
    critChance = source.crit / 100;
    damage *= 1 + critChance * (critMult - 1);
  }

  if (target["1hp"]) {
    // Server: attack = (def.crit && 2) || 1 — expected value with crit chance.
    damage = useCrit && source.crit ? 1 + critChance : 1;
  }

  if (targetIsInvincible(target)) {
    damage = 0;
  }

  return { damage, mitigationMult, evasionFactor, forMult };
}
