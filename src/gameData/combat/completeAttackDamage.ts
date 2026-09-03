import { incDmgAmpMult } from "./hitModifiers";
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

/** incDmgAmp at hit time (server applies after mitigation ceil). */
export function targetAmpMultAt(target: { incdmgamp?: number }): number {
  return incDmgAmpMult(target);
}
