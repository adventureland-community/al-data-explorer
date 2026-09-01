import type { CustomGData } from "../../GDataContext";
import { tryRollBurnProcOnHit, tryRollStunStatProc, type ActiveBurn } from "./abilityProc";
import {
  applyFixedConditionDot,
  recordSkillConditionProc,
  type ActiveFixedDot,
} from "./conditionModel";
import {
  mergeEventHitProcs,
  rollEventHitProcs,
  targetAtHp,
  type GearAbilities,
} from "./combatTimelineHitProcs";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { SlotTimedSkill } from "./gearSkillDps";
import type { KillBuffEventState } from "./killBuffEventSim";
import type { MergedTimedSkill } from "./mergedTimedSkills";
import type { PlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { applySkillKillMpGain } from "./skillSustain";
import { rogueStackBonusAtHit, rogueStackMaxFromG } from "./hitModifiers";
import type { CombatEntity } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

export type TimelineSkillCastState = {
  nextSkillAt: Record<string, number>;
  abilityDamage: number;
  remainingHp: number;
  rogueHitIndex: number;
  rogueStackBonusDamage: number;
  restoreMpSkillTotal: number;
  skillKillMpTotal: number;
  burns: ActiveBurn[];
  fixedDots: ActiveFixedDot[];
  sugarrushUntil: number;
  abilityTotals: Record<string, number>;
  debuffProcCounts: Record<string, number>;
};

export type TimelineSkillCastContext = {
  G: CustomGData;
  source: CombatEntity;
  skillSource: CombatEntity;
  target: HitDamageTarget;
  options?: TotalDpsOptions;
  abilities: GearAbilities;
  rng: () => number;
  timedSkills: MergedTimedSkill[];
  mpState?: { current: number; max: number };
  oneHp: boolean;
  hitMult: number;
  comboMult: number;
  killBuffEvent: KillBuffEventState;
  playerOutgoingMultAt: (time: number) => {
    frequencyMultiplier: number;
    attackMultiplier: number;
    skillBlockMultiplier: number;
  };
  targetAmpMultAt: (time: number) => number;
  burnAbility: GearAbilities["burn"];
  forcePoison: boolean;
  sugarrushDuration: number;
  onTargetCondition: (key: string) => void;
  playerOutgoingEvent?: PlayerOutgoingEventSim;
};

/** Process due skill casts at timeline time t. */
export function processTimelineSkillCasts(
  t: number,
  state: TimelineSkillCastState,
  ctx: TimelineSkillCastContext,
): TimelineSkillCastState {
  const nextSkillAt = { ...state.nextSkillAt };
  let { abilityDamage } = state;
  let { remainingHp } = state;
  let { rogueHitIndex } = state;
  let { rogueStackBonusDamage } = state;
  let { restoreMpSkillTotal } = state;
  let { skillKillMpTotal } = state;
  let { burns } = state;
  let { fixedDots } = state;
  let { sugarrushUntil } = state;
  const abilityTotals = { ...state.abilityTotals };
  const debuffProcCounts = { ...state.debuffProcCounts };
  const { mpState } = ctx;

  for (const skill of ctx.timedSkills) {
    if (t < (nextSkillAt[skill.key] ?? 0)) continue;
    if (ctx.playerOutgoingMultAt(t).skillBlockMultiplier <= 0) {
      nextSkillAt[skill.key] = t + 50;
      continue;
    }

    if ("conditionOnly" in skill && skill.conditionOnly) {
      const castMp = skill.castMp ?? 0;
      if (mpState && castMp > mpState.current) {
        continue;
      }
      const hpBeforeUtility = remainingHp;
      skill.rollDamage(ctx.skillSource, ctx.target, ctx.options, ctx.rng);
      const procTarget = targetAtHp(ctx.target, hpBeforeUtility);
      recordSkillConditionProc(
        ctx.G,
        skill.key,
        0,
        procTarget,
        debuffProcCounts,
        "utility",
        ctx.onTargetCondition,
      );
      nextSkillAt[skill.key] = t + skill.cooldownMs;
      continue;
    }

    const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
    if (mpState && castMp > 0 && castMp > mpState.current) {
      continue;
    }
    const mpBeforeSkillCast = mpState?.current;
    let dmg = skill.rollDamage(ctx.skillSource, ctx.target, ctx.options, ctx.rng);
    if (mpState && castMp > 0 && mpBeforeSkillCast != null) {
      const baseline = Math.max(0, mpBeforeSkillCast - castMp);
      restoreMpSkillTotal += Math.max(0, mpState.current - baseline);
    }
    if (ctx.options?.classKey === "rogue" && !ctx.oneHp && dmg > 0) {
      rogueHitIndex += 1;
      const stackBonus =
        rogueStackBonusAtHit(rogueHitIndex, rogueStackMaxFromG(ctx.G)) * ctx.hitMult;
      rogueStackBonusDamage += stackBonus;
      dmg += stackBonus;
    }
    const hpBeforeSkill = remainingHp;
    if (dmg > 0 && skill.capDealtDamage) {
      dmg = skill.capDealtDamage(dmg, { remainingHp, oneHp: ctx.oneHp });
    }
    const outputMult = ctx.killBuffEvent.outputMult(t);
    if (outputMult !== 1) dmg *= outputMult;
    dmg *= ctx.playerOutgoingMultAt(t).attackMultiplier;
    dmg *= ctx.targetAmpMultAt(t);
    if (dmg > 0 && skill.procs && ctx.comboMult !== 1) {
      dmg *= ctx.comboMult;
    }
    if (ctx.oneHp && dmg > 0) {
      dmg = 1;
    }
    if (dmg > 0) {
      remainingHp = skill.capDealtDamage
        ? Math.max(1, remainingHp - dmg)
        : Math.max(0, remainingHp - dmg);
    }
    abilityDamage += dmg;
    abilityTotals[`skill:${skill.key}`] = (abilityTotals[`skill:${skill.key}`] ?? 0) + dmg;
    nextSkillAt[skill.key] = t + skill.cooldownMs;

    const { throwItemKey } = skill as SlotTimedSkill;
    if (throwItemKey === "essenceoffire" && !ctx.target.immune) {
      fixedDots = applyFixedConditionDot(fixedDots, ctx.G, "eburn");
    }
    if (throwItemKey === "essenceoflife" && !ctx.target.immune) {
      fixedDots = applyFixedConditionDot(fixedDots, ctx.G, "eheal");
    }

    const mpGain = skill.killMpGain?.(dmg, hpBeforeSkill) ?? null;
    if (mpGain != null) {
      skillKillMpTotal += mpGain;
      applySkillKillMpGain(mpGain, mpState);
    }

    ctx.killBuffEvent.onSkillHit(skill.key, dmg, hpBeforeSkill, t);

    if (dmg > 0) {
      const procTarget = targetAtHp(ctx.target, hpBeforeSkill);
      recordSkillConditionProc(
        ctx.G,
        skill.key,
        dmg,
        procTarget,
        debuffProcCounts,
        "onHit",
        ctx.onTargetCondition,
      );
      if (skill.procs) {
        burns = tryRollBurnProcOnHit(burns, dmg, ctx.burnAbility, procTarget, ctx.G, ctx.rng);
        const procResult = rollEventHitProcs(dmg, ctx.abilities, ctx.rng, {
          forcePoison: ctx.forcePoison,
          G: ctx.G,
          mapKey: ctx.options?.mapKey,
          target: procTarget,
        });
        tryRollStunStatProc(dmg, ctx.source, procTarget, procResult.debuffProcs, ctx.rng);
        abilityDamage += mergeEventHitProcs(
          procResult,
          abilityTotals,
          debuffProcCounts,
          ctx.onTargetCondition,
        );
        if (procResult.sugarrushProc) {
          sugarrushUntil = Math.max(sugarrushUntil, t + ctx.sugarrushDuration);
        }
      }
      ctx.playerOutgoingEvent?.onProcHit(t, Boolean(skill.procs));
    }
  }

  return {
    nextSkillAt,
    abilityDamage,
    remainingHp,
    rogueHitIndex,
    rogueStackBonusDamage,
    restoreMpSkillTotal,
    skillKillMpTotal,
    burns,
    fixedDots,
    sugarrushUntil,
    abilityTotals,
    debuffProcCounts,
  };
}
