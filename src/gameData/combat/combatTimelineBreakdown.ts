import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashHitStats } from "./abilityProc";
import { mobPackSizeFromOptions } from "./comboMobbing";
import { allocateSplashLines } from "./splashSecondary";
import { withEventDebuffProcCounts } from "./combatTimelineHitProcs";
import type { CombatTimelineSimResult, CombatTimelineSimScalars } from "./combatTimelineSimResult";
import { finalizeTimelineAuras } from "./combatTimelineEvents";
import {
  collectGearAbilities,
  collectUnsimulatedOnHitEffects,
  gearProcDebuffLines,
} from "./estimateAbilityDps";
import { buildEventSimOverlayLines, mergeEventAbilityLines } from "./eventSimOverlayLines";
import type { HitDamageTarget } from "./estimateHitDamage";
import { buildOutgoingCombatRiskLines } from "./outgoingCombatRiskLines";
import { outgoingReflectionReturn } from "./outgoingPlayerReflection";
import { stunDebuffLine } from "./hitModifiers";
import { playerDreturnReturnDps } from "./fearAndSneak";
import { conditionDebuffLine, playerPoisonedFrequencyMultiplier } from "./gConditions";
import { gSkill } from "./gIndexTypes";
import {
  collectSkippedMonsterAbilityEffects,
  estimateSecondsToKill,
} from "./monsterAbilityIncoming";
import { SERVER_DEGEN_DAMAGE, mergeMonsterAbilities } from "./serverCombatOverrides";
import { potionSustainLines } from "./potionsAndElixirs";
import { mentalburstSustainLine } from "./skillSustain";
import { poisonousBuffUptimeFromSimOptions } from "./classBuffDps";
import { collectRotationDebuffLines, dedupeDebuffLines } from "./targetDebuffs";
import { collapseInvincibleBreakdown } from "./targetInvincible";
import { buildSplashBreakdown } from "./totalDpsSplash";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

type DegenerateTimelineBreakdownInput = {
  G: CustomGData;
  source: CombatEntity;
  target: HitDamageTarget;
  gear: { [slot in SlotType]?: ItemInfo };
  options?: TotalDpsOptions;
  abilities: ReturnType<typeof collectGearAbilities>;
  scalars: CombatTimelineSimScalars;
};

/** Breakdown when frequency, hit damage, or duration cannot run the event loop. */
export function buildDegenerateTimelineBreakdown(
  input: DegenerateTimelineBreakdownInput,
): DpsBreakdown {
  const { G, source, target, gear, options, abilities, scalars } = input;
  const { durationMs, scaledBaseHit, mitigationMult, attackFreq } = scalars;
  const splash = buildSplashBreakdown(source, target, gear, G, options, attackFreq, scaledBaseHit);
  const poisonousBuffUptime = poisonousBuffUptimeFromSimOptions(
    G,
    options,
    Boolean(options?.useSkillRotation),
  );
  const debuffLines = gearProcDebuffLines(source, target, abilities, {
    simDurationMs: durationMs,
    G,
    mapKey: options?.mapKey,
    hitDamage: scaledBaseHit,
    poisonousBuffUptime,
  });
  return {
    hitDamage: scaledBaseHit,
    mitigationMult,
    autoAttackDps: 0,
    abilityDps: 0,
    splashDps: splash.splashDps,
    splashLines: splash.splashLines,
    debuffLines: debuffLines.length > 0 ? debuffLines : undefined,
    totalDps: 0,
    hitsToKill: null,
    unsimulatedEffects: splash.unsimulatedEffects,
    simDurationMs: durationMs,
    simIterations: 0,
  };
}

/** Assemble DpsBreakdown from event timeline tick totals. */
export function buildCombatTimelineBreakdown(sim: CombatTimelineSimResult): DpsBreakdown {
  const {
    G,
    source,
    target,
    combatTarget,
    gear,
    options,
    abilities,
    scalars,
    totals,
    tickState,
    potionConfig,
    playerOutgoingEvent,
    targetIncDmgAmp,
    chargeBuffEvent,
    killBuffEvent,
    chaseUptime,
    tickCtx,
  } = sim;
  const {
    durationMs,
    scaledBaseHit,
    mitigationMult,
    attackFreq,
    comboMult,
    attackMultiplier,
    fearMult,
    baseHit,
    splashIntensities,
    splashTargetCount,
    restoreMpAttr0,
    autoSwing,
    fearInfo,
    classBaseOutput,
    sneakMult,
    reflectionRiskHit,
    attackBeforeMitigation,
    dreturnHitFrequency,
    reflectionHitFrequency,
    riskSkillLines,
  } = scalars;
  const {
    potionHpTotal,
    monsterHealTotal,
    monsterDegenTotal,
    goldStolenTotal,
    chargeBuffFreqIntegral,
  } = totals;
  const { attackBeforeMitigationBase } = tickCtx;

  // Fight-window seconds: DPS / risk / sustain are contribution over the full sim length
  // (WowSims-style). Damage only accrues while alive, so early rip understates these rates.
  const fightSeconds = Math.max(durationMs / 1000, 1e-9);
  // Alive seconds: TTK uses damage rate while the hero was still fighting.
  const activeMs =
    tickState.deathAtMs != null ? Math.min(tickState.deathAtMs, durationMs) : durationMs;
  const activeSeconds = Math.max(activeMs / 1000, 1e-9);
  const seconds = fightSeconds;
  const {
    autoDamage,
    abilityDamage,
    splashDamage,
    hits,
    sustainHp,
    manastealMpTotal,
    skillKillMpTotal,
    restoreMpAutoTotal,
    restoreMpSkillTotal,
    sneakBonusDamage,
    rogueStackBonusDamage,
    goldSpentTotal,
    abilityTotals,
    debuffProcCounts,
    physicalSkillHits,
    magicalSkillHits,
    mobbingComboMultSum,
    mobbingComboProcCount,
    warpOnHitCount,
    warpOnHitDowntimeMs,
    escapistCount,
    escapistDowntimeMs,
    escapistAvoidCount,
  } = tickState;
  const avgMobbingComboMult =
    mobbingComboProcCount > 0 ? mobbingComboMultSum / mobbingComboProcCount : 1;

  const autoAttackDps = autoDamage / seconds;
  const abilityDps = abilityDamage / seconds;
  const splashDps = splashDamage / seconds;

  const abilityLines = Object.entries(abilityTotals).map(([key, total]) => {
    const skillKey = key.startsWith("skill:") ? key.slice("skill:".length) : null;
    const skillName = skillKey ? gSkill(G, skillKey)?.name ?? skillKey : key;
    const isHeal = key === "eheal" || key.startsWith("monster:");
    return {
      key,
      label: skillName,
      dps: isHeal ? -(total / seconds) : total / seconds,
      detail:
        key === "burn"
          ? "Event sim DoT ticks"
          : key === "eburn"
          ? "Event sim eburn DoT ticks"
          : key === "eheal"
          ? "Event sim eheal HoT (heals target)"
          : key === "monster:lifesteal"
          ? "Event sim monster lifesteal on auto"
          : key.startsWith("monster:")
          ? "Event sim monster self-heal"
          : skillKey
          ? "Event sim skill cast"
          : "Event sim proc rolls",
    };
  });

  const poisonousBuffUptime = poisonousBuffUptimeFromSimOptions(
    G,
    options,
    Boolean(options?.useSkillRotation),
  );
  const staticDebuffs = gearProcDebuffLines(source, target, abilities, {
    simDurationMs: durationMs,
    G,
    mapKey: options?.mapKey,
    hitDamage: scaledBaseHit,
    poisonousBuffUptime,
  });
  const skillLinesForDebuffs = Object.keys(abilityTotals)
    .filter((key) => key.startsWith("skill:"))
    .map((key) => ({ key }));
  const rotationDebuffs = collectRotationDebuffLines(
    G,
    source,
    options,
    skillLinesForDebuffs,
    stunDebuffLine,
  );
  // `poisonous` = player buff uptime (rotation); `poisoned` = target proc rate (gear + pcoat).
  const debuffLines = [
    ...withEventDebuffProcCounts(rotationDebuffs, debuffProcCounts),
    ...withEventDebuffProcCounts(staticDebuffs, debuffProcCounts),
  ];
  if (potionConfig.poisoned) {
    debuffLines.push(
      conditionDebuffLine(
        G,
        "poisoned",
        `player debuff · ${(playerPoisonedFrequencyMultiplier(G, true) * 100).toFixed(
          0,
        )}% attack speed`,
      ),
    );
  }
  if (options?.playerAuraDebuffLines?.length) {
    debuffLines.push(...options.playerAuraDebuffLines);
  }
  if (playerOutgoingEvent) {
    debuffLines.push(...playerOutgoingEvent.debuffLines(G));
  }
  debuffLines.push(...targetIncDmgAmp.debuffLines(G));
  if (chaseUptime.debuffLines.length > 0) {
    debuffLines.push(...chaseUptime.debuffLines);
  }

  const mergedDebuffLines = dedupeDebuffLines(debuffLines);

  const sustainLines: DpsBreakdown["sustainLines"] = [];
  const lifestealHp = sustainHp - potionHpTotal;
  if (lifestealHp > 0) {
    sustainLines.push({
      key: "lifesteal",
      label: "Lifesteal",
      perSecond: lifestealHp / seconds,
      detail: `${source.lifesteal ?? 0}% · event sim`,
    });
  }
  if (manastealMpTotal > 0) {
    sustainLines.push({
      key: "manasteal",
      label: "Manasteal",
      perSecond: manastealMpTotal / seconds,
      detail: `${source.manasteal ?? 0}% · event sim`,
    });
  }
  if (skillKillMpTotal > 0) {
    sustainLines.push(
      mentalburstSustainLine({
        mpPerSecond: skillKillMpTotal / seconds,
        mpTotal: skillKillMpTotal,
        mode: "event",
      }),
    );
  }
  if (restoreMpAutoTotal + restoreMpSkillTotal > 0) {
    sustainLines.push({
      key: "ability-restore_mp",
      label: "Restore MP",
      perSecond: (restoreMpAutoTotal + restoreMpSkillTotal) / seconds,
      detail: `${restoreMpAttr0}% proc on MP cost (autos + skills) · event sim`,
    });
  }
  for (const line of potionSustainLines(G, potionConfig)) {
    sustainLines.push(line);
  }
  const monsterDegenDps = monsterDegenTotal / seconds;
  if (monsterDegenDps > 0) {
    sustainLines.push({
      key: "monster:degen",
      label: "Degen",
      perSecond: monsterDegenDps,
      detail: `${SERVER_DEGEN_DAMAGE} self-damage · event sim`,
    });
  }

  const avgPrimaryHit = hits > 0 ? autoDamage / hits : scaledBaseHit;
  const eventSplashStats = collectSplashHitStats(source, target, splashIntensities, avgPrimaryHit);
  const splashLines =
    splashDps > 0
      ? allocateSplashLines(
          splashDps,
          eventSplashStats,
          ` · ${splashTargetCount} nearby · ${hits} primary hits`,
        )
      : undefined;

  let hitsToKill: number | null = null;
  // Prefer measured average primary hit so miss/mitigation from the event run are reflected.
  if (target.hp != null && target.hp > 0 && avgPrimaryHit > 0) {
    hitsToKill = Math.ceil(target.hp / avgPrimaryHit);
  }

  const onHitUnsimulated =
    splashTargetCount <= 0
      ? collectUnsimulatedOnHitEffects(
          gear,
          G,
          options?.classKey,
          source.damage_type,
          0,
          options?.assumeChargeBuffs,
          options?.useSkillRotation,
        )
      : undefined;
  const eventUnsimulated = [
    ...(onHitUnsimulated ?? []),
    ...collectSkippedMonsterAbilityEffects(
      G,
      mergeMonsterAbilities(options?.targetMonsterKey, options?.monsterAbilities),
    ),
    ...chaseUptime.unsimulatedEffects,
  ];

  const measuredHitFreq = seconds > 0 && hits > 0 ? hits / seconds : attackFreq;
  const autoReflectionHits = source.damage_type === "magical" ? hits : 0;
  const measuredReflectionFreq =
    seconds > 0 && autoReflectionHits + magicalSkillHits > 0
      ? (autoReflectionHits + magicalSkillHits) / seconds
      : reflectionHitFrequency;
  const measuredDreturnFreq =
    seconds > 0 && hits + physicalSkillHits > 0
      ? (hits + physicalSkillHits) / seconds
      : dreturnHitFrequency;
  const combatRiskLines = buildOutgoingCombatRiskLines(source, combatTarget, {
    hitDamageBeforeReflection: reflectionRiskHit,
    attackBeforeMitigation,
    preComboAttackBeforeMitigation: attackBeforeMitigationBase,
    hitFrequency: measuredHitFreq,
    reflectionHitFrequency: measuredReflectionFreq,
    dreturnHitFrequency: measuredDreturnFreq,
    G,
    skillLines: riskSkillLines,
    splashTargetCount,
    autoHitFrequency: seconds > 0 && hits > 0 ? hits / seconds : attackFreq,
    measuredDreturnPerSecond:
      seconds > 0 && tickState.dreturnSelfDamageTotal > 0
        ? tickState.dreturnSelfDamageTotal / seconds
        : undefined,
    measuredReflectionPerSecond:
      seconds > 0 && tickState.reflectionSelfDamageTotal > 0
        ? tickState.reflectionSelfDamageTotal / seconds
        : undefined,
    playerMp: options?.playerMp,
  });
  const goldRiskLines =
    goldSpentTotal > 0 || goldStolenTotal > 0
      ? [
          {
            key: "gold",
            label: "Gold cost",
            perSecond: (goldSpentTotal + goldStolenTotal) / seconds,
            detail:
              goldStolenTotal > 0
                ? `~${goldSpentTotal.toFixed(0)} spent + ~${goldStolenTotal.toFixed(
                    0,
                  )} stolen / ${seconds.toFixed(0)}s (event sim)`
                : `~${goldSpentTotal.toFixed(0)} gold / ${seconds.toFixed(0)}s (event sim)`,
          },
        ]
      : [];
  const eventRiskLines =
    combatRiskLines.length + goldRiskLines.length > 0
      ? [...combatRiskLines, ...goldRiskLines]
      : undefined;

  const eventSkillMult = options?.playerMonsterAbilitySkillMultiplier ?? 1;
  const eventFreqMult = options?.playerMonsterAbilityFrequencyMultiplier ?? 1;
  const scaledEventAbilityDps = abilityDps * eventSkillMult;
  const scaledEventSplashDps = splashDps * eventSkillMult;
  const scaledEventAutoDps = autoAttackDps * eventFreqMult;

  const eventReflectReturn = outgoingReflectionReturn(source, combatTarget, G, gear, options);
  const eventReflectDps = eventReflectReturn?.dps ?? 0;
  const eventDreturnReturn = playerDreturnReturnDps({ dreturn: source.dreturn }, combatTarget);
  const eventDreturnDps = eventDreturnReturn?.dps ?? 0;
  const buffDisplayHit =
    hits > 0 ? autoDamage / hits / comboMult / attackMultiplier / fearMult : baseHit;
  let eventAbilityLines = mergeEventAbilityLines(
    abilityLines,
    buildEventSimOverlayLines({
      G,
      comboMult,
      comboStacks: options?.comboStacks ?? 1,
      fearMult,
      fearInfo,
      autoSwing,
      baseHit,
      options,
      classBaseOutput,
      autoDamage,
      hits,
      seconds,
      buffDisplayHit,
      killBuffEvent,
      durationMs,
      scaledBaseHit,
      sneakBonusDamage,
      rogueStackBonusDamage,
      sneakMult,
      eventReflectReturn,
      eventDreturnReturn,
      dynamicMobbingCombo: tickCtx.dynamicMobbingCombo,
      avgMobbingComboMult,
      mobbingComboProcCount,
      mobPackSize: mobPackSizeFromOptions(options),
    }),
  );
  if (warpOnHitCount > 0) {
    eventAbilityLines = [
      ...eventAbilityLines,
      {
        key: "mability:warp_on_hit",
        label: "Warp on hit",
        dps: 0,
        detail: `${warpOnHitCount} warps · ${(warpOnHitDowntimeMs / 1000).toFixed(
          1,
        )}s chase downtime (event sim)`,
      },
    ];
  }
  if (escapistCount > 0) {
    eventAbilityLines = [
      ...eventAbilityLines,
      {
        key: "monster:escapist",
        label: "Escapist",
        dps: 0,
        detail: `${escapistCount} ports · ${escapistAvoidCount} avoided · ${(
          escapistDowntimeMs / 1000
        ).toFixed(1)}s chase downtime (event sim)`,
      },
    ];
  }
  if (chargeBuffEvent) {
    const chargeLines = chargeBuffEvent.buffLines(G);
    if (chargeLines.length > 0) {
      const measuredChargeFreqBonus = chargeBuffFreqIntegral / seconds;
      eventAbilityLines = [
        ...chargeLines.map((line) => ({
          key: line.key,
          label: line.label,
          dps: buffDisplayHit * measuredChargeFreqBonus,
          detail: `${line.detail} · ~${(measuredChargeFreqBonus * 100).toFixed(0)} avg freq bonus`,
        })),
        ...eventAbilityLines,
      ];
    }
  }
  const eventReturnDps = eventReflectDps + eventDreturnDps;
  const monsterHealDps = monsterHealTotal / seconds;
  const offensiveDps =
    scaledEventAutoDps + scaledEventAbilityDps + scaledEventSplashDps + eventReturnDps;
  const totalDps = offensiveDps - monsterHealDps + monsterDegenDps;
  // Scale fight-window rates back to alive-window rates for TTK (damage only accrues while alive).
  const aliveScale = fightSeconds / activeSeconds;
  const secondsToKill = estimateSecondsToKill(
    target.hp,
    offensiveDps * aliveScale,
    monsterHealDps * aliveScale,
    monsterDegenDps * aliveScale,
  );
  const secondsToDeath = tickState.deathAtMs != null ? tickState.deathAtMs / 1000 : null;
  const auraEndMs =
    tickState.deathAtMs != null ? Math.min(tickState.deathAtMs, durationMs) : durationMs;

  return collapseInvincibleBreakdown(G, target, {
    hitDamage: scaledBaseHit,
    mitigationMult,
    autoAttackDps: scaledEventAutoDps,
    abilityDps: scaledEventAbilityDps + eventReturnDps,
    abilityLines: eventAbilityLines.length > 0 ? eventAbilityLines : undefined,
    splashDps: scaledEventSplashDps > 0 ? scaledEventSplashDps : undefined,
    splashLines,
    debuffLines: mergedDebuffLines.length > 0 ? mergedDebuffLines : undefined,
    sustainLines: sustainLines.length > 0 ? sustainLines : undefined,
    riskLines: eventRiskLines,
    totalDps,
    monsterHealPerSecond: monsterHealDps > 0 ? monsterHealDps : undefined,
    hitsToKill,
    secondsToKill,
    secondsToDeath,
    unsimulatedEffects: eventUnsimulated.length ? eventUnsimulated : undefined,
    simDurationMs: durationMs,
    simIterations: hits,
    timelineLog: {
      durationMs,
      casts: tickState.timelineEvents.slice(),
      auras: finalizeTimelineAuras(tickState.timelineAuras, auraEndMs),
      resources: [
        ...(tickState.timelinePlayerHpMax > 0 && tickState.timelinePlayerHpSamples.length > 0
          ? [
              {
                key: "player_hp",
                label: "Player HP",
                max: tickState.timelinePlayerHpMax,
                samples: tickState.timelinePlayerHpSamples.slice(),
              },
            ]
          : []),
        ...(tickState.timelineMpMax > 0 && tickState.timelineMpSamples.length > 0
          ? [
              {
                key: "mp",
                label: "MP",
                max: tickState.timelineMpMax,
                samples: tickState.timelineMpSamples.slice(),
              },
            ]
          : []),
        ...(tickState.timelineTargetHpMax > 0 && tickState.timelineTargetHpSamples.length > 0
          ? [
              {
                key: "hp",
                label: "Target HP",
                max: tickState.timelineTargetHpMax,
                samples: tickState.timelineTargetHpSamples.slice(),
              },
            ]
          : []),
      ],
    },
    timelineEvents:
      tickState.timelineEvents.length > 0 ? tickState.timelineEvents.slice() : undefined,
  });
}
