import type { CustomGData } from "../../GDataContext";
import {
  completeAttackMitigatedDamage,
  expectedCritAttackMultiplier,
  formulationSkillHitMode,
  FORMULATION_SKILL_HIT,
} from "./completeAttackDamage";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { nextAutoAttackAt, timelineStepMs } from "./combatTimelineSchedule";
import {
  incDmgAmpMult,
  onHitSustain,
  rogueStackBonusAtHit,
  rogueStackMaxFromG,
  targetFortitudeMult,
  targetHasOneHp,
} from "./hitModifiers";
import { expectedMpAfterConsume } from "./restoreMp";
import type { RotationProccingHitOptions } from "./rotationProccingHitOptions";
import type { CombatEntity, CombatSimOptions } from "./types";

export type DamagingHitScheduleTick = { atMs: number; hitDamage: number; procs: boolean };

/** Mid-roll for formulation skill hits with variance (cleave, shadowstrike). */
const formulationProcRng = () => 0.5;

export type FormulationAutoCompleteAttack = {
  preComboAttack: number;
  comboMult: number;
  mitigationMult: number;
  forMult: number;
  ampMult: number;
  /** Scales complete_attack output to match formulation auto hit before combo. */
  landFactor: number;
};

export type FormulationDamagingHitTimelineOptions = RotationProccingHitOptions & {
  autoFrequency: number;
  autoHitDamage: number;
  simDurationMs: number;
  simOptions?: CombatSimOptions;
  restoreMpAttr0?: number;
  /** Mobbing / static combo for complete_attack when baking rogue stack into autos. */
  comboMult: number;
  mitigationMult: number;
};

/**
 * Land factor ties complete_attack ceil output to formulation autoHitDamage before combo
 * (evasion/miss/avoid/reflection/swing share). Combo and rogue stack apply inside ceil.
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
  const baseline = completeAttackMitigatedDamage({
    preComboAttack,
    comboMult: 1,
    variance: 1,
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
    completeAttackMitigatedDamage({
      preComboAttack: auto.preComboAttack + Math.max(0, rogueStackBonus),
      comboMult: auto.comboMult,
      variance: 1,
      mitigationMult: auto.mitigationMult,
      forMult: auto.forMult,
      ampMult: auto.ampMult,
    }) * auto.landFactor
  );
}

/**
 * MP-aware damaging hits for formulation proc/stack sims (mirrors event timeline ordering).
 * Includes non-proccing skills that still advance rogue stack when they land.
 */
export function buildDamagingHitTimeline(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: FormulationDamagingHitTimelineOptions,
): DamagingHitScheduleTick[] {
  const { autoFrequency, autoHitDamage, simDurationMs, comboMult, mitigationMult } = options;
  const ticks: DamagingHitScheduleTick[] = [];
  const mpReduction = options.mpReduction ?? 0;
  const attackMpCost = options.playerAttackMpCost ?? 1;
  const mpState =
    options.playerMp != null ? { current: options.playerMp, max: options.playerMp } : undefined;

  const merged = collectMergedTimedSkills(G, source, target, options.gear ?? {}, {
    classKey: options.classKey,
    playerLevel: options.playerLevel,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    throwItem: options.throwItem,
    targetImmune: options.targetImmune,
    autoHitDamage: options.autoHitDamage,
    autoFrequency: options.autoFrequency,
    simDurationMs,
    simOptions: options.simOptions,
    mpState,
    restoreMpAttr0: options.restoreMpAttr0,
  });

  const nextSkillAt: Record<string, number> = {};
  for (const skill of merged) {
    nextSkillAt[skill.key] = 0;
  }

  let nextAutoAt = 0;
  let t = 0;
  const applyRogueStack = options.classKey === "rogue" && !targetHasOneHp(target);
  const stackMax = rogueStackMaxFromG(G);
  let rogueHitIndex = 0;
  // autoHitDamage is pre-combo; bake combo (and rogue stack) through complete_attack.
  const autoCompleteAttack =
    applyRogueStack || comboMult !== 1
      ? buildFormulationAutoCompleteAttack({
          source,
          target,
          comboMult,
          mitigationMult,
          autoHitDamage,
          expectedCrit: options.simOptions?.expectedCrit,
        })
      : null;

  const peekStackBonus = (): number =>
    applyRogueStack ? rogueStackBonusAtHit(rogueHitIndex + 1, stackMax) : 0;

  const commitStackIfLanded = (hitDamage: number) => {
    if (applyRogueStack && hitDamage > 0) rogueHitIndex += 1;
  };

  const spendAttackMp = () => {
    if (!mpState || attackMpCost <= 0) return;
    mpState.current = expectedMpAfterConsume({
      currentMp: mpState.current,
      rawMp: attackMpCost,
      maxMp: mpState.max,
      attr0: options.restoreMpAttr0 ?? 0,
      mpReduction,
      humanoidSkillTarget: false,
    });
  };

  const applyHitSustain = (hitDamage: number) => {
    if (!mpState || hitDamage <= 0) return;
    const sustain = onHitSustain(source, hitDamage, target.hp, target.mp);
    if (sustain.manastealMp > 0) {
      mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
    }
  };

  while (t < simDurationMs) {
    for (const skill of merged) {
      if (t < nextSkillAt[skill.key]) continue;

      if ("conditionOnly" in skill && skill.conditionOnly) {
        const castMp = skill.castMp ?? 0;
        if (mpState && castMp > mpState.current) continue;
        skill.rollDamage(source, target, FORMULATION_SKILL_HIT, formulationProcRng);
        nextSkillAt[skill.key] = t + skill.cooldownMs;
        continue;
      }

      const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
      if (mpState && castMp > 0 && castMp > mpState.current) continue;

      const stackBonus = peekStackBonus();
      const hitDamage = skill.rollDamage(
        source,
        target,
        formulationSkillHitMode({
          comboMult,
          rogueStackBonus: stackBonus,
          procs: skill.procs,
        }),
        formulationProcRng,
      );
      // rollDamage mutates mpState when castMp > 0 (same as event skill casts).
      if (hitDamage > 0) {
        commitStackIfLanded(hitDamage);
        ticks.push({ atMs: t, hitDamage, procs: skill.procs });
        applyHitSustain(hitDamage);
      }
      nextSkillAt[skill.key] = t + skill.cooldownMs;
    }

    if (autoFrequency > 0 && autoHitDamage > 0 && t >= nextAutoAt) {
      const stackBonus = peekStackBonus();
      const hitDamage = autoCompleteAttack
        ? formulationAutoHitWithStack(autoCompleteAttack, stackBonus)
        : autoHitDamage;
      commitStackIfLanded(hitDamage);
      ticks.push({ atMs: t, hitDamage, procs: true });
      spendAttackMp();
      applyHitSustain(hitDamage);
      nextAutoAt = nextAutoAttackAt(t, autoFrequency);
    }

    const nextSkillTimes = Object.values(nextSkillAt).filter((at) => at > t);
    const nextEvent = Math.min(nextAutoAt, ...nextSkillTimes, simDurationMs);
    const step = timelineStepMs(t, simDurationMs, nextEvent);
    t += step;
  }

  return ticks;
}
