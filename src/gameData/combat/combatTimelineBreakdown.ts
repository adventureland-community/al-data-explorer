import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { collectSplashHitStats } from "./abilityProc";
import type { ResolvedAutoSwing } from "./attackShareDps";
import type { ChargeBuffEventSim } from "./chargeBuffEventSim";
import { withEventDebuffProcCounts } from "./combatTimelineHitProcs";
import type { TimelineTickState } from "./combatTimelineTickState";
import {
  collectGearAbilities,
  collectSplashIntensities,
  collectUnsimulatedOnHitEffects,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import { buildEventSimOverlayLines, mergeEventAbilityLines } from "./eventSimOverlayLines";
import type { HitDamageTarget } from "./estimateHitDamage";
import { playerReflectionReturnDps, stunDebuffLine } from "./hitModifiers";
import { playerDreturnReturnDps } from "./fearAndSneak";
import { conditionDebuffLine, playerPoisonedFrequencyMultiplier } from "./gConditions";
import { gSkill } from "./gIndexTypes";
import type { KillBuffEventState } from "./killBuffEventSim";
import { mapProcMultipliers } from "./mapProcMultipliers";
import {
  collectEscapistTargetEffects,
  collectSkippedMonsterAbilityEffects,
} from "./monsterAbilityIncoming";
import { resolveOutgoingPlayerReflection } from "./outgoingPlayerReflection";
import type { PlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { potionSustainLines, type PotionSimConfig } from "./potionsAndElixirs";
import { mentalburstSustainLine } from "./skillSustain";
import { collectRotationDebuffLines } from "./targetDebuffs";
import type { TargetIncDmgAmpEventSim } from "./targetIncDmgAmpEventSim";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

export type CombatTimelineBreakdownArgs = {
  G: CustomGData;
  source: CombatEntity;
  target: HitDamageTarget;
  combatTarget: CombatEntity;
  gear: { [slot in SlotType]?: ItemInfo };
  options?: TotalDpsOptions;
  abilities: ReturnType<typeof collectGearAbilities>;
  durationMs: number;
  tickState: TimelineTickState;
  potionHpTotal: number;
  potionConfig: PotionSimConfig;
  restoreMpAttr0: number;
  scaledBaseHit: number;
  mitigationMult: number;
  comboMult: number;
  attackMultiplier: number;
  fearMult: number;
  baseHit: number;
  splashIntensities: ReturnType<typeof collectSplashIntensities>;
  splashTargetCount: number;
  playerOutgoingEvent: PlayerOutgoingEventSim | null;
  targetIncDmgAmp: TargetIncDmgAmpEventSim;
  chargeBuffEvent: ChargeBuffEventSim | null;
  chargeBuffFreqIntegral: number;
  killBuffEvent: KillBuffEventState;
  autoSwing?: ResolvedAutoSwing;
  fearInfo: { targetCount: number; courageBudget: number; fear: number };
  classBaseOutput: number;
  sneakMult: number;
  monsterHealTotal: number;
  goldStolenTotal: number;
};

/** Assemble DpsBreakdown from event timeline tick totals. */
export function buildCombatTimelineBreakdown(args: CombatTimelineBreakdownArgs): DpsBreakdown {
  const {
    G,
    source,
    target,
    combatTarget,
    gear,
    options,
    abilities,
    durationMs,
    tickState,
    potionHpTotal,
    potionConfig,
    restoreMpAttr0,
    scaledBaseHit,
    mitigationMult,
    comboMult,
    attackMultiplier,
    fearMult,
    baseHit,
    splashIntensities,
    splashTargetCount,
    playerOutgoingEvent,
    targetIncDmgAmp,
    chargeBuffEvent,
    chargeBuffFreqIntegral,
    killBuffEvent,
    autoSwing,
    fearInfo,
    classBaseOutput,
    sneakMult,
    monsterHealTotal,
    goldStolenTotal,
  } = args;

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
  } = tickState;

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
      ? eventSplashStats.map((row) => ({
          key: row.key,
          label: row.label,
          dps: (row.damagePerTarget * splashTargetCount * hits) / seconds,
          detail: `${splashTargetCount} nearby · rolled ${hits} hits`,
        }))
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
    ...collectEscapistTargetEffects(G, options?.targetMonsterKey),
  ];

  const eventRiskLines =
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
    }),
  );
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

  return {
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
  };
}
