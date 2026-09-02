import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashHitStats } from "./abilityProc";
import { mobPackSizeFromOptions } from "./comboMobbing";
import { allocateSplashLines } from "./splashSecondary";
import { withEventDebuffProcCounts } from "./combatTimelineHitProcs";
import type { CombatTimelineSimResult, CombatTimelineSimScalars } from "./combatTimelineSimResult";
import {
  collectGearAbilities,
  collectUnsimulatedOnHitEffects,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import { buildEventSimOverlayLines, mergeEventAbilityLines } from "./eventSimOverlayLines";
import type { HitDamageTarget } from "./estimateHitDamage";
import { buildOutgoingCombatRiskLines } from "./outgoingCombatRiskLines";
import { playerReflectionReturnDps, stunDebuffLine } from "./hitModifiers";
import { playerDreturnReturnDps } from "./fearAndSneak";
import { conditionDebuffLine, playerPoisonedFrequencyMultiplier } from "./gConditions";
import { gSkill } from "./gIndexTypes";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { collectSkippedMonsterAbilityEffects } from "./monsterAbilityIncoming";
import {
  collectEscapistTargetEffects,
  resolveMonsterChaseUptime,
  warpOnHitAbilityLine,
  warpOnHitChance,
} from "./monsterCombatUptime";
import { mergeMonsterAbilities } from "./serverCombatOverrides";
import { resolveOutgoingPlayerReflection } from "./outgoingPlayerReflection";
import { potionSustainLines } from "./potionsAndElixirs";
import { mentalburstSustainLine } from "./skillSustain";
import { collectRotationDebuffLines } from "./targetDebuffs";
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
  const { debuffLines } = estimateAbilityDps(source, target, abilities, {
    simDurationMs: durationMs,
    G,
    mapProc: mapProcMultipliers(G, options?.mapKey),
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
  const { potionHpTotal, monsterHealTotal, goldStolenTotal, chargeBuffFreqIntegral } = totals;

  const seconds = durationMs / 1000;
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
  } = tickState;
  const avgMobbingComboMult =
    mobbingComboProcCount > 0 ? mobbingComboMultSum / mobbingComboProcCount : 1;

  const autoAttackDps = autoDamage / seconds;
  const abilityDps = abilityDamage / seconds;
  const splashDps = splashDamage / seconds;

  const abilityLines = Object.entries(abilityTotals).map(([key, total]) => {
    const skillKey = key.startsWith("skill:") ? key.slice("skill:".length) : null;
    const skillName = skillKey ? gSkill(G, skillKey)?.name ?? skillKey : key;
    return {
      key,
      label: skillName,
      dps: key === "eheal" ? -(total / seconds) : total / seconds,
      detail:
        key === "burn"
          ? "Event sim DoT ticks"
          : key === "eburn"
          ? "Event sim eburn DoT ticks"
          : key === "eheal"
          ? "Event sim eheal HoT (heals target)"
          : skillKey
          ? "Event sim skill cast"
          : "Event sim proc rolls",
    };
  });

  const { debuffLines: staticDebuffs } = estimateAbilityDps(source, target, abilities, {
    simDurationMs: durationMs,
    G,
    mapProc: mapProcMultipliers(G, options?.mapKey),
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
  const chaseDebuffs = resolveMonsterChaseUptime({
    G,
    targetMonsterKey: options?.targetMonsterKey,
    monsterAbilities: options?.monsterAbilities,
    classKey: options?.classKey,
    gear,
    konamiSkin: options?.konamiSkin,
    assumeFieldgenDampening: options?.assumeFieldgenDampening,
  }).debuffLines;
  if (chaseDebuffs.length > 0) {
    debuffLines.push(...chaseDebuffs);
  }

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
  if (target.hp != null && target.hp > 0 && scaledBaseHit > 0) {
    hitsToKill = Math.ceil(target.hp / scaledBaseHit);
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
    ...collectSkippedMonsterAbilityEffects(G, options?.monsterAbilities),
    ...collectEscapistTargetEffects(G, {
      targetMonsterKey: options?.targetMonsterKey,
      classKey: options?.classKey,
      gear,
      konamiSkin: options?.konamiSkin,
      assumeFieldgenDampening: options?.assumeFieldgenDampening,
    }),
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

  const eventReflectReflection = resolveOutgoingPlayerReflection(source, G, gear, options);
  const eventReflectReturn = playerReflectionReturnDps(
    { reflection: eventReflectReflection, rpiercing: source.rpiercing },
    combatTarget,
  );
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
    const warpChance = warpOnHitChance(
      mergeMonsterAbilities(options?.targetMonsterKey, options?.monsterAbilities),
    );
    const warpLine = warpOnHitAbilityLine(warpChance, 1);
    if (warpLine) {
      eventAbilityLines = [
        ...eventAbilityLines,
        {
          ...warpLine,
          detail: `${warpOnHitCount} warps · ${(warpOnHitDowntimeMs / 1000).toFixed(
            1,
          )}s chase downtime (event sim)`,
        },
      ];
    }
  }
  if (escapistCount > 0) {
    eventAbilityLines = [
      ...eventAbilityLines,
      {
        key: "monster:escapist",
        label: "Escapist",
        dps: 0,
        detail: `${escapistCount} ports · ${(escapistDowntimeMs / 1000).toFixed(
          1,
        )}s chase downtime (event sim)`,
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
          detail: `${line.detail} · ~${measuredChargeFreqBonus.toFixed(0)} avg freq bonus`,
        })),
        ...eventAbilityLines,
      ];
    }
  }
  const eventReturnDps = eventReflectDps + eventDreturnDps;
  const monsterHealDps = monsterHealTotal / seconds;

  return collapseInvincibleBreakdown(G, target, {
    hitDamage: scaledBaseHit,
    mitigationMult,
    autoAttackDps: scaledEventAutoDps,
    abilityDps: scaledEventAbilityDps + eventReturnDps,
    abilityLines: eventAbilityLines.length > 0 ? eventAbilityLines : undefined,
    splashDps: scaledEventSplashDps > 0 ? scaledEventSplashDps : undefined,
    splashLines,
    debuffLines: debuffLines.length > 0 ? debuffLines : undefined,
    sustainLines: sustainLines.length > 0 ? sustainLines : undefined,
    riskLines: eventRiskLines,
    totalDps:
      scaledEventAutoDps +
      scaledEventAbilityDps +
      scaledEventSplashDps +
      eventReturnDps -
      monsterHealDps,
    monsterHealPerSecond: monsterHealDps > 0 ? monsterHealDps : undefined,
    hitsToKill,
    unsimulatedEffects: eventUnsimulated.length ? eventUnsimulated : undefined,
    simDurationMs: durationMs,
    simIterations: hits,
  });
}
