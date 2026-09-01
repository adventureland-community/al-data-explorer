import { ItemInfo, SlotType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffFrequencyBonus,
  sugarrushAttackMpCostDeltaWeighted,
  tickBurnDoTs,
  tickFixedDoTs,
} from "./conditionModel";
import { createChargeBuffEventSim } from "./chargeBuffEventSim";
import { buildCombatTimelineBreakdown } from "./combatTimelineBreakdown";
import { processDueTimelineAutoAttacks } from "./combatTimelineAutoAttacks";
import { processTimelineSkillCasts } from "./combatTimelineSkillCasts";
import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import { timelineStepMs } from "./combatTimelineSchedule";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { resolveSimAttackMpCost } from "./skillMpCost";
import {
  collectGearAbilities,
  collectSplashIntensities,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import {
  potionDefByKey,
  resolvePotionSimConfig,
  effectivePotionRestore,
} from "./potionsAndElixirs";
import {
  playerPoisonedFrequencyMultiplier,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
} from "./gConditions";
import { resolveBestAutoSwing, type ResolvedAutoSwing } from "./attackShareDps";
import { comboDamageMultiplier } from "./comboMultiplier";
import { estimateClassBuffUplift, poisonousBuffSchedule } from "./classBuffDps";
import { incDmgAmpMult, targetHasOneHp } from "./hitModifiers";
import { createKillBuffEventState } from "./killBuffEventSim";
import { createPlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { createTargetIncDmgAmpEventSim } from "./targetIncDmgAmpEventSim";
import { purifyKillBuffConfig } from "./killBuffDps";
import {
  applyMonsterGoldstealHit,
  monsterGoldstealEnabled,
  monsterGoldstealHitLandFactor,
} from "./monsterGoldsteal";
import { fearAttackMultiplier, fearFromTargetPack, INVIS_SNEAK_MULTIPLIER } from "./fearAndSneak";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { buildSplashBreakdown } from "./totalDpsSplash";
import type { CombatEntity, CombatSimOptions, DpsBreakdown } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

/** Event-driven combat timeline with burn DoT ticks and sugarrush frequency buffs. */
export function simulateCombatTimeline(
  source: CombatEntity,
  target: HitDamageTarget & Pick<CombatEntity, "hp" | "mp" | "humanoid" | "frequency">,
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  options?: TotalDpsOptions,
): DpsBreakdown {
  const combatTarget = target as CombatEntity;
  const durationMs = options?.durationMs ?? 30_000;
  const baseFreq = source.frequency ?? 0;
  const rng = options?.rng ?? Math.random;
  const abilities = collectGearAbilities(gear, G, options?.classKey);
  const isEventMode = options?.mode === "event";
  const chargeBuffEvent =
    options?.assumeChargeBuffs && isEventMode ? createChargeBuffEventSim(G, abilities) : null;
  let attackFreq = baseFreq;
  let attackMultiplier = 1;
  let classBuffCourage = { courage: 0, mcourage: 0, pcourage: 0 };
  const baseAttackMpCost =
    options?.playerAttackMpCost ?? (source as OutgoingCombatSource).mp_cost ?? 1;
  const sugarrushMpDelta =
    abilities.sugarrush && (abilities.sugarrush.attr0 ?? 0) > 0
      ? sugarrushAttackMpCostDeltaWeighted(abilities.sugarrush.attr0, durationMs, G)
      : 0;
  let effectiveAttackMpCost = resolveSimAttackMpCost(baseAttackMpCost, sugarrushMpDelta);
  if (options?.assumeChargeBuffs && !isEventMode) {
    attackFreq += chargeBuffFrequencyBonus(abilities, G);
    effectiveAttackMpCost = resolveSimAttackMpCost(
      effectiveAttackMpCost,
      chargeBuffAttackMpCostDelta(abilities, G),
    );
  }
  const classBaseOutput =
    (G.classes?.[options?.classKey as ClassKey] as { output?: number } | undefined)?.output ?? 100;

  if (options?.useSkillRotation && options.classKey) {
    const classBuff = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput: classBaseOutput,
      autoAttackDps: 0,
      hitDamage: 0,
    });
    attackFreq += classBuff.frequencyBonus;
    attackMultiplier = classBuff.attackMultiplier;
    classBuffCourage = {
      courage: classBuff.courageBonus,
      mcourage: classBuff.mcourageBonus,
      pcourage: classBuff.pcourageBonus,
    };
    if (classBuff.attackMpCostDelta !== 0) {
      effectiveAttackMpCost = resolveSimAttackMpCost(
        effectiveAttackMpCost,
        classBuff.attackMpCostDelta,
      );
    }
  }

  const attackMpCostAt = (time: number) =>
    chargeBuffEvent
      ? resolveSimAttackMpCost(effectiveAttackMpCost, chargeBuffEvent.attackMpCostDeltaAt(time))
      : effectiveAttackMpCost;

  // Event charge buff lowers attack mp_cost in windows — use buffed cost for skill eligibility.
  const skillCollectionAttackMpCost =
    chargeBuffEvent != null
      ? resolveSimAttackMpCost(effectiveAttackMpCost, chargeBuffEvent.attackMpCostDeltaAt(0))
      : effectiveAttackMpCost;

  const purifyKillBuff =
    options?.useSkillRotation && options.classKey
      ? purifyKillBuffConfig(G, options.classKey, options.playerLevel ?? 80)
      : null;
  const killBuffEvent = createKillBuffEventState(purifyKillBuff, classBaseOutput);

  const { damage: baseHit, mitigationMult } = estimateHitDamage(source, target, {
    ...options,
    expectedCrit: false,
    expectedEvasion: false,
  });
  const hitMult = baseHit / Math.max(1, source.attack);
  const evasionChance = source.damage_type === "physical" ? target.evasion ?? 0 : 0;
  const reflectionChance =
    source.damage_type === "magical" ? Math.min(100, target.reflection ?? 0) : 0;
  const missChance = source.miss ?? 0;
  const avoidChance = target.avoidance ?? 0;
  const comboMult = comboDamageMultiplier(options?.comboStacks ?? 1, source.attack);

  let perSwingHit = baseHit;
  let autoSwing: ResolvedAutoSwing | undefined;
  if (options?.useSkillRotation && options.classKey) {
    const swing = resolveBestAutoSwing(source, target, G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      mainhandWtype: options.mainhandWtype,
      splashTargetCount: options.splashTargetCount ?? 0,
      gear,
      simOptions: options,
    });
    autoSwing = swing;
    perSwingHit = swing.perSwingDamage;
  }
  const fearInfo = fearFromTargetPack({
    splashTargetCount: options?.splashTargetCount ?? 0,
    targetDamageType: target.damage_type ?? "physical",
    courage: (source.courage ?? 0) + classBuffCourage.courage,
    mcourage: (source.mcourage ?? 0) + classBuffCourage.mcourage,
    pcourage: (source.pcourage ?? 0) + classBuffCourage.pcourage,
  });
  const fearMult = (target as { "1hp"?: boolean })["1hp"] ? 1 : fearAttackMultiplier(fearInfo.fear);
  const scaledBaseHit = (target as { "1hp"?: boolean })["1hp"]
    ? 1
    : perSwingHit * comboMult * attackMultiplier * fearMult;
  const skillAttackMult = attackMultiplier * fearMult;
  const skillSource =
    skillAttackMult !== 1 ? { ...source, attack: source.attack * skillAttackMult } : source;

  const mpState =
    options?.playerMp != null ? { current: options.playerMp, max: options.playerMp } : undefined;

  const timedSkills =
    options?.useSkillRotation && options.classKey
      ? collectMergedTimedSkills(G, skillSource, target, gear, {
          classKey: options.classKey,
          playerLevel: options.playerLevel,
          mainhandWtype: options.mainhandWtype,
          playerMp: options.playerMp,
          playerAttackMpCost: skillCollectionAttackMpCost,
          mpReduction: options.mpReduction,
          splashTargetCount: options.splashTargetCount,
          mpState,
          manasteal: source.manasteal,
          autoHitDamage: scaledBaseHit,
          autoFrequency: attackFreq,
          targetHp: target.hp,
          targetMp: target.mp,
          simDurationMs: durationMs,
          assumeConsumables: options?.assumeConsumables,
          inventory: options?.inventory,
          simOptions: options,
          restoreMpAttr0: collectGearAbilities(gear, G, options.classKey).restore_mp?.attr0,
          humanoidSkillTarget: Boolean(target.humanoid),
          throwItem: options.throwItem,
          targetImmune: Boolean(target.immune),
        })
      : [];
  const nextSkillAt: Record<string, number> = {};
  for (const skill of timedSkills) {
    nextSkillAt[skill.key] = 0;
  }

  const poisonousSchedule =
    options?.useSkillRotation && options.classKey
      ? poisonousBuffSchedule(G, {
          classKey: options.classKey,
          playerLevel: options.playerLevel,
          playerMp: options.playerMp,
          playerAttackMpCost: skillCollectionAttackMpCost,
          mpReduction: options.mpReduction,
          assumeConsumables: options.assumeConsumables,
          inventory: options.inventory,
          useSkillRotation: true,
        })
      : null;
  let poisonousUntil = 0;
  let nextPcoatAt = 0;

  const burnAbility = abilities.burn;
  const splashIntensities = collectSplashIntensities(
    gear,
    G,
    options?.classKey,
    source.damage_type,
  );
  const splashTargetCount = options?.splashTargetCount ?? 0;
  const splashFactorPerPrimaryHit = totalSplashPerHit(
    collectSplashHitStats(source, target, splashIntensities, 1),
  );

  if (baseFreq <= 0 || baseHit <= 0 || durationMs <= 0) {
    const splash = buildSplashBreakdown(
      source,
      target,
      gear,
      G,
      options,
      attackFreq,
      scaledBaseHit,
    );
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

  let monsterHealTotal = 0;
  let potionHpTotal = 0;
  const restoreMpAttr0 = abilities.restore_mp?.attr0 ?? 0;
  let t = 0;
  const sugarrushDuration = sugarrushDurationMs(G);
  const sugarrushFreqBonus = sugarrushFrequencyBonus(G);
  const oneHp = targetHasOneHp(target);
  const monsterAttackFrequency = options?.monsterAttackFrequency ?? target.frequency ?? 0;
  const goldRemainingStart = options?.playerGold;
  const monsterGoldsteal =
    goldRemainingStart != null && monsterGoldstealEnabled(G, options?.targetMonsterKey);
  const monsterGoldstealLandFactor =
    monsterGoldsteal && monsterAttackFrequency > 0
      ? monsterGoldstealHitLandFactor(combatTarget, source)
      : 0;
  const effectiveMonsterGoldstealFreq = monsterAttackFrequency * monsterGoldstealLandFactor;
  const merchantPreCapAttack =
    options?.classKey === "merchant" && goldRemainingStart != null
      ? source.attack * comboMult * attackMultiplier * fearMult
      : null;
  let goldStolenTotal = 0;
  let nextMonsterGoldstealAt = monsterGoldsteal && effectiveMonsterGoldstealFreq > 0 ? 0 : Infinity;
  const sneakCooldownMs =
    options?.useSkillRotation && options.classKey === "rogue"
      ? G.skills.invis?.reuse_cooldown ?? 12_000
      : 0;
  const sneakMult = INVIS_SNEAK_MULTIPLIER;
  let nextPotionAt = 0;
  const tickState: TimelineTickState = {
    nextAttackAt: 0,
    nextSkillAt,
    autoDamage: 0,
    abilityDamage: 0,
    splashDamage: 0,
    hits: 0,
    remainingHp: target.hp ?? Number.POSITIVE_INFINITY,
    rogueHitIndex: 0,
    rogueStackBonusDamage: 0,
    sneakBonusDamage: 0,
    nextSneakAt: 0,
    restoreMpAutoTotal: 0,
    restoreMpSkillTotal: 0,
    skillKillMpTotal: 0,
    sustainHp: 0,
    manastealMpTotal: 0,
    targetMpRemaining: target.mp,
    goldRemaining: goldRemainingStart,
    goldSpentTotal: 0,
    burns: [],
    fixedDots: [],
    sugarrushUntil: 0,
    abilityTotals: {},
    debuffProcCounts: {},
  };
  const potionConfig = resolvePotionSimConfig({
    potionSim: options?.potionSim,
    assumeMpPotions: options?.assumeMpPotions,
  });
  const mpPotionDef =
    potionConfig.enabled && potionConfig.mpPotion ? potionDefByKey(G, potionConfig.mpPotion) : null;
  const hpPotionDef =
    potionConfig.enabled && potionConfig.hpPotion ? potionDefByKey(G, potionConfig.hpPotion) : null;
  let nextHpPotionAt = 0;
  let chargeBuffFreqIntegral = 0;

  const poisonFreqMult = playerPoisonedFrequencyMultiplier(G, potionConfig.poisoned);
  if (poisonFreqMult < 1) {
    attackFreq *= poisonFreqMult;
  }

  const playerOutgoingEvent = createPlayerOutgoingEventSim(G, {
    targetMonsterKey: options?.targetMonsterKey,
    monsterAbilities: options?.monsterAbilities,
    monsterAttackFrequency,
    monster: combatTarget,
    player: source,
  });

  const targetIncDmgAmp = createTargetIncDmgAmpEventSim(G, {
    assumeMarked: options?.assumeMarked,
    durationMs,
  });
  const baseTargetAmpMult = incDmgAmpMult(target);
  const targetAmpMultAt = (time: number) =>
    targetIncDmgAmp.incDmgAmpMultAt(time) / baseTargetAmpMult;
  const onTargetCondition = (key: string) => targetIncDmgAmp.onCondition(key, t);

  const playerOutgoingMultAt = (time: number) =>
    playerOutgoingEvent?.multipliersAt(time) ?? {
      frequencyMultiplier: 1,
      attackMultiplier: 1,
      skillBlockMultiplier: 1,
    };

  const currentFreq = (time: number) => {
    let freq = attackFreq;
    freq += chargeBuffEvent?.frequencyBonusAt(time) ?? 0;
    freq *= playerOutgoingMultAt(time).frequencyMultiplier;
    if (time < tickState.sugarrushUntil) freq += sugarrushFreqBonus;
    freq += killBuffEvent.freqBonus(time);
    return freq;
  };

  const tickCtx: TimelineTickContext = {
    G,
    source,
    skillSource,
    target,
    options,
    abilities,
    rng,
    timedSkills,
    mpState,
    oneHp,
    hitMult,
    comboMult,
    scaledBaseHit,
    evasionChance,
    reflectionChance,
    missChance,
    avoidChance,
    merchantPreCapAttack,
    sneakCooldownMs,
    splashTargetCount,
    splashFactorPerPrimaryHit,
    burnAbility,
    restoreMpAttr0,
    attackMpCostAt,
    currentFreq,
    killBuffEvent,
    playerOutgoingMultAt,
    targetAmpMultAt,
    playerOutgoingEvent: playerOutgoingEvent ?? undefined,
    forcePoison: false,
    sugarrushDuration,
    onTargetCondition,
  };

  while (t < durationMs) {
    playerOutgoingEvent?.tick(t);
    chargeBuffEvent?.tick(t);

    while (
      monsterGoldsteal &&
      tickState.goldRemaining != null &&
      effectiveMonsterGoldstealFreq > 0 &&
      t >= nextMonsterGoldstealAt
    ) {
      if (tickState.goldRemaining > 0) {
        const stolen = applyMonsterGoldstealHit(tickState.goldRemaining, rng);
        tickState.goldRemaining = stolen.gold;
        goldStolenTotal += stolen.stolen;
      }
      nextMonsterGoldstealAt += 1000 / effectiveMonsterGoldstealFreq;
    }

    if (poisonousSchedule && t >= nextPcoatAt) {
      poisonousUntil = t + poisonousSchedule.durationMs;
      nextPcoatAt = t + poisonousSchedule.cooldownMs;
    }

    if (mpPotionDef && mpState && t >= nextPotionAt) {
      const restored = effectivePotionRestore(mpPotionDef, G, potionConfig.poisoned);
      mpState.current = Math.min(mpState.max, mpState.current + restored);
      nextPotionAt = t + mpPotionDef.cooldownMs;
    }
    if (hpPotionDef && t >= nextHpPotionAt) {
      nextHpPotionAt = t + hpPotionDef.cooldownMs;
      const restored = effectivePotionRestore(hpPotionDef, G, potionConfig.poisoned);
      tickState.sustainHp += restored;
      potionHpTotal += restored;
    }

    tickCtx.forcePoison = poisonousSchedule != null && t < poisonousUntil;
    processTimelineSkillCasts(t, tickState, tickCtx);
    processDueTimelineAutoAttacks(t, tickState, tickCtx);

    const stepMs = timelineStepMs(t, durationMs, tickState.nextAttackAt);

    const burnTick = tickBurnDoTs(tickState.burns, stepMs);
    tickState.burns = burnTick.burns;
    tickState.abilityDamage += burnTick.damage;
    if (burnTick.damage > 0) {
      tickState.abilityTotals.burn = (tickState.abilityTotals.burn ?? 0) + burnTick.damage;
      tickState.remainingHp = Math.max(0, tickState.remainingHp - burnTick.damage);
    }

    const fixedDotTick = tickFixedDoTs(tickState.fixedDots, stepMs);
    tickState.fixedDots = fixedDotTick.dots;
    if (fixedDotTick.damage > 0) {
      tickState.abilityDamage += fixedDotTick.damage;
      tickState.abilityTotals.eburn = (tickState.abilityTotals.eburn ?? 0) + fixedDotTick.damage;
      tickState.remainingHp = Math.max(0, tickState.remainingHp - fixedDotTick.damage);
    }
    if (fixedDotTick.heal > 0) {
      monsterHealTotal += fixedDotTick.heal;
      tickState.abilityTotals.eheal = (tickState.abilityTotals.eheal ?? 0) + fixedDotTick.heal;
      const maxHp = target.hp ?? tickState.remainingHp;
      tickState.remainingHp = Math.min(maxHp, tickState.remainingHp + fixedDotTick.heal);
    }

    killBuffEvent.tick(stepMs, t);

    if (chargeBuffEvent) {
      chargeBuffFreqIntegral += chargeBuffEvent.frequencyBonusAt(t) * (stepMs / 1000);
    }

    t += stepMs;
  }

  return buildCombatTimelineBreakdown({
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
  });
}

/** @deprecated Use simulateCombatTimeline */
export function simulateAutoAttackTimeline(
  source: CombatEntity,
  target: Pick<CombatEntity, "armor" | "resistance" | "hp">,
  options?: CombatSimOptions,
): DpsBreakdown {
  return simulateCombatTimeline(
    source,
    target as HitDamageTarget & Pick<CombatEntity, "hp" | "mp" | "humanoid" | "frequency">,
    {},
    {} as CustomGData,
    options,
  );
}
