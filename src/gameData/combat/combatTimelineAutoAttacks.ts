import { nextAutoAttackAt } from "./combatTimelineSchedule";
import { applyTimelineOnHitProcs, targetAtHp } from "./combatTimelineHitProcs";
import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import { INVIS_SNEAK_MULTIPLIER, dreturnSelfDamagePerHit } from "./fearAndSneak";
import { recordMobbingComboProc, resolveHitComboMult } from "./comboMobbing";
import { onHitSustain, rogueStackBonusAtHit, rogueStackMaxFromG } from "./hitModifiers";
import { merchantHitWithGold } from "./merchantCombat";
import { rollOutgoingHitOutcome } from "./outgoingHitBlockRoll";
import { rollSplashSecondariesDamagePerTarget } from "./splashSecondary";
import { rollMpAfterConsume } from "./restoreMp";
import { invincibleBlocksHit } from "./targetInvincible";
import { applyWarpOnHitAfterHit, applyEscapistAfterProjectileCommence } from "./monsterCombatUptime";
import type { OutgoingCombatSource } from "./totalDpsTypes";

/** Process all auto-attacks due at timeline time t (mutates tickState). */
export function processDueTimelineAutoAttacks(
  t: number,
  tickState: TimelineTickState,
  ctx: TimelineTickContext,
): void {
  while (t >= tickState.nextAttackAt) {
    const attackT = tickState.nextAttackAt;
    const freq = ctx.currentFreq(attackT);
    if (freq <= 0) {
      tickState.nextAttackAt = nextAutoAttackAt(attackT, 0);
      continue;
    }

    const variance = 0.9 + ctx.rng() * 0.2;
    const comboMultThisHit = resolveHitComboMult(ctx, tickState, attackT, true);
    const commenceAttack = ctx.attackBeforeMitigationBase * comboMultThisHit * variance;
    const outcome = rollOutgoingHitOutcome(ctx, ctx.source.damage_type, commenceAttack);
    if (!outcome.landed) {
      tickState.reflectionSelfDamageTotal += outcome.reflectionSelfDamage;
      tickState.nextAttackAt = nextAutoAttackAt(attackT, freq);
      applyEscapistAfterProjectileCommence({
        escapistActive: ctx.escapistActive ?? false,
        tickState,
      });
      continue;
    }

    let hitScale = 1;
    if (ctx.merchantPreCapAttack != null && tickState.goldRemaining != null) {
      const merchantHit = merchantHitWithGold(ctx.merchantPreCapAttack, tickState.goldRemaining);
      hitScale = ctx.merchantPreCapAttack > 0 ? merchantHit.damage / ctx.merchantPreCapAttack : 1;
      tickState.goldSpentTotal += merchantHit.goldSpent;
      tickState.goldRemaining = merchantHit.goldRemaining;
    }
    const outputMult = ctx.killBuffEvent.outputMult(attackT);
    let hit = (ctx.dynamicMobbingCombo ? ctx.baseAutoHit : ctx.scaledBaseHit) * variance * hitScale * outputMult;
    if (ctx.dynamicMobbingCombo) {
      hit *= comboMultThisHit;
      recordMobbingComboProc(tickState, ctx.dynamicMobbingCombo, comboMultThisHit);
    }
    hit *= ctx.playerOutgoingMultAt(attackT).attackMultiplier;
    hit *= ctx.targetAmpMultAt(attackT);

    if (ctx.sneakCooldownMs > 0 && attackT >= tickState.nextSneakAt) {
      tickState.sneakBonusDamage += hit * (INVIS_SNEAK_MULTIPLIER - 1);
      hit *= INVIS_SNEAK_MULTIPLIER;
      tickState.nextSneakAt = attackT + ctx.sneakCooldownMs;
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

    if (ctx.options?.classKey === "rogue" && !ctx.oneHp) {
      tickState.rogueHitIndex += 1;
      const stackBonus =
        rogueStackBonusAtHit(tickState.rogueHitIndex, rogueStackMaxFromG(ctx.G)) * ctx.hitMult;
      tickState.rogueStackBonusDamage += stackBonus;
      hit += stackBonus;
    }

    if (invincibleBlocksHit(ctx.target, ctx.source.damage_type)) {
      hit = 0;
    }

    if (ctx.escapistActive) {
      hit = 0;
      tickState.escapistAvoidCount += 1;
    }

    const hpBeforeAuto = tickState.remainingHp;
    tickState.autoDamage += hit;
    if (hit > 0) {
      tickState.remainingHp = Math.max(0, tickState.remainingHp - hit);
    }
    ctx.killBuffEvent.recordAutoHit(hit, outputMult);
    tickState.hits += 1;
    tickState.dreturnSelfDamageTotal += dreturnSelfDamagePerHit(
      ctx.source,
      ctx.target,
      ctx.attackBeforeMitigationBase * comboMultThisHit,
    );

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
      tickState.restoreMpAutoTotal += Math.max(0, mpState.current - baseline);
    }

    const sustain = onHitSustain(ctx.source, hit, hpBeforeAuto, tickState.targetMpRemaining);
    tickState.sustainHp += sustain.lifestealHp;
    tickState.manastealMpTotal += sustain.manastealMp;
    if (sustain.targetMpRemaining != null) {
      tickState.targetMpRemaining = sustain.targetMpRemaining;
    }
    if (mpState && sustain.manastealMp > 0) {
      mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
    }

    const procTarget = targetAtHp(ctx.target, hpBeforeAuto);
    const procOutcome = applyTimelineOnHitProcs({
      hitDamage: hit,
      t: attackT,
      procTarget,
      burns: tickState.burns,
      burnAbility: ctx.burnAbility,
      G: ctx.G,
      source: ctx.source,
      abilities: ctx.abilities,
      rng: ctx.rng,
      forcePoison: ctx.forcePoison,
      mapKey: ctx.options?.mapKey,
      abilityTotals: tickState.abilityTotals,
      debuffProcCounts: tickState.debuffProcCounts,
      onTargetCondition: ctx.onTargetCondition,
      sugarrushUntil: tickState.sugarrushUntil,
      sugarrushDuration: ctx.sugarrushDuration,
    });
    tickState.burns = procOutcome.burns;
    tickState.abilityDamage += procOutcome.extraAbilityDamage;
    tickState.sugarrushUntil = procOutcome.sugarrushUntil;
    if (hit > 0) {
      ctx.playerOutgoingEvent?.onProcHit(attackT, true);
    }

    if (ctx.splashTargetCount > 0 && hit > 0 && ctx.splashFactorsPerTarget.length > 0) {
      tickState.splashDamage += rollSplashSecondariesDamagePerTarget({
        primaryHit: hit,
        factorsPerTarget: ctx.splashFactorsPerTarget,
        ctx: { rng: ctx.rng, avoidChances: ctx.splashAvoidChancesPerTarget },
      });
    }

    tickState.nextAttackAt = nextAutoAttackAt(attackT, freq);
    applyEscapistAfterProjectileCommence({
      escapistActive: ctx.escapistActive ?? false,
      tickState,
    });
    applyWarpOnHitAfterHit({
      warpChance: ctx.warpOnHitChance ?? 0,
      hitDamage: hit,
      hpBefore: hpBeforeAuto,
      tickState,
      rng: ctx.rng,
      disabled: ctx.monsterDisabledAt?.(attackT),
    });
  }
}
