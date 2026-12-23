import { applyKonamiDamageGate } from "./konamiCombat";
import { mitigationMultiplier } from "./damageMultiplier";
import { resolveAutoHitDamage } from "./completeAttackDamage";
import { nextAutoAttackAt } from "./combatTimelineSchedule";
import { applyTimelineOnHitProcs, targetAtHp } from "./combatTimelineHitProcs";
import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import { pushTimelineEvent, applyTimelineAura } from "./combatTimelineEvents";
import { INVIS_SNEAK_MULTIPLIER, dreturnSelfDamagePerHit } from "./fearAndSneak";
import { recordMobbingComboProc, resolveHitComboMult } from "./comboMobbing";
import { onHitSustain, applyRogueStackHit, rogueStackMaxFromG } from "./hitModifiers";
import { merchantHitWithGold } from "./merchantCombat";
import { rollOutgoingHitOutcome } from "./outgoingHitBlockRoll";
import { rollSplashFromProcHits } from "./splashSecondary";
import { applySplashSustainHits } from "./splashSustain";
import { rollMpAfterConsume } from "./restoreMp";
import { resolveAttackSwingMpConsumes } from "./skillMpCost";
import { invincibleBlocksHit } from "./targetInvincible";
import {
  applyWarpOnHitAfterHit,
  applyEscapistAfterProjectileCommence,
} from "./monsterCombatUptime";
import { eventChaseRepositionMs } from "./eventChaseReposition";
import type { OutgoingCombatSource } from "./totalDpsTypes";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import { wovenStacksAt } from "./wovenStackEventSim";

function chaseRepositionAt(
  ctx: TimelineTickContext,
  tickState: TimelineTickState,
  tMs: number,
): number {
  return eventChaseRepositionMs({
    G: ctx.G,
    targetMonsterKey: ctx.options?.targetMonsterKey,
    timelineAuras: tickState.timelineAuras,
    tMs,
    wovenStacks: wovenStacksAt(tickState.targetWoven, tMs),
    fallbackMs: ctx.warpRepositionMs,
    assumeNightSchedule: ctx.options?.assumeNightSchedule,
    monsterLevel: ctx.options?.monsterLevel,
    monsterGrow: ctx.options?.monsterGrow,
  });
}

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

    const swap = ctx.sugarrushSwap;
    const isSwapped = Boolean(
      swap &&
        (swap.condition === "sugarrush"
          ? attackT < tickState.sugarrushUntil &&
            attackT >= (tickState.sugarrushStartedAt ?? 0) + swap.swapDelayMs
          : attackT < (tickState.selfBuffFreqUntil[swap.condition] ?? 0) ||
            attackT < (tickState.selfBuffOutputUntil[swap.condition] ?? 0)),
    );
    const activeSource = isSwapped ? swap!.source : ctx.source;
    const activeAttackBase = isSwapped
      ? swap!.attackBeforeMitigationBase
      : ctx.attackBeforeMitigationBase;
    const impactSwapAll = ctx.impactSwap?.scope === "all" ? ctx.impactSwap : undefined;
    const baseMitigationMult = isSwapped ? swap!.mitigationMult : ctx.mitigationMult;
    const activeMitigationMult = impactSwapAll
      ? mitigationMultiplier(
          {
            ...activeSource,
            apiercing: impactSwapAll.source.apiercing,
            rpiercing: impactSwapAll.source.rpiercing,
          },
          ctx.target,
        )
      : baseMitigationMult;
    const baseAbilities = isSwapped ? swap!.abilities : ctx.abilities;
    const activeAbilities =
      impactSwapAll?.abilities.sugarrush && !baseAbilities.sugarrush
        ? { ...baseAbilities, sugarrush: impactSwapAll.abilities.sugarrush }
        : baseAbilities;

    const variance = 0.9 + ctx.rng() * 0.2;
    const comboMultThisHit = resolveHitComboMult(ctx, tickState, attackT, true);
    const postHitMult =
      ctx.playerOutgoingMultAt(attackT).attackMultiplier *
      ctx.killBuffEvent.outputMult(attackT) *
      ctx.selfBuffOutputMultAt(attackT) *
      ctx.selfBuffFearScaleAt(attackT);
    // Reflection early-return uses pre-combo commence; live output/fear match calculate_player_stats.
    const outcome = rollOutgoingHitOutcome(
      ctx,
      activeSource.damage_type,
      activeAttackBase * postHitMult,
    );
    if (!outcome.landed) {
      tickState.reflectionSelfDamageTotal += outcome.reflectionSelfDamage;
      if (outcome.reflectionSelfDamage > 0) {
        applyPlayerHpDelta(tickState, -outcome.reflectionSelfDamage);
      }
      pushTimelineEvent(tickState.timelineEvents, {
        tMs: attackT,
        kind: "miss",
        key: "auto",
        label: "Auto attack",
        damage: 0,
      });
      tickState.nextAttackAt = nextAutoAttackAt(attackT, freq);
      applyEscapistAfterProjectileCommence({
        escapistActive: ctx.escapistActive ?? false,
        tickState,
        repositionMs: ctx.warpRepositionMs,
      });
      continue;
    }

    const ampMult = ctx.targetAmpMultAt(attackT);

    let rogueStackBonus = 0;
    if (ctx.options?.classKey === "rogue" && !ctx.oneHp) {
      const stacked = applyRogueStackHit({
        rogueHitIndex: tickState.rogueHitIndex,
        rogueStackUntil: tickState.rogueStackUntil,
        tMs: attackT,
        stackMax: rogueStackMaxFromG(ctx.G),
      });
      tickState.rogueHitIndex = stacked.rogueHitIndex;
      tickState.rogueStackUntil = stacked.rogueStackUntil;
      rogueStackBonus = stacked.bonus;
      const stackLabel = `${ctx.G.conditions?.stack?.name ?? "Pure Damage"} ×${stacked.bonus}`;
      applyTimelineAura(
        tickState.timelineAuras,
        "stack",
        stackLabel,
        "target",
        attackT,
        stacked.rogueStackUntil,
      );
      ctx.onTargetCondition("stack", stacked.rogueStackUntil - attackT);
    }

    let hitScale = 1;
    if (ctx.merchantPreCapAttack != null && tickState.goldRemaining != null) {
      const merchantHit = merchantHitWithGold(ctx.merchantPreCapAttack, tickState.goldRemaining);
      hitScale = ctx.merchantPreCapAttack > 0 ? merchantHit.damage / ctx.merchantPreCapAttack : 1;
      tickState.goldSpentTotal += merchantHit.goldSpent;
      tickState.goldRemaining = merchantHit.goldRemaining;
    }

    const { hit: resolvedHit } = resolveAutoHitDamage({
      attackBeforeMitigationBase: activeAttackBase,
      comboMult: comboMultThisHit,
      variance,
      mitigationMult: activeMitigationMult,
      forMult: ctx.forMult,
      ampMult,
      source: activeSource,
      rng: ctx.rng,
      oneHp: ctx.oneHp,
      rogueStackBonus,
    });

    let hit = applyKonamiDamageGate(resolvedHit * hitScale * postHitMult, ctx.konamiLocked);
    if (ctx.dynamicMobbingCombo) {
      recordMobbingComboProc(tickState, ctx.dynamicMobbingCombo, comboMultThisHit);
    }

    if (rogueStackBonus > 0) {
      tickState.rogueStackBonusDamage += rogueStackBonus * ctx.hitMult;
    }

    if (ctx.sneakCooldownMs > 0 && attackT >= tickState.nextSneakAt) {
      tickState.sneakBonusDamage += hit * (INVIS_SNEAK_MULTIPLIER - 1);
      hit *= INVIS_SNEAK_MULTIPLIER;
      tickState.nextSneakAt = attackT + ctx.sneakCooldownMs;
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
    ctx.killBuffEvent.recordAutoHit(hit, postHitMult);
    tickState.hits += 1;
    const dreturnHit = dreturnSelfDamagePerHit(
      ctx.source,
      ctx.target,
      ctx.attackBeforeMitigationBase * comboMultThisHit * postHitMult,
    );
    tickState.dreturnSelfDamageTotal += dreturnHit;
    if (dreturnHit > 0) {
      applyPlayerHpDelta(tickState, -dreturnHit);
    }

    const { mpState } = ctx;
    if (mpState) {
      const mpReduction =
        ctx.options?.mpReduction ?? (ctx.source as OutgoingCombatSource).mp_reduction ?? 0;
      const bills = resolveAttackSwingMpConsumes(
        ctx.G,
        ctx.attackMpCostAt(attackT),
        ctx.attackShareSkillKey,
      );
      const humanoid = Boolean(ctx.humanoidSkillTarget);
      for (let i = 0; i < bills.length; i++) {
        const bill = bills[i];
        if (!bill || bill.rawMp <= 0) continue;
        const before = mpState.current;
        const spent = (bill.rawMp * (100 - mpReduction)) / 100;
        const baseline = Math.max(0, before - spent);
        mpState.current = rollMpAfterConsume(
          {
            currentMp: before,
            rawMp: bill.rawMp,
            maxMp: mpState.max,
            attr0: ctx.restoreMpAttr0,
            mpReduction,
            humanoidSkillTarget: bill.useTargetHumanoid && humanoid,
          },
          ctx.rng,
        );
        tickState.restoreMpAutoTotal += Math.max(0, mpState.current - baseline);
      }
    }

    // Attack-share multi-target (3shot/5shot): each target is its own commence_attack
    // with info.procs. fanofknives has no procs → no lifesteal / burn / splash.
    const swingProcs = ctx.attackShareProcs !== false;
    const hitsPerSwing = Math.max(1, ctx.attackShareHitsPerSwing ?? 1);
    if (swingProcs && hit > 0) {
      const perTargetHit = hit / hitsPerSwing;
      for (let i = 0; i < hitsPerSwing; i++) {
        const sustain = onHitSustain(
          ctx.source,
          perTargetHit,
          hpBeforeAuto,
          tickState.targetMpRemaining,
        );
        tickState.sustainHp += sustain.lifestealHp;
        if (sustain.lifestealHp > 0) {
          applyPlayerHpDelta(tickState, sustain.lifestealHp);
        }
        tickState.manastealMpTotal += sustain.manastealMp;
        if (sustain.targetMpRemaining != null) {
          tickState.targetMpRemaining = sustain.targetMpRemaining;
        }
        if (mpState && sustain.manastealMp > 0) {
          mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
        }

        const procTarget = targetAtHp(ctx.target, hpBeforeAuto);
        const procOutcome = applyTimelineOnHitProcs({
          hitDamage: perTargetHit,
          t: attackT,
          procTarget,
          burns: tickState.burns,
          burnAbility: ctx.burnAbility,
          G: ctx.G,
          source: activeSource,
          abilities: activeAbilities,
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
        if (procOutcome.sugarrushUntil > tickState.sugarrushUntil) {
          if (attackT >= tickState.sugarrushUntil) {
            tickState.sugarrushStartedAt = attackT;
          }
          const label = ctx.G.conditions?.sugarrush?.name ?? "Sugar Rush";
          applyTimelineAura(
            tickState.timelineAuras,
            "sugarrush",
            label,
            "player",
            attackT,
            procOutcome.sugarrushUntil,
          );
          if (swap) {
            applyTimelineAura(
              tickState.timelineAuras,
              "weapon_swap",
              `Swap: ${swap.label}`,
              "player",
              attackT + swap.swapDelayMs,
              procOutcome.sugarrushUntil,
            );
          }
        }
        tickState.sugarrushUntil = procOutcome.sugarrushUntil;
        ctx.playerOutgoingEvent?.onProcHit(attackT, true);

        const splashRoll = rollSplashFromProcHits({
          primaryHitPerTarget: perTargetHit,
          landedHits: 1,
          factorsPerTarget: ctx.splashFactorsPerTarget,
          ctx: {
            rng: ctx.rng,
            avoidChances: ctx.splashAvoidChancesPerTarget,
            oneHpPerTarget: ctx.splashOneHpPerTarget,
          },
        });
        tickState.splashDamage += splashRoll.total;
        const splashSustain = applySplashSustainHits({
          source: ctx.source,
          secondaryDamages: splashRoll.secondaryDamages,
          secondaryCount: ctx.splashFactorsPerTarget.length,
          splashHpRemaining: tickState.splashHpRemaining,
          splashMpRemaining: tickState.splashMpRemaining,
        });
        tickState.sustainHp += splashSustain.sustainHp;
        if (splashSustain.sustainHp > 0) {
          applyPlayerHpDelta(tickState, splashSustain.sustainHp);
        }
        tickState.manastealMpTotal += splashSustain.manastealMp;
        if (mpState && splashSustain.manastealMp > 0) {
          mpState.current = Math.min(mpState.max, mpState.current + splashSustain.manastealMp);
        }
      }
    }

    pushTimelineEvent(tickState.timelineEvents, {
      tMs: attackT,
      kind: "auto",
      key: "auto",
      label: "Auto attack",
      damage: hit,
    });

    tickState.nextAttackAt = nextAutoAttackAt(attackT, freq);
    applyEscapistAfterProjectileCommence({
      escapistActive: ctx.escapistActive ?? false,
      tickState,
      repositionMs: chaseRepositionAt(ctx, tickState, attackT),
    });
    applyWarpOnHitAfterHit({
      warpChance: ctx.warpOnHitChance ?? 0,
      hitDamage: hit,
      hpBefore: hpBeforeAuto,
      tickState,
      rng: ctx.rng,
      disabled: ctx.monsterDisabledAt?.(attackT),
      repositionMs: chaseRepositionAt(ctx, tickState, attackT),
    });
  }
}
