import type { CustomGData } from "../../GDataContext";
import { tryRollBurnProcOnHit, tryRollStunStatProc, type ActiveBurn } from "./abilityProc";
import { nextAutoAttackAt } from "./combatTimelineSchedule";
import {
  mergeEventHitProcs,
  rollEventHitProcs,
  targetAtHp,
  type GearAbilities,
} from "./combatTimelineHitProcs";
import type { HitDamageTarget } from "./estimateHitDamage";
import { INVIS_SNEAK_MULTIPLIER } from "./fearAndSneak";
import { onHitSustain, rogueStackBonusAtHit, rogueStackMaxFromG } from "./hitModifiers";
import type { KillBuffEventState } from "./killBuffEventSim";
import { merchantHitWithGold } from "./merchantCombat";
import type { PlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { rollMpAfterConsume } from "./restoreMp";
import type { CombatEntity } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

export type TimelineAutoAttackState = {
  nextAttackAt: number;
  autoDamage: number;
  abilityDamage: number;
  splashDamage: number;
  hits: number;
  remainingHp: number;
  rogueHitIndex: number;
  rogueStackBonusDamage: number;
  sneakBonusDamage: number;
  nextSneakAt: number;
  restoreMpAutoTotal: number;
  sustainHp: number;
  manastealMpTotal: number;
  targetMpRemaining: number | undefined;
  goldRemaining?: number;
  goldSpentTotal: number;
  burns: ActiveBurn[];
  sugarrushUntil: number;
  abilityTotals: Record<string, number>;
  debuffProcCounts: Record<string, number>;
};

export type TimelineAutoAttackContext = {
  G: CustomGData;
  source: CombatEntity;
  target: HitDamageTarget;
  options?: TotalDpsOptions;
  abilities: GearAbilities;
  rng: () => number;
  scaledBaseHit: number;
  hitMult: number;
  oneHp: boolean;
  evasionChance: number;
  reflectionChance: number;
  missChance: number;
  avoidChance: number;
  merchantPreCapAttack: number | null;
  sneakCooldownMs: number;
  splashTargetCount: number;
  splashFactorPerPrimaryHit: number;
  burnAbility: GearAbilities["burn"];
  restoreMpAttr0: number;
  mpState?: { current: number; max: number };
  attackMpCostAt: (time: number) => number;
  currentFreq: (time: number) => number;
  killBuffEvent: KillBuffEventState;
  playerOutgoingMultAt: (time: number) => {
    frequencyMultiplier: number;
    attackMultiplier: number;
    skillBlockMultiplier: number;
  };
  targetAmpMultAt: (time: number) => number;
  playerOutgoingEvent?: PlayerOutgoingEventSim;
  forcePoison: boolean;
  sugarrushDuration: number;
  onTargetCondition: (key: string) => void;
};

/** Process all auto-attacks due at timeline time t. */
export function processDueTimelineAutoAttacks(
  t: number,
  state: TimelineAutoAttackState,
  ctx: TimelineAutoAttackContext,
): TimelineAutoAttackState {
  let next = state;
  while (t >= next.nextAttackAt) {
    const attackT = next.nextAttackAt;
    const freq = ctx.currentFreq(attackT);
    if (freq <= 0) {
      next = { ...next, nextAttackAt: nextAutoAttackAt(attackT, 0) };
      continue;
    }

    const evaded = ctx.evasionChance > 0 && ctx.rng() * 100 < ctx.evasionChance;
    const reflected = ctx.reflectionChance > 0 && ctx.rng() * 100 < ctx.reflectionChance;
    const missed =
      (ctx.missChance > 0 && ctx.rng() * 100 < ctx.missChance) ||
      (ctx.avoidChance > 0 && ctx.rng() * 100 < ctx.avoidChance);

    if (!evaded && !missed && !reflected) {
      const variance = 0.9 + ctx.rng() * 0.2;
      let hitScale = 1;
      let { goldRemaining } = next;
      let { goldSpentTotal } = next;
      if (ctx.merchantPreCapAttack != null && goldRemaining != null) {
        const merchantHit = merchantHitWithGold(ctx.merchantPreCapAttack, goldRemaining);
        hitScale = ctx.merchantPreCapAttack > 0 ? merchantHit.damage / ctx.merchantPreCapAttack : 1;
        goldSpentTotal += merchantHit.goldSpent;
        goldRemaining = merchantHit.goldRemaining;
      }
      const outputMult = ctx.killBuffEvent.outputMult(attackT);
      let hit = ctx.scaledBaseHit * variance * hitScale * outputMult;
      hit *= ctx.playerOutgoingMultAt(attackT).attackMultiplier;
      hit *= ctx.targetAmpMultAt(attackT);

      let { sneakBonusDamage } = next;
      let { nextSneakAt } = next;
      if (ctx.sneakCooldownMs > 0 && attackT >= nextSneakAt) {
        sneakBonusDamage += hit * (INVIS_SNEAK_MULTIPLIER - 1);
        hit *= INVIS_SNEAK_MULTIPLIER;
        nextSneakAt = attackT + ctx.sneakCooldownMs;
      }

      if (ctx.source.crit && ctx.rng() < ctx.source.crit / 100) {
        const critMult = 2 + (ctx.source.critdamage ?? 0) / 100;
        hit *= critMult;
        if (ctx.oneHp) {
          hit = 2;
        }
      } else if (ctx.oneHp) {
        hit = 1;
      }

      let { rogueHitIndex } = next;
      let { rogueStackBonusDamage } = next;
      if (ctx.options?.classKey === "rogue" && !ctx.oneHp) {
        rogueHitIndex += 1;
        const stackBonus =
          rogueStackBonusAtHit(rogueHitIndex, rogueStackMaxFromG(ctx.G)) * ctx.hitMult;
        rogueStackBonusDamage += stackBonus;
        hit += stackBonus;
      }

      const hpBeforeAuto = next.remainingHp;
      const autoDamage = next.autoDamage + hit;
      let { remainingHp } = next;
      if (hit > 0) {
        remainingHp = Math.max(0, remainingHp - hit);
      }
      ctx.killBuffEvent.recordAutoHit(hit, outputMult);
      const hits = next.hits + 1;

      let { restoreMpAutoTotal } = next;
      const { mpState } = ctx;
      if (mpState && ctx.attackMpCostAt(attackT) > 0) {
        const mpReduction =
          ctx.options?.mpReduction ?? (ctx.source as OutgoingCombatSource).mp_reduction ?? 0;
        const before = mpState.current;
        const spent = (ctx.attackMpCostAt(attackT) * (100 - mpReduction)) / 100;
        const baseline = Math.max(0, before - spent);
        mpState.current = rollMpAfterConsume(
          {
            currentMp: before,
            rawMp: ctx.attackMpCostAt(attackT),
            maxMp: mpState.max,
            attr0: ctx.restoreMpAttr0,
            mpReduction,
            humanoidSkillTarget: false,
          },
          ctx.rng,
        );
        restoreMpAutoTotal += Math.max(0, mpState.current - baseline);
      }

      let { sustainHp } = next;
      let { manastealMpTotal } = next;
      let { targetMpRemaining } = next;
      const sustain = onHitSustain(ctx.source, hit, hpBeforeAuto, targetMpRemaining);
      sustainHp += sustain.lifestealHp;
      manastealMpTotal += sustain.manastealMp;
      if (sustain.targetMpRemaining != null) {
        targetMpRemaining = sustain.targetMpRemaining;
      }
      if (mpState && sustain.manastealMp > 0) {
        mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
      }

      const abilityTotals = { ...next.abilityTotals };
      const debuffProcCounts = { ...next.debuffProcCounts };
      const procTarget = targetAtHp(ctx.target, hpBeforeAuto);
      const burns = tryRollBurnProcOnHit(
        next.burns,
        hit,
        ctx.burnAbility,
        procTarget,
        ctx.G,
        ctx.rng,
      );

      const procResult = rollEventHitProcs(hit, ctx.abilities, ctx.rng, {
        forcePoison: ctx.forcePoison,
        G: ctx.G,
        mapKey: ctx.options?.mapKey,
        target: procTarget,
      });
      tryRollStunStatProc(hit, ctx.source, procTarget, procResult.debuffProcs, ctx.rng);
      const abilityDamage =
        next.abilityDamage +
        mergeEventHitProcs(procResult, abilityTotals, debuffProcCounts, ctx.onTargetCondition);

      let { sugarrushUntil } = next;
      if (procResult.sugarrushProc) {
        sugarrushUntil = Math.max(sugarrushUntil, attackT + ctx.sugarrushDuration);
      }
      if (hit > 0) {
        ctx.playerOutgoingEvent?.onProcHit(attackT, true);
      }

      let { splashDamage } = next;
      if (ctx.splashTargetCount > 0 && ctx.splashFactorPerPrimaryHit > 0) {
        splashDamage += hit * ctx.splashFactorPerPrimaryHit * ctx.splashTargetCount;
      }

      next = {
        ...next,
        autoDamage,
        abilityDamage,
        splashDamage,
        hits,
        remainingHp,
        rogueHitIndex,
        rogueStackBonusDamage,
        sneakBonusDamage,
        nextSneakAt,
        restoreMpAutoTotal,
        sustainHp,
        manastealMpTotal,
        targetMpRemaining,
        goldRemaining,
        goldSpentTotal,
        burns,
        sugarrushUntil,
        abilityTotals,
        debuffProcCounts,
        nextAttackAt: nextAutoAttackAt(attackT, freq),
      };
      continue;
    }

    next = { ...next, nextAttackAt: nextAutoAttackAt(attackT, freq) };
  }
  return next;
}
