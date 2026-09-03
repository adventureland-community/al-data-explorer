import { mitigationMultiplier } from "./damageMultiplier";
import { incDmgAmpMult, targetFortitudeMult } from "./hitModifiers";
import type { CombatEntity } from "./types";

/** Server crit multiplier: 2 + critdamage/100. */
export function critDamageMultiplier(source: Pick<CombatEntity, "critdamage">): number {
  return 2 + (source.critdamage ?? 0) / 100;
}

/** Expected crit uplift on raw attack (formulation). */
export function expectedCritAttackMultiplier(
  source: Pick<CombatEntity, "crit" | "critdamage">,
): number {
  if (!source.crit || source.crit <= 0) return 1;
  const critMult = critDamageMultiplier(source);
  const chance = source.crit / 100;
  return 1 + chance * (critMult - 1);
}

/** Server complete_attack: 0.9 + random * 0.2. */
export function rollCompleteAttackVariance(rng: () => number): number {
  return 0.9 + rng() * 0.2;
}

export type CompleteAttackDamageInput = {
  /** Attack after crit / rogue stack, before combo×variance ceil. */
  preComboAttack: number;
  comboMult: number;
  variance: number;
  mitigationMult: number;
  forMult: number;
  ampMult?: number;
  oneHp?: boolean;
  critApplied?: boolean;
};

/**
 * Server complete_attack damage for a first hit:
 * ceil(combo×attack×variance) then ceil(×for×mitigation), then round incDmgAmp.
 * @see adventureland_mongodb node/server.js complete_attack ~3730–3737
 */
export function completeAttackMitigatedDamage(input: CompleteAttackDamageInput): number {
  const {
    preComboAttack,
    comboMult,
    variance,
    mitigationMult,
    forMult,
    ampMult = 1,
    oneHp,
    critApplied,
  } = input;

  if (oneHp) {
    return critApplied ? 2 : 1;
  }

  let attack = Math.ceil(comboMult * preComboAttack * variance);
  attack = Math.ceil(attack * forMult * mitigationMult) || 0;
  if (ampMult !== 1) {
    attack = Math.round(attack * ampMult);
  }
  return Math.ceil(attack) || 0;
}

/** Resolve auto-attack hit in event sim using server complete_attack ordering. */
export function resolveAutoHitDamage(options: {
  attackBeforeMitigationBase: number;
  comboMult: number;
  variance: number;
  mitigationMult: number;
  forMult: number;
  ampMult: number;
  source: Pick<CombatEntity, "crit" | "critdamage">;
  rng: () => number;
  oneHp: boolean;
  rogueStackBonus?: number;
}): { hit: number; critApplied: boolean } {
  let preComboAttack = options.attackBeforeMitigationBase;
  let critApplied = false;
  if (options.source.crit && options.source.crit > 0 && options.rng() < options.source.crit / 100) {
    preComboAttack *= critDamageMultiplier(options.source);
    critApplied = true;
  }
  if (options.rogueStackBonus && options.rogueStackBonus > 0) {
    preComboAttack += options.rogueStackBonus;
  }

  const hit = completeAttackMitigatedDamage({
    preComboAttack,
    comboMult: options.comboMult,
    variance: options.variance,
    mitigationMult: options.mitigationMult,
    forMult: options.forMult,
    ampMult: options.ampMult,
    oneHp: options.oneHp,
    critApplied,
  });

  return { hit, critApplied };
}

export type SkillCompleteAttackInput = {
  firstAttack: number;
  damageType: CombatEntity["damage_type"];
  source: Pick<CombatEntity, "apiercing" | "rpiercing" | "crit" | "critdamage">;
  target: Pick<CombatEntity, "armor" | "resistance" | "for" | "incdmgamp"> & { "1hp"?: boolean };
  rng: () => number;
  /** commence_attack copies crit / combo when G.skills[atype].procs. */
  procs?: boolean;
  extraPiercing?: number;
  attackerIsPlayer?: boolean;
  /** Event timeline: roll variance + binary crit. Omit for formulation expected value. */
  completeAttackHit?: {
    comboMult?: number;
    ampMult?: number;
  };
};

/**
 * Skill hit through server complete_attack (combo×variance ceil, then mitigation, then amp, then 1hp).
 * Pure overwrites to ceil(first_attack); 1hp still uses the crit flag.
 * @see adventureland_mongodb node/server.js complete_attack ~3698–3801
 */
export function resolveSkillCompleteAttackHit(input: SkillCompleteAttackInput): number {
  const {
    firstAttack,
    damageType,
    source,
    target,
    rng,
    procs,
    extraPiercing,
    attackerIsPlayer = true,
    completeAttackHit,
  } = input;

  const eventRoll = completeAttackHit != null;
  let critApplied = false;
  let preComboAttack = firstAttack;

  if (eventRoll && procs && source.crit && source.crit > 0 && rng() < source.crit / 100) {
    preComboAttack *= critDamageMultiplier(source);
    critApplied = true;
  } else if (!eventRoll && procs) {
    preComboAttack *= expectedCritAttackMultiplier(source);
  }

  if (target["1hp"]) {
    if (eventRoll) return critApplied ? 2 : 1;
    const chance = procs && source.crit ? source.crit / 100 : 0;
    return 1 + chance;
  }

  if (damageType === "pure") {
    return Math.ceil(firstAttack);
  }

  return completeAttackMitigatedDamage({
    preComboAttack,
    comboMult: completeAttackHit?.comboMult ?? 1,
    variance: eventRoll ? rollCompleteAttackVariance(rng) : 1,
    mitigationMult: mitigationMultiplier(
      { damage_type: damageType, apiercing: source.apiercing, rpiercing: source.rpiercing },
      target,
      { extraPiercing },
    ),
    forMult: targetFortitudeMult(target, attackerIsPlayer),
    ampMult: completeAttackHit?.ampMult ?? incDmgAmpMult(target),
  });
}
