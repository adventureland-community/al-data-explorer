import { FORMULATION_SKILL_HIT } from "./completeAttackDamage";
import { mitigationMultiplier } from "./damageMultiplier";
import { applyFixedConditionDot, recordSkillConditionProc } from "./conditionModel";
import { applyTimelineOnHitProcs, targetAtHp } from "./combatTimelineHitProcs";
import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import { pushTimelineEvent, applyTimelineAura } from "./combatTimelineEvents";
import { applyLivePurifyStrip } from "./combatTimelinePurifyStrip";
import type { SlotTimedSkill } from "./gearSkillDps";
import { applySkillKillMpGain } from "./skillSustain";
import { onHitSustain, applyRogueStackHit, rogueStackMaxFromG } from "./hitModifiers";
import { skillHitsPerCast } from "./skillMpCost";
import { gSkill } from "./gIndexTypes";
import { gCondition, gFrequencyToAps, poisonedHealMultiplier } from "./gConditions";
import { channelMpForSkillCast } from "./skillMpChannel";
import {
  skillCommenceOverwritesAttack,
  skillReflectionCommenceAttack,
} from "./skillDamageMultipliers";
import {
  dreturnSelfDamagePerHit,
  skillDreturnIAttack,
  INVIS_SNEAK_MULTIPLIER,
} from "./fearAndSneak";
import { recordMobbingComboProc, resolveHitComboMult } from "./comboMobbing";
import {
  applyWarpOnHitAfterHit,
  applyEscapistAfterProjectileCommence,
} from "./monsterCombatUptime";
import { eventChaseRepositionMs } from "./eventChaseReposition";
import { attackUsesEscapistPort } from "./projectileAttacks";
import { resolveMultiTargetSkillHits } from "./outgoingHitBlockRoll";
import { rollSplashFromProcHits } from "./splashSecondary";
import { applySplashSustainHits } from "./splashSustain";
import { invincibleBlocksHit } from "./targetInvincible";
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

function skillTimelineLabel(ctx: TimelineTickContext, key: string): string {
  return gSkill(ctx.G, key)?.name ?? key;
}

/** Process due skill casts at timeline time t (mutates tickState). */
export function processTimelineSkillCasts(
  t: number,
  tickState: TimelineTickState,
  ctx: TimelineTickContext,
): void {
  const { mpState } = ctx;

  for (const skill of ctx.timedSkills) {
    if (t < (tickState.nextSkillAt[skill.key] ?? 0)) continue;
    if (ctx.playerOutgoingMultAt(t).skillBlockMultiplier <= 0) {
      tickState.nextSkillAt[skill.key] = t + 50;
      continue;
    }

    if ("conditionOnly" in skill && skill.conditionOnly) {
      const castMp = skill.castMp ?? 0;
      if (mpState && castMp > mpState.current) {
        continue;
      }
      if (skill.selfBuff) {
        skill.rollDamage(ctx.skillSource, ctx.target, FORMULATION_SKILL_HIT, ctx.rng);
        const condKey = gSkill(ctx.G, skill.key)?.condition;
        const durationMs = skill.buffDurationMs ?? 0;
        if (condKey && durationMs > 0) {
          const label =
            ctx.G.conditions?.[condKey as keyof typeof ctx.G.conditions]?.name ??
            skill.label ??
            condKey;
          applyTimelineAura(tickState.timelineAuras, condKey, label, "player", t, t + durationMs);
          // Live apply_stats frequency / output while the aura is up (event currentFreq / hit mult).
          const cond = gCondition(ctx.G, condKey);
          const freqG = cond?.frequency;
          if (typeof freqG === "number" && freqG !== 0) {
            tickState.selfBuffFreqAps[condKey] = gFrequencyToAps(freqG);
            tickState.selfBuffFreqUntil[condKey] = Math.max(
              tickState.selfBuffFreqUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const outputG = cond?.output;
          if (typeof outputG === "number" && outputG !== 0) {
            tickState.selfBuffOutputAdd[condKey] = outputG;
            tickState.selfBuffOutputUntil[condKey] = Math.max(
              tickState.selfBuffOutputUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const mpCostG = cond?.mp_cost;
          if (typeof mpCostG === "number" && mpCostG !== 0) {
            tickState.selfBuffMpCostAdd[condKey] = mpCostG;
            tickState.selfBuffMpCostUntil[condKey] = Math.max(
              tickState.selfBuffMpCostUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const courageG = typeof cond?.courage === "number" ? cond.courage : 0;
          const mcourageG = typeof cond?.mcourage === "number" ? cond.mcourage : 0;
          const pcourageG = typeof cond?.pcourage === "number" ? cond.pcourage : 0;
          if (courageG !== 0 || mcourageG !== 0 || pcourageG !== 0) {
            tickState.selfBuffCourageAdd[condKey] = {
              courage: courageG,
              mcourage: mcourageG,
              pcourage: pcourageG,
            };
            tickState.selfBuffCourageUntil[condKey] = Math.max(
              tickState.selfBuffCourageUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const reflectionG = cond?.reflection;
          if (typeof reflectionG === "number" && reflectionG !== 0) {
            tickState.selfBuffReflectionAdd[condKey] = reflectionG;
            tickState.selfBuffReflectionUntil[condKey] = Math.max(
              tickState.selfBuffReflectionUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const armorG = cond?.armor;
          if (typeof armorG === "number" && armorG !== 0) {
            tickState.selfBuffArmorAdd[condKey] = armorG;
            tickState.selfBuffArmorUntil[condKey] = Math.max(
              tickState.selfBuffArmorUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const resistanceG = cond?.resistance;
          if (typeof resistanceG === "number" && resistanceG !== 0) {
            tickState.selfBuffResistanceAdd[condKey] = resistanceG;
            tickState.selfBuffResistanceUntil[condKey] = Math.max(
              tickState.selfBuffResistanceUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
          const evasionG = cond?.evasion;
          if (typeof evasionG === "number" && evasionG !== 0) {
            tickState.selfBuffEvasionAdd[condKey] = evasionG;
            tickState.selfBuffEvasionUntil[condKey] = Math.max(
              tickState.selfBuffEvasionUntil[condKey] ?? 0,
              t + durationMs,
            );
          }
        }
        pushTimelineEvent(tickState.timelineEvents, {
          tMs: t,
          kind: "skill",
          key: skill.key,
          label: skillTimelineLabel(ctx, skill.key),
          damage: 0,
        });
        tickState.nextSkillAt[skill.key] = t + skill.cooldownMs;
        continue;
      }
      if (skill.selfHeal) {
        skill.rollDamage(ctx.skillSource, ctx.target, FORMULATION_SKILL_HIT, ctx.rng);
        let heal = skill.healPerCast ?? 0;
        if (heal > 0 && ctx.playerOutgoingEvent?.isPoisonedAt(t)) {
          heal = Math.round(heal * poisonedHealMultiplier(ctx.G));
        }
        if (heal > 0) {
          applyPlayerHpDelta(tickState, heal);
          tickState.sustainHp += heal;
          const label = skill.label ?? skill.key;
          applyTimelineAura(
            tickState.timelineAuras,
            `skill:${skill.key}`,
            label,
            "player",
            t,
            t + Math.min(skill.cooldownMs, 500),
          );
        }
        pushTimelineEvent(tickState.timelineEvents, {
          tMs: t,
          kind: "skill",
          key: skill.key,
          label: skillTimelineLabel(ctx, skill.key),
          damage: heal,
        });
        tickState.nextSkillAt[skill.key] = t + skill.cooldownMs;
        continue;
      }
      const hpBeforeUtility = tickState.remainingHp;
      skill.rollDamage(ctx.skillSource, ctx.target, FORMULATION_SKILL_HIT, ctx.rng);
      const procTarget = targetAtHp(ctx.target, hpBeforeUtility);
      recordSkillConditionProc(
        ctx.G,
        skill.key,
        0,
        procTarget,
        tickState.debuffProcCounts,
        "utility",
        ctx.onTargetCondition,
      );
      pushTimelineEvent(tickState.timelineEvents, {
        tMs: t,
        kind: "skill",
        key: skill.key,
        label: skillTimelineLabel(ctx, skill.key),
        damage: 0,
      });
      tickState.nextSkillAt[skill.key] = t + skill.cooldownMs;
      continue;
    }

    const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
    if (mpState && castMp > 0 && castMp > mpState.current) {
      continue;
    }
    const mpBeforeSkillCast = mpState?.current;
    const skillDamageType = gSkill(ctx.G, skill.key)?.damage_type;
    const procComboMult = resolveHitComboMult(
      ctx,
      tickState,
      t,
      Boolean(skill.procs && (ctx.dynamicMobbingCombo || ctx.comboMult !== 1)),
    );
    const liveAttackMult = skillCommenceOverwritesAttack(ctx.G, skill.key)
      ? 1
      : ctx.killBuffEvent.outputMult(t) *
        ctx.selfBuffOutputMultAt(t) *
        ctx.selfBuffFearScaleAt(t) *
        ctx.playerOutgoingMultAt(t).attackMultiplier;
    const skillCommenceAttack = ctx.attackBeforeMitigationBase * procComboMult * liveAttackMult;
    let rogueStackBonus = 0;
    if (ctx.options?.classKey === "rogue" && !ctx.oneHp) {
      const expired = t >= tickState.rogueStackUntil;
      const nextIndex = (expired ? 0 : tickState.rogueHitIndex) + 1;
      rogueStackBonus = Math.min(rogueStackMaxFromG(ctx.G), nextIndex);
    }
    const castSwap = ctx.skillCastSwaps?.[skill.key];
    const activeSkillSource = castSwap?.source ?? ctx.skillSource;
    if (castSwap) {
      applyTimelineAura(
        tickState.timelineAuras,
        "weapon_swap",
        `Swap: ${castSwap.label}`,
        "player",
        t,
        t + 300,
      );
    }
    let dmg = skill.rollDamage(
      activeSkillSource,
      ctx.target,
      {
        kind: "event",
        comboMult: procComboMult,
        ampMult: ctx.targetAmpMultAt(t),
        rogueStackBonus,
      },
      ctx.rng,
    );
    const hitsPerCast = skillHitsPerCast(ctx.G, skill.key, ctx.splashTargetCount);
    const channelMp = channelMpForSkillCast(skill.key, mpBeforeSkillCast ?? mpState?.current ?? 0);
    // Reflection early-return uses pre-combo commence; live output/fear match calculate_player_stats.
    const commencePerTarget = skillReflectionCommenceAttack(
      ctx.G,
      skill.key,
      ctx.attackBeforeMitigationBase * liveAttackMult,
      activeSkillSource.attack,
      { channelMp, splashTargetCount: ctx.splashTargetCount },
    );
    const hitOutcome = resolveMultiTargetSkillHits(
      ctx,
      skillDamageType,
      hitsPerCast,
      commencePerTarget,
    );
    const { landedHits, reflectionSelfDamageTotal } = hitOutcome;
    tickState.reflectionSelfDamageTotal += reflectionSelfDamageTotal;
    if (reflectionSelfDamageTotal > 0) {
      applyPlayerHpDelta(tickState, -reflectionSelfDamageTotal);
    }
    if (landedHits === 0) {
      dmg = 0;
    } else if (landedHits < hitsPerCast) {
      dmg = (dmg * landedHits) / hitsPerCast;
    }
    // Server complete_attack purify: strip target.s then +400 per condition (before variance).
    if (landedHits > 0 && skill.key === "purify") {
      const strip = applyLivePurifyStrip(
        ctx.G,
        tickState,
        t,
        ctx.purifyStripTrackedAt ?? (() => ({ keys: [], count: 0 })),
      );
      const manual = ctx.options?.targetStripConditionCount ?? 0;
      const stripBonus = (strip.count + manual) * 400;
      if (stripBonus > 0) {
        dmg += (stripBonus * landedHits) / hitsPerCast;
      }
    }
    if (landedHits > 0) {
      if (skillDamageType === "physical") {
        tickState.physicalSkillHits += landedHits;
        const skillIAttack = skillDreturnIAttack(
          ctx.G,
          skill.key,
          skillCommenceAttack,
          activeSkillSource.attack,
        );
        const dreturnHit =
          dreturnSelfDamagePerHit(ctx.source, ctx.target, skillIAttack) * landedHits;
        tickState.dreturnSelfDamageTotal += dreturnHit;
        if (dreturnHit > 0) {
          applyPlayerHpDelta(tickState, -dreturnHit);
        }
      } else if (skillDamageType === "magical") {
        tickState.magicalSkillHits += landedHits;
      }
    }
    if (invincibleBlocksHit(ctx.target, skillDamageType)) {
      dmg = 0;
    }
    if (mpState && castMp > 0 && mpBeforeSkillCast != null) {
      const baseline = Math.max(0, mpBeforeSkillCast - castMp);
      tickState.restoreMpSkillTotal += Math.max(0, mpState.current - baseline);
    }
    if (rogueStackBonus > 0 && dmg > 0) {
      const stacked = applyRogueStackHit({
        rogueHitIndex: tickState.rogueHitIndex,
        rogueStackUntil: tickState.rogueStackUntil,
        tMs: t,
        stackMax: rogueStackMaxFromG(ctx.G),
      });
      tickState.rogueHitIndex = stacked.rogueHitIndex;
      tickState.rogueStackUntil = stacked.rogueStackUntil;
      tickState.rogueStackBonusDamage += rogueStackBonus * ctx.hitMult;
      const stackLabel = `${ctx.G.conditions?.stack?.name ?? "Pure Damage"} ×${stacked.bonus}`;
      applyTimelineAura(
        tickState.timelineAuras,
        "stack",
        stackLabel,
        "target",
        t,
        stacked.rogueStackUntil,
      );
      ctx.onTargetCondition("stack", stacked.rogueStackUntil - t);
    }
    const hpBeforeSkill = tickState.remainingHp;
    if (dmg > 0 && skill.capDealtDamage) {
      dmg = skill.capDealtDamage(dmg, { remainingHp: tickState.remainingHp, oneHp: ctx.oneHp });
    }
    // liveAttackMult already applied to risk commence; apply once to dealt damage.
    if (liveAttackMult !== 1) dmg *= liveAttackMult;
    if (dmg > 0 && skill.procs && procComboMult !== 1) {
      recordMobbingComboProc(tickState, ctx.dynamicMobbingCombo, procComboMult);
    }
    const skillEscapist = attackUsesEscapistPort(ctx.G, ctx.escapistContext ?? {}, skill.key);
    if (skillEscapist && dmg > 0) {
      dmg = 0;
      tickState.escapistAvoidCount += 1;
    }
    // Server: s.invis → attack ×1.25; multi-target skills set halt so resend skips and
    // every commence in the cast keeps the sneak attack (cleave/shadowstrike/3shot/…).
    if (ctx.sneakCooldownMs > 0 && t >= tickState.nextSneakAt && dmg > 0) {
      tickState.sneakBonusDamage += dmg * (INVIS_SNEAK_MULTIPLIER - 1);
      dmg *= INVIS_SNEAK_MULTIPLIER;
      tickState.nextSneakAt = t + ctx.sneakCooldownMs;
    }
    if (dmg > 0) {
      tickState.remainingHp = skill.capDealtDamage
        ? Math.max(1, tickState.remainingHp - dmg)
        : Math.max(0, tickState.remainingHp - dmg);
      applyWarpOnHitAfterHit({
        warpChance: ctx.warpOnHitChance ?? 0,
        hitDamage: dmg,
        hpBefore: hpBeforeSkill,
        tickState,
        rng: ctx.rng,
        disabled: ctx.monsterDisabledAt?.(t),
        repositionMs: chaseRepositionAt(ctx, tickState, t),
      });
    }
    tickState.abilityDamage += dmg;
    tickState.abilityTotals[`skill:${skill.key}`] =
      (tickState.abilityTotals[`skill:${skill.key}`] ?? 0) + dmg;
    pushTimelineEvent(tickState.timelineEvents, {
      tMs: t,
      kind: "skill",
      key: skill.key,
      label: skillTimelineLabel(ctx, skill.key),
      damage: dmg,
    });
    tickState.nextSkillAt[skill.key] = t + skill.cooldownMs;
    applyEscapistAfterProjectileCommence({
      escapistActive: skillEscapist,
      tickState,
      repositionMs: chaseRepositionAt(ctx, tickState, t),
    });

    const { throwItemKey } = skill as SlotTimedSkill;
    if (throwItemKey === "essenceoffire" && !ctx.target.immune) {
      tickState.fixedDots = applyFixedConditionDot(tickState.fixedDots, ctx.G, "eburn");
    }
    if (throwItemKey === "essenceoflife" && !ctx.target.immune) {
      tickState.fixedDots = applyFixedConditionDot(tickState.fixedDots, ctx.G, "eheal");
    }

    const mpGain = skill.killMpGain?.(dmg, hpBeforeSkill) ?? null;
    if (mpGain != null) {
      tickState.skillKillMpTotal += mpGain;
      applySkillKillMpGain(mpGain, mpState);
    }

    ctx.killBuffEvent.onSkillHit(skill.key, dmg, hpBeforeSkill, t);

    if (dmg > 0 && skill.procs) {
      const splashRoll = rollSplashFromProcHits({
        primaryHitPerTarget: landedHits > 0 ? dmg / landedHits : dmg,
        landedHits,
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
      const sustain = onHitSustain(ctx.source, dmg, hpBeforeSkill, tickState.targetMpRemaining);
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
    }

    if (dmg > 0) {
      const procTarget = targetAtHp(ctx.target, hpBeforeSkill);
      recordSkillConditionProc(
        ctx.G,
        skill.key,
        dmg,
        procTarget,
        tickState.debuffProcCounts,
        "onHit",
        ctx.onTargetCondition,
      );
      const impactMatches =
        ctx.impactSwap &&
        (ctx.impactSwap.scope === "all" ||
          ctx.impactSwap.scope === "skills" ||
          skill.key === ctx.impactSwap.scope ||
          skill.key === `skill:${ctx.impactSwap.scope}`);
      const castMit = castSwap
        ? mitigationMultiplier(castSwap.source, ctx.target)
        : ctx.mitigationMult;
      if (impactMatches && dmg > 0 && castMit > 0) {
        const impactMit = mitigationMultiplier(
          {
            ...activeSkillSource,
            apiercing: ctx.impactSwap!.source.apiercing,
            rpiercing: ctx.impactSwap!.source.rpiercing,
          },
          ctx.target,
        );
        dmg = (dmg * impactMit) / castMit;
      }
      const baseSkillAbilities = castSwap?.abilities ?? ctx.abilities;
      const impactAbilities =
        impactMatches && ctx.impactSwap!.abilities.sugarrush
          ? { ...baseSkillAbilities, sugarrush: ctx.impactSwap!.abilities.sugarrush }
          : baseSkillAbilities;
      if (skill.procs) {
        const procOutcome = applyTimelineOnHitProcs({
          hitDamage: dmg,
          t,
          procTarget,
          burns: tickState.burns,
          burnAbility: ctx.burnAbility,
          G: ctx.G,
          source: activeSkillSource,
          abilities: impactAbilities,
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
          if (t >= tickState.sugarrushUntil) {
            tickState.sugarrushStartedAt = t;
          }
          const label = ctx.G.conditions?.sugarrush?.name ?? "Sugar Rush";
          applyTimelineAura(
            tickState.timelineAuras,
            "sugarrush",
            label,
            "player",
            t,
            procOutcome.sugarrushUntil,
          );
          if (ctx.sugarrushSwap) {
            applyTimelineAura(
              tickState.timelineAuras,
              "weapon_swap",
              `Swap: ${ctx.sugarrushSwap.label}`,
              "player",
              t + ctx.sugarrushSwap.swapDelayMs,
              procOutcome.sugarrushUntil,
            );
          }
        }
        tickState.sugarrushUntil = procOutcome.sugarrushUntil;
      }
      ctx.playerOutgoingEvent?.onProcHit(t, Boolean(skill.procs));
    }
  }
}
