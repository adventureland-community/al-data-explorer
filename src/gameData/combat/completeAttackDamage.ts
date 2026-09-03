import { mitigationMultiplier } from "./damageMultiplier";
import type { HitDamageTarget } from "./estimateHitDamage";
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

/** Server complete_attack variance: U[min, min+width] = U[0.9, 1.1]. */
export const COMPLETE_ATTACK_VARIANCE_MIN = 0.9;
export const COMPLETE_ATTACK_VARIANCE_WIDTH = 0.2;

/** Server complete_attack: 0.9 + random * 0.2. */
export function rollCompleteAttackVariance(rng: () => number): number {
  return COMPLETE_ATTACK_VARIANCE_MIN + rng() * COMPLETE_ATTACK_VARIANCE_WIDTH;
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

/** Midpoint samples over server variance U[0.9, 1.1] for formulation expectation. */
const FORMULATION_VARIANCE_SAMPLES = 20;

/** Midpoint Riemann expectation of `fn(variance)` over complete_attack variance. */
export function expectedOverCompleteAttackVariance(fn: (variance: number) => number): number {
  let sum = 0;
  for (let i = 0; i < FORMULATION_VARIANCE_SAMPLES; i++) {
    const u = (i + 0.5) / FORMULATION_VARIANCE_SAMPLES;
    sum += fn(COMPLETE_ATTACK_VARIANCE_MIN + COMPLETE_ATTACK_VARIANCE_WIDTH * u);
  }
  return sum / FORMULATION_VARIANCE_SAMPLES;
}

/**
 * Expected complete_attack mitigated damage over variance U[0.9, 1.1].
 * Ceil makes E[f(V)] ≠ f(1); formulation uses this instead of variance=1.
 */
export function expectedCompleteAttackMitigatedDamage(
  input: Omit<CompleteAttackDamageInput, "variance">,
): number {
  if (input.oneHp) {
    return completeAttackMitigatedDamage({ ...input, variance: 1 });
  }
  // Server: (attack && random*0.2) || 0 → variance stays 0.9 when attack is 0.
  if (!(input.preComboAttack > 0)) {
    return completeAttackMitigatedDamage({
      ...input,
      variance: COMPLETE_ATTACK_VARIANCE_MIN,
    });
  }
  return expectedOverCompleteAttackVariance((variance) =>
    completeAttackMitigatedDamage({ ...input, variance }),
  );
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

/** Event rolls variance/crit; formulation uses expected crit and E[complete_attack] over variance. */
export type SkillCompleteAttackMode =
  | { kind: "formulation"; comboMult: number; rogueStackBonus: number }
  | { kind: "event"; comboMult: number; ampMult: number; rogueStackBonus: number };

export const FORMULATION_SKILL_HIT: SkillCompleteAttackMode = {
  kind: "formulation",
  comboMult: 1,
  rogueStackBonus: 0,
};

/** Formulation complete_attack mode; combo_m applies only when the skill procs. */
export function formulationSkillHitMode(args: {
  comboMult?: number;
  rogueStackBonus?: number;
  procs?: boolean;
}): SkillCompleteAttackMode {
  return {
    kind: "formulation",
    comboMult: args.procs ? args.comboMult ?? 1 : 1,
    rogueStackBonus: args.rogueStackBonus ?? 0,
  };
}

export type SkillCompleteAttackInput = {
  firstAttack: number;
  damageType: CombatEntity["damage_type"];
  source: Pick<CombatEntity, "apiercing" | "rpiercing" | "crit" | "critdamage">;
  target: Pick<CombatEntity, "armor" | "resistance" | "for" | "incdmgamp"> & { "1hp"?: boolean };
  rng: () => number;
  mode: SkillCompleteAttackMode;
  /** commence_attack copies crit / combo when G.skills[atype].procs. */
  procs?: boolean;
  extraPiercing?: number;
  attackerIsPlayer?: boolean;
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
    mode,
    procs,
    extraPiercing,
    attackerIsPlayer = true,
  } = input;

  let critApplied = false;
  let preComboAttack = firstAttack;
  let comboMult = 1;
  let variance = COMPLETE_ATTACK_VARIANCE_MIN;
  let ampMult = incDmgAmpMult(target);

  switch (mode.kind) {
    case "event":
      if (procs && source.crit && source.crit > 0 && rng() < source.crit / 100) {
        preComboAttack *= critDamageMultiplier(source);
        critApplied = true;
      }
      comboMult = mode.comboMult;
      variance = rollCompleteAttackVariance(rng);
      ampMult = mode.ampMult;
      if (mode.rogueStackBonus > 0) {
        preComboAttack += mode.rogueStackBonus;
      }
      break;
    case "formulation":
      if (procs) {
        preComboAttack *= expectedCritAttackMultiplier(source);
        comboMult = mode.comboMult;
      }
      if (mode.rogueStackBonus > 0) {
        preComboAttack += mode.rogueStackBonus;
      }
      break;
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }

  if (target["1hp"]) {
    if (mode.kind === "event") return critApplied ? 2 : 1;
    const chance = procs && source.crit ? source.crit / 100 : 0;
    return 1 + chance;
  }

  if (damageType === "pure") {
    return Math.ceil(firstAttack);
  }

  const mitigatedInput = {
    preComboAttack,
    comboMult,
    mitigationMult: mitigationMultiplier(
      { damage_type: damageType, apiercing: source.apiercing, rpiercing: source.rpiercing },
      target,
      { extraPiercing },
    ),
    forMult: targetFortitudeMult(target, attackerIsPlayer),
    ampMult,
  };

  if (mode.kind === "formulation") {
    return expectedCompleteAttackMitigatedDamage(mitigatedInput);
  }

  return completeAttackMitigatedDamage({
    ...mitigatedInput,
    variance,
  });
}

export type FormulationAutoCompleteAttack = {
  preComboAttack: number;
  comboMult: number;
  mitigationMult: number;
  forMult: number;
  ampMult: number;
  /** Scales complete_attack output to match formulation auto hit before combo. */
  landFactor: number;
};

/**
 * Land factor scales complete_attack output to match formulation autoHitDamage land
 * factors (evasion/miss/avoid/reflection/swing share). Combo and rogue stack apply inside ceil.
 */
export function buildFormulationAutoCompleteAttack(args: {
  source: CombatEntity;
  target: HitDamageTarget;
  comboMult: number;
  mitigationMult: number;
  /** Formulation auto hit before combo_m / rogue stack. */
  autoHitDamage: number;
  expectedCrit?: boolean;
}): FormulationAutoCompleteAttack {
  const useCrit = args.expectedCrit !== false;
  const preComboAttack =
    args.source.attack * (useCrit ? expectedCritAttackMultiplier(args.source) : 1);
  const forMult = targetFortitudeMult(args.target);
  const ampMult = incDmgAmpMult(args.target);
  const baseline = expectedCompleteAttackMitigatedDamage({
    preComboAttack,
    comboMult: 1,
    mitigationMult: args.mitigationMult,
    forMult,
    ampMult,
  });
  return {
    preComboAttack,
    comboMult: args.comboMult,
    mitigationMult: args.mitigationMult,
    forMult,
    ampMult,
    landFactor: baseline > 0 ? args.autoHitDamage / baseline : 0,
  };
}

export function formulationAutoHitWithStack(
  auto: FormulationAutoCompleteAttack,
  rogueStackBonus: number,
): number {
  if (auto.preComboAttack <= 0 || auto.landFactor <= 0) return 0;
  return (
    expectedCompleteAttackMitigatedDamage({
      preComboAttack: auto.preComboAttack + Math.max(0, rogueStackBonus),
      comboMult: auto.comboMult,
      mitigationMult: auto.mitigationMult,
      forMult: auto.forMult,
      ampMult: auto.ampMult,
    }) * auto.landFactor
  );
}
