import { ItemInfo, SlotType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { mitigationMultiplier } from "./damageMultiplier";
import { collectSplashHitStats, totalSplashPerHit } from "./abilityProc";
import {
  resolveSplashSecondaryTargets,
  splashFactorsPerTarget as computeSplashFactorsPerTarget,
} from "./splashSecondary";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffFrequencyBonus,
  sugarrushAttackMpCostDeltaWeighted,
} from "./conditionModel";
import {
  playerPoisonedFrequencyMultiplier,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
  sugarrushAttackMpCostDelta,
  conditionDurationMs,
  conditionIncDmgAmp,
} from "./gConditions";
import { createWovenStackState, applyWovenProc } from "./wovenStackEventSim";
import { createChargeBuffEventSim } from "./chargeBuffEventSim";
import { buildDegenerateTimelineBreakdown } from "./combatTimelineBreakdown";
import type { CombatTimelineRun, CombatTimelineSimResult } from "./combatTimelineSimResult";
import type { TimelineTickContext } from "./combatTimelineTickState";
import {
  selfBuffFrequencyBonusAt,
  selfBuffOutputAttackMultAt,
  selfBuffMpCostDeltaAt,
  selfBuffCourageBonusAt,
  selfBuffReflectionAddAt,
  selfBuffArmorAddAt,
  selfBuffResistanceAddAt,
  selfBuffEvasionAddAt,
} from "./combatTimelineTickState";
import { createTimelineAuraBook, applyTimelineAura } from "./combatTimelineEvents";
import { collectMonsterAuraPlayerConditionKeys } from "./incomingPlayerModifiers";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { resolveSimAttackMpCost } from "./skillMpCost";
import { collectGearAbilities, collectSplashIntensities } from "./estimateAbilityDps";
import { potionDefByKey, resolvePotionSimConfig } from "./potionsAndElixirs";
import { resolveBestAutoSwing, type ResolvedAutoSwing } from "./attackShareDps";
import { comboDamageMultiplier } from "./comboMultiplier";
import { createMobbingComboState, isDynamicMobbingCombo } from "./comboMobbing";
import { estimateClassBuffUplift, poisonousBuffSchedule } from "./classBuffDps";
import {
  incDmgAmpMult,
  outgoingReflectionHitFrequency,
  targetHasOneHp,
  damagingSkillLineHitFrequency,
} from "./hitModifiers";
import { createKillBuffEventState } from "./killBuffEventSim";
import { createPlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { createTargetIncDmgAmpEventSim } from "./targetIncDmgAmpEventSim";
import { purifyKillBuffConfig } from "./killBuffDps";
import { resolveCombatSimPolicy } from "./combatSimPolicy";
import { applyKonamiDamageGate } from "./konamiCombat";
import { applyMerchantAutoAttackGate } from "./merchantCombat";
import { monsterGoldstealEnabled, monsterGoldstealHitLandFactor } from "./monsterGoldsteal";
import { timelineIncomingAutoSwing } from "./combatTimelineIncomingAutos";
import {
  buildTimelineMonsterDegenSchedules,
  buildTimelineMonsterHealSchedules,
} from "./combatTimelineMonsterHeal";
import { buildTimelineMonsterAbilityHitSchedules } from "./combatTimelineMonsterAbilityHits";
import {
  mergeMonsterAbilities,
  SERVER_FIELDGEN_DAMPENED_MS,
  SERVER_EVASION_CAP,
} from "./serverCombatOverrides";
import { capPlayerReflectionDefault, reflectionBuffCap } from "./reflectionCap";
import { resolveOutgoingPlayerReflection } from "./outgoingPlayerReflection";
import {
  buildEscapistContext,
  buildMonsterChaseUptimeInput,
  resolveMonsterChaseUptime,
} from "./monsterCombatUptime";
import {
  expectedTangledUptime,
  expectedFrozenUptime,
  expectedCursedUptime,
} from "./timedSkillRotation";
import {
  fearAttackMultiplier,
  fearFromTargetPack,
  INVIS_SNEAK_MULTIPLIER,
  outgoingDreturnHitFrequency,
} from "./fearAndSneak";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { mainhandWtypeFromGear } from "./resolveCombatStats";
import { collectRotationProccingSkillLines } from "./rotationProccingHits";
import { targetShowsFieldgenDampening } from "./projectileAttacks";
import { mapProcMultipliers } from "./mapProcMultipliers";
import type { CombatEntity } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

/** Build event timeline run state, or an early breakdown when inputs cannot simulate hits. */
export function buildCombatTimelineRun(
  source: CombatEntity,
  target: HitDamageTarget & Pick<CombatEntity, "hp" | "mp" | "humanoid" | "frequency">,
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  options?: TotalDpsOptions,
): CombatTimelineRun {
  const combatTarget = target as CombatEntity;
  const durationMs = options?.durationMs ?? 30_000;
  const baseFreq = source.frequency ?? 0;
  const rng = options?.rng ?? Math.random;
  const abilities = collectGearAbilities(gear, G, options?.classKey);
  const isEventMode = options?.mode === "event";
  const { rotationClassKey, skillRotationOn, rotationOptions, konamiLocked } =
    resolveCombatSimPolicy(options);
  const chargeBuffEvent =
    options?.assumeChargeBuffs && isEventMode ? createChargeBuffEventSim(G, abilities) : null;
  let attackFreq = baseFreq;
  let attackMultiplier = 1;
  let classBuffCourage = { courage: 0, mcourage: 0, pcourage: 0 };
  const baseAttackMpCost =
    options?.playerAttackMpCost ?? (source as OutgoingCombatSource).mp_cost ?? 1;
  // Formulation: sustained sugarrush mp_cost. Event: live while sugarrushUntil (attackMpCostAt).
  const sugarrushMpDelta =
    !isEventMode && abilities.sugarrush && (abilities.sugarrush.attr0 ?? 0) > 0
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

  if (skillRotationOn) {
    const rot = rotationOptions!;
    const classBuff = estimateClassBuffUplift(G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      playerMp: rot.playerMp,
      playerAttackMpCost: rot.playerAttackMpCost,
      mpReduction: rot.mpReduction,
      assumeConsumables: rot.assumeConsumables,
      inventory: rot.inventory,
      baseOutput: classBaseOutput,
      autoAttackDps: 0,
      hitDamage: 0,
    });
    // Formulation bakes sustained APS/output/mp_cost/courage; event applies them live while auras are up.
    if (!isEventMode) {
      attackFreq += classBuff.frequencyBonus;
      attackMultiplier = classBuff.attackMultiplier;
      if (classBuff.attackMpCostDelta !== 0) {
        effectiveAttackMpCost = resolveSimAttackMpCost(
          effectiveAttackMpCost,
          classBuff.attackMpCostDelta,
        );
      }
      classBuffCourage = {
        courage: classBuff.courageBonus,
        mcourage: classBuff.mcourageBonus,
        pcourage: classBuff.pcourageBonus,
      };
    }
  }

  // Placeholder until tickState exists; event mode replaces with live sugarrush/selfBuff overlays.
  let attackMpCostAt = (time: number) =>
    chargeBuffEvent
      ? resolveSimAttackMpCost(effectiveAttackMpCost, chargeBuffEvent.attackMpCostDeltaAt(time))
      : effectiveAttackMpCost;

  const skillCollectionAttackMpCost =
    chargeBuffEvent != null
      ? resolveSimAttackMpCost(effectiveAttackMpCost, chargeBuffEvent.attackMpCostDeltaAt(0))
      : effectiveAttackMpCost;

  const purifyKillBuff = skillRotationOn
    ? purifyKillBuffConfig(
        G,
        rotationClassKey,
        rotationOptions!.playerLevel ?? 80,
        options?.playerAuraResolveContext,
      )
    : null;
  const killBuffEvent = createKillBuffEventState(purifyKillBuff, classBaseOutput);

  const {
    damage: baseHit,
    damageBeforeReflection: plainDamageBeforeReflection,
    mitigationMult,
    forMult,
  } = estimateHitDamage(source, target, {
    ...options,
    expectedCrit: false,
    expectedEvasion: false,
    ignoreInvincible: true,
  });
  const hitMult = baseHit / Math.max(1, source.attack);
  const evasionChance = source.damage_type === "physical" ? target.evasion ?? 0 : 0;
  const reflectionChance =
    source.damage_type === "magical" ? Math.min(100, target.reflection ?? 0) : 0;
  const missChance = source.miss ?? 0;
  const avoidChance = target.avoidance ?? 0;
  const dynamicMobbingCombo = isDynamicMobbingCombo(options);
  const comboStacksForSetup = dynamicMobbingCombo ? 1 : options?.comboStacks ?? 1;
  const comboMult = comboDamageMultiplier(comboStacksForSetup, source.attack);

  let perSwingHit = baseHit;
  let perSwingReflectionHit = plainDamageBeforeReflection;
  let autoSwing: ResolvedAutoSwing | undefined;
  if (skillRotationOn) {
    const rot = rotationOptions!;
    const swing = resolveBestAutoSwing(source, target, G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      mainhandWtype: rot.mainhandWtype,
      splashTargetCount: rot.splashTargetCount ?? 0,
      gear,
      simOptions: options,
    });
    autoSwing = swing;
    perSwingHit = swing.perSwingDamage;
    perSwingReflectionHit = swing.damageBeforeReflection;
  }
  const fearInfo = fearFromTargetPack({
    splashTargetCount: options?.splashTargetCount ?? 0,
    targetDamageType: target.damage_type ?? "physical",
    courage: (source.courage ?? 0) + classBuffCourage.courage,
    mcourage: (source.mcourage ?? 0) + classBuffCourage.mcourage,
    pcourage: (source.pcourage ?? 0) + classBuffCourage.pcourage,
  });
  const fearMult = (target as { "1hp"?: boolean })["1hp"] ? 1 : fearAttackMultiplier(fearInfo.fear);
  const baseAutoHit = (target as { "1hp"?: boolean })["1hp"]
    ? 1
    : perSwingHit * attackMultiplier * fearMult;
  let scaledBaseHit = dynamicMobbingCombo ? baseAutoHit : baseAutoHit * comboMult;
  scaledBaseHit = applyKonamiDamageGate(scaledBaseHit, konamiLocked);
  perSwingHit = applyKonamiDamageGate(perSwingHit, konamiLocked);
  perSwingReflectionHit = applyKonamiDamageGate(perSwingReflectionHit, konamiLocked);
  const merchantGate = applyMerchantAutoAttackGate(G, options?.classKey, gear, {
    hit: scaledBaseHit,
    beforeReflection: perSwingReflectionHit,
    beforeCombo: perSwingHit,
  });
  scaledBaseHit = merchantGate.hit;
  perSwingHit = merchantGate.beforeCombo;
  perSwingReflectionHit = merchantGate.beforeReflection;
  const reflectionRiskHit = (target as { "1hp"?: boolean })["1hp"]
    ? 0
    : perSwingReflectionHit * comboMult * fearMult;
  const attackBeforeMitigationBase = source.attack * attackMultiplier * fearMult;
  const attackBeforeMitigation = attackBeforeMitigationBase * comboMult;
  const rotationSkillLines = skillRotationOn
    ? collectRotationProccingSkillLines(G, source, target, {
        classKey: rotationClassKey,
        playerLevel: rotationOptions!.playerLevel,
        mainhandWtype: rotationOptions!.mainhandWtype,
        playerMp: rotationOptions!.playerMp,
        playerAttackMpCost: skillCollectionAttackMpCost,
        mpReduction: rotationOptions!.mpReduction,
        assumeConsumables: rotationOptions!.assumeConsumables,
        inventory: rotationOptions!.inventory,
        gear,
        throwItem: rotationOptions!.throwItem,
        targetImmune: Boolean(target.immune),
      })
    : undefined;
  const dreturnHitFrequency = outgoingDreturnHitFrequency(
    G,
    source,
    attackFreq,
    rotationSkillLines,
    options?.splashTargetCount ?? 0,
  );
  const reflectionHitFrequency = outgoingReflectionHitFrequency(
    G,
    source,
    attackFreq,
    rotationSkillLines,
    options?.splashTargetCount ?? 0,
  );
  const skillAttackMult = attackMultiplier * fearMult;
  const skillSource =
    skillAttackMult !== 1 ? { ...source, attack: source.attack * skillAttackMult } : source;

  const mpState =
    options?.playerMp != null ? { current: options.playerMp, max: options.playerMp } : undefined;

  const timedSkills = skillRotationOn
    ? collectMergedTimedSkills(G, skillSource, target, gear, {
        classKey: rotationClassKey,
        playerLevel: rotationOptions!.playerLevel,
        mainhandWtype: rotationOptions!.mainhandWtype,
        playerMp: rotationOptions!.playerMp,
        playerAttackMpCost: skillCollectionAttackMpCost,
        mpReduction: rotationOptions!.mpReduction,
        splashTargetCount: rotationOptions!.splashTargetCount,
        mpState,
        manasteal: source.manasteal,
        autoHitDamage: scaledBaseHit,
        autoFrequency: attackFreq,
        targetHp: target.hp,
        targetMp: target.mp,
        simDurationMs: durationMs,
        assumeConsumables: rotationOptions!.assumeConsumables,
        inventory: rotationOptions!.inventory,
        simOptions: options,
        restoreMpAttr0: collectGearAbilities(gear, G, rotationClassKey).restore_mp?.attr0,
        humanoidSkillTarget: Boolean(target.humanoid),
        throwItem: rotationOptions!.throwItem,
        targetImmune: Boolean(target.immune),
      })
    : [];
  const nextSkillAt: Record<string, number> = {};
  const skillCastSwaps: Record<
    string,
    { source: CombatEntity; abilities: ReturnType<typeof collectGearAbilities>; label: string }
  > = {};
  if (skillRotationOn && options?.gearSwapRules) {
    for (const rule of options.gearSwapRules) {
      if (rule.trigger.kind !== "skill_cast") continue;
      const skillKey = rule.trigger.skill;
      const swapWtype = mainhandWtypeFromGear(rule.gear, G);
      const swapSkillSource =
        skillAttackMult !== 1
          ? { ...rule.source, attack: rule.source.attack * skillAttackMult }
          : rule.source;
      const swappedSkills = collectMergedTimedSkills(G, swapSkillSource, target, rule.gear, {
        classKey: rotationClassKey,
        playerLevel: rotationOptions!.playerLevel,
        mainhandWtype: swapWtype,
        playerMp: rotationOptions!.playerMp,
        playerAttackMpCost: skillCollectionAttackMpCost,
        mpReduction: rotationOptions!.mpReduction,
        splashTargetCount: rotationOptions!.splashTargetCount,
        mpState,
        manasteal: rule.source.manasteal,
        autoHitDamage: scaledBaseHit,
        autoFrequency: attackFreq,
        targetHp: target.hp,
        targetMp: target.mp,
        simDurationMs: durationMs,
        assumeConsumables: rotationOptions!.assumeConsumables,
        inventory: rotationOptions!.inventory,
        simOptions: options,
        restoreMpAttr0: collectGearAbilities(rule.gear, G, rotationClassKey).restore_mp?.attr0,
        humanoidSkillTarget: Boolean(target.humanoid),
        throwItem: rotationOptions!.throwItem,
        targetImmune: Boolean(target.immune),
      });
      const matched = swappedSkills.find((s) => s.key === skillKey);
      if (matched) {
        const existingIdx = timedSkills.findIndex((s) => s.key === matched.key);
        if (existingIdx >= 0) {
          timedSkills[existingIdx] = matched;
        } else {
          timedSkills.push(matched);
        }
        skillCastSwaps[matched.key] = {
          source: swapSkillSource,
          abilities: collectGearAbilities(rule.gear, G, options?.classKey),
          label: rule.label ?? "Skill swap",
        };
      }
    }
  }
  for (const skill of timedSkills) {
    nextSkillAt[skill.key] = 0;
  }

  const poisonousSchedule = skillRotationOn
    ? poisonousBuffSchedule(G, {
        classKey: rotationClassKey,
        playerLevel: rotationOptions!.playerLevel,
        playerMp: rotationOptions!.playerMp,
        playerAttackMpCost: skillCollectionAttackMpCost,
        mpReduction: rotationOptions!.mpReduction,
        assumeConsumables: options?.assumeConsumables,
        inventory: options?.inventory,
        useSkillRotation: true,
      })
    : null;

  const burnAbility = abilities.burn;
  const splashIntensities = collectSplashIntensities(
    gear,
    G,
    options?.classKey,
    source.damage_type,
  );
  const splashTargetCount = options?.splashTargetCount ?? 0;
  const splashSecondaryTargets = resolveSplashSecondaryTargets(
    target,
    splashTargetCount,
    options?.splashSecondaryTargets,
  );
  const splashFactorsPerTarget = computeSplashFactorsPerTarget(
    source,
    splashSecondaryTargets,
    splashIntensities,
  );
  const splashAvoidChancesPerTarget = splashSecondaryTargets.map((row) => row.avoidance ?? 0);
  const splashOneHpPerTarget = splashSecondaryTargets.map((row) => Boolean(row["1hp"]));
  const splashFactorPerPrimaryHit =
    splashFactorsPerTarget[0] ??
    totalSplashPerHit(collectSplashHitStats(source, target, splashIntensities, 1));
  const restoreMpAttr0 = abilities.restore_mp?.attr0 ?? 0;
  const sneakMult = INVIS_SNEAK_MULTIPLIER;

  const scalars = {
    durationMs,
    baseFreq,
    attackFreq,
    scaledBaseHit,
    mitigationMult,
    comboMult,
    attackMultiplier,
    fearMult,
    baseHit,
    splashIntensities,
    splashTargetCount,
    splashFactorPerPrimaryHit,
    restoreMpAttr0,
    autoSwing,
    fearInfo,
    classBaseOutput,
    sneakMult,
    reflectionRiskHit,
    attackBeforeMitigation,
    dreturnHitFrequency,
    reflectionHitFrequency,
    riskSkillLines: rotationSkillLines,
  };

  if (baseFreq <= 0 || durationMs <= 0) {
    return {
      earlyBreakdown: buildDegenerateTimelineBreakdown({
        G,
        source,
        target,
        gear,
        options,
        abilities,
        scalars,
      }),
      sim: null,
    };
  }

  const oneHp = targetHasOneHp(target);
  const monsterAttackFrequency = options?.monsterAttackFrequency ?? target.frequency ?? 0;
  const mergedMonsterAbilities = mergeMonsterAbilities(
    options?.targetMonsterKey,
    options?.monsterAbilities,
  );
  const goldRemainingStart = options?.playerGold;
  const monsterGoldsteal =
    goldRemainingStart != null && monsterGoldstealEnabled(G, options?.targetMonsterKey);
  const monsterGoldstealLandFactor =
    monsterGoldsteal && monsterAttackFrequency > 0
      ? monsterGoldstealHitLandFactor(combatTarget, source)
      : 0;
  const effectiveMonsterGoldstealFreq = monsterAttackFrequency * monsterGoldstealLandFactor;
  const basePlayerReflection = Math.max(0, source.reflection ?? 0);
  const cappedPlayerReflection = resolveOutgoingPlayerReflection(source, G, gear, options);
  const incomingAutoSwing =
    monsterAttackFrequency > 0 && (source.hp ?? 0) > 0
      ? timelineIncomingAutoSwing(combatTarget, {
          ...source,
          reflection: cappedPlayerReflection,
        })
      : { playerDamage: 0, returnDamage: 0 };
  const monsterAutoHitDamage = incomingAutoSwing.playerDamage;
  const monsterAutoReturnDamage = incomingAutoSwing.returnDamage;
  const monsterAutoReturnKey = incomingAutoSwing.returnKey;
  const monsterAutoReturnLabel = incomingAutoSwing.returnLabel;
  const merchantPreCapAttack =
    options?.classKey === "merchant" && goldRemainingStart != null
      ? source.attack * comboMult * attackMultiplier * fearMult
      : null;
  const sneakCooldownMs =
    skillRotationOn && rotationClassKey === "rogue" ? G.skills.invis?.reuse_cooldown ?? 12_000 : 0;

  const tickState = {
    nextAttackAt: 0,
    nextSkillAt,
    autoDamage: 0,
    abilityDamage: 0,
    splashDamage: 0,
    hits: 0,
    physicalSkillHits: 0,
    magicalSkillHits: 0,
    remainingHp: target.hp ?? Number.POSITIVE_INFINITY,
    rogueHitIndex: 0,
    rogueStackUntil: 0,
    rogueStackBonusDamage: 0,
    sneakBonusDamage: 0,
    nextSneakAt: 0,
    restoreMpAutoTotal: 0,
    restoreMpSkillTotal: 0,
    skillKillMpTotal: 0,
    sustainHp: 0,
    manastealMpTotal: 0,
    targetMpRemaining: target.mp,
    splashHpRemaining: splashSecondaryTargets.map(
      (row) => row.hp ?? target.hp ?? Number.POSITIVE_INFINITY,
    ),
    splashMpRemaining: splashSecondaryTargets.map((row) => row.mp ?? target.mp),
    goldRemaining: goldRemainingStart,
    goldSpentTotal: 0,
    burns: [],
    playerBurns: [],
    fixedDots: [],
    sugarrushUntil: 0,
    sugarrushStartedAt: 0,
    selfBuffFreqUntil: {} as Record<string, number>,
    selfBuffFreqAps: {},
    selfBuffOutputUntil: {} as Record<string, number>,
    selfBuffOutputAdd: {},
    selfBuffMpCostUntil: {},
    selfBuffMpCostAdd: {},
    selfBuffCourageUntil: {},
    selfBuffCourageAdd: {},
    selfBuffReflectionUntil: {},
    selfBuffReflectionAdd: {},
    selfBuffArmorUntil: {},
    selfBuffArmorAdd: {},
    selfBuffResistanceUntil: {},
    selfBuffResistanceAdd: {},
    selfBuffEvasionUntil: {},
    selfBuffEvasionAdd: {},
    abilityTotals: {},
    debuffProcCounts: {},
    dreturnSelfDamageTotal: 0,
    reflectionSelfDamageTotal: 0,
    mobbingCombo: createMobbingComboState(),
    mobbingComboMultSum: 0,
    mobbingComboProcCount: 0,
    targetWoven: createWovenStackState(),
    warpOnHitDowntimeMs: 0,
    warpOnHitCount: 0,
    escapistDowntimeMs: 0,
    escapistCount: 0,
    escapistAvoidCount: 0,
    timelineEvents: [] as import("./combatTimelineEvents").CombatTimelineEvent[],
    timelineAuras: createTimelineAuraBook(),
    timelineMpSamples: [] as import("./combatTimelineEvents").TimelineResourceSample[],
    timelineMpMax: mpState?.max ?? 0,
    timelineTargetHpSamples: [] as import("./combatTimelineEvents").TimelineResourceSample[],
    timelineTargetHpMax: Number.isFinite(target.hp) ? target.hp ?? 0 : 0,
    timelinePlayerHpSamples: [] as import("./combatTimelineEvents").TimelineResourceSample[],
    timelinePlayerHpMax: source.hp ?? 0,
    playerHpRemaining: source.hp ?? 0,
    playerHpMax: source.hp ?? 0,
    deathAtMs: null as number | null,
  };

  if (mpState) {
    tickState.timelineMpSamples.push({ tMs: 0, value: mpState.current });
  }
  if (tickState.timelineTargetHpMax > 0 && Number.isFinite(tickState.remainingHp)) {
    tickState.timelineTargetHpSamples.push({ tMs: 0, value: tickState.remainingHp });
  }
  if (tickState.timelinePlayerHpMax > 0) {
    tickState.timelinePlayerHpSamples.push({ tMs: 0, value: tickState.playerHpRemaining });
  }
  if (options?.assumeMarked) {
    const markedLabel = G.conditions?.marked?.name ?? "Marked";
    applyTimelineAura(tickState.timelineAuras, "marked", markedLabel, "target", 0, durationMs);
  }
  for (const condKey of collectMonsterAuraPlayerConditionKeys(G, mergedMonsterAbilities)) {
    const label = G.conditions?.[condKey as keyof typeof G.conditions]?.name ?? condKey;
    applyTimelineAura(tickState.timelineAuras, condKey, label, "player", 0, durationMs);
  }
  // Server fieldgen0 within 300: dampened on the monster (escapist/warpstomp skip). Continuous assume → full fight.
  if (
    options?.assumeFieldgenDampening &&
    targetShowsFieldgenDampening(G, options?.targetMonsterKey)
  ) {
    const dampLabel = G.conditions?.dampened?.name ?? "Dampened";
    applyTimelineAura(
      tickState.timelineAuras,
      "dampened",
      `${dampLabel} · fieldgen ${(SERVER_FIELDGEN_DAMPENED_MS / 1000).toFixed(1)}s`,
      "target",
      0,
      durationMs,
    );
  }

  const potionConfig = resolvePotionSimConfig({
    potionSim: options?.potionSim,
    assumeMpPotions: options?.assumeMpPotions,
  });
  const mpPotionDef =
    potionConfig.enabled && potionConfig.mpPotion ? potionDefByKey(G, potionConfig.mpPotion) : null;
  const hpPotionDef =
    potionConfig.enabled && potionConfig.hpPotion ? potionDefByKey(G, potionConfig.hpPotion) : null;

  const poisonFreqMult = playerPoisonedFrequencyMultiplier(G, potionConfig.poisoned);
  if (poisonFreqMult < 1) {
    scalars.attackFreq *= poisonFreqMult;
  }

  const chaseSkillLines = timedSkills.map((skill) => ({
    key: `skill:${skill.key}`,
    dps: 1,
  }));
  const chaseHitFrequency =
    scalars.attackFreq +
    damagingSkillLineHitFrequency(
      G,
      chaseSkillLines.length > 0 ? chaseSkillLines : undefined,
      splashTargetCount,
    );

  const chaseInput = buildMonsterChaseUptimeInput(G, {
    targetMonsterKey: options?.targetMonsterKey,
    monsterAbilities: mergedMonsterAbilities,
    classKey: options?.classKey,
    gear,
    konamiSkin: options?.konamiSkin,
    assumeFieldgenDampening: options?.assumeFieldgenDampening,
    assumeNightSchedule: options?.assumeNightSchedule,
    monsterLevel: options?.monsterLevel,
    monsterGrow: options?.monsterGrow,
    hitFrequency: chaseHitFrequency,
    playerAbilities: abilities,
    targetImmune: Boolean(target.immune),
    tangledUptime: expectedTangledUptime(G, {
      useSkillRotation: options?.useSkillRotation,
      classKey: options?.classKey ?? "",
      playerLevel: options?.playerLevel ?? 80,
      mainhandWtype: options?.mainhandWtype,
      playerMp: options?.playerMp,
      playerAttackMpCost: options?.playerAttackMpCost,
      mpReduction: options?.mpReduction,
      assumeConsumables: options?.assumeConsumables,
      inventory: options?.inventory,
      gear,
    }),
    frozenUptime: expectedFrozenUptime(G, {
      useSkillRotation: options?.useSkillRotation,
      classKey: options?.classKey ?? "",
      playerLevel: options?.playerLevel ?? 80,
      mainhandWtype: options?.mainhandWtype,
      playerMp: options?.playerMp,
      playerAttackMpCost: options?.playerAttackMpCost,
      mpReduction: options?.mpReduction,
      assumeConsumables: options?.assumeConsumables,
      inventory: options?.inventory,
      gear,
      playerAbilities: abilities,
      playerHitFrequency: chaseHitFrequency,
      targetImmune: Boolean(target.immune),
    }),
    cursedUptime: expectedCursedUptime(G, {
      useSkillRotation: options?.useSkillRotation,
      classKey: options?.classKey ?? "",
      playerLevel: options?.playerLevel ?? 80,
      mainhandWtype: options?.mainhandWtype,
      playerMp: options?.playerMp,
      playerAttackMpCost: options?.playerAttackMpCost,
      mpReduction: options?.mpReduction,
      assumeConsumables: options?.assumeConsumables,
      inventory: options?.inventory,
      gear,
    }),
  });
  const escapistContext = buildEscapistContext(chaseInput);
  const chaseEvent = resolveMonsterChaseUptime(chaseInput);
  const { warpChance: warpOnHit, escapistActive } = chaseEvent;

  const playerOutgoingEvent = createPlayerOutgoingEventSim(G, {
    targetMonsterKey: options?.targetMonsterKey,
    monsterAbilities: mergedMonsterAbilities,
    monsterAttackFrequency,
    monster: combatTarget,
    player: source,
    rng,
    assumeFieldgenDampening: options?.assumeFieldgenDampening,
  });

  const targetIncDmgAmp = createTargetIncDmgAmpEventSim(G, {
    assumeMarked: options?.assumeMarked,
    durationMs,
  });
  if (
    options?.assumeFieldgenDampening &&
    targetShowsFieldgenDampening(G, options?.targetMonsterKey)
  ) {
    targetIncDmgAmp.onCondition("dampened", 0, durationMs);
  }
  const baseTargetAmpMult = incDmgAmpMult(target);
  const auraPlayerCondKeys = collectMonsterAuraPlayerConditionKeys(G, mergedMonsterAbilities);
  let auraIncDmgAmpBonus = 0;
  for (const key of auraPlayerCondKeys) {
    auraIncDmgAmpBonus += conditionIncDmgAmp(G, key);
  }
  const auraHasCursed = auraPlayerCondKeys.includes("cursed");
  const cursedIncDmgAmp = conditionIncDmgAmp(G, "cursed");

  const liveIncomingPlayerAt =
    isEventMode && (source.hp ?? 0) > 0
      ? (tMs: number) => {
          const reflectionAdd = selfBuffReflectionAddAt(tickState, tMs);
          const reflection =
            reflectionAdd > 0
              ? Math.min(reflectionBuffCap(G), Math.max(0, basePlayerReflection + reflectionAdd))
              : capPlayerReflectionDefault(basePlayerReflection);
          const armorAdd = selfBuffArmorAddAt(tickState, tMs);
          const resistanceAdd = selfBuffResistanceAddAt(tickState, tMs);
          const evasionAdd = selfBuffEvasionAddAt(tickState, tMs);
          let incdmgamp = (source.incdmgamp ?? 0) + auraIncDmgAmpBonus;
          // Putrid cursed shares G.conditions.cursed with curse_aura — do not double-count.
          if (!auraHasCursed && playerOutgoingEvent?.isCursedAt(tMs)) {
            incdmgamp += cursedIncDmgAmp;
          }
          return {
            armor: Math.max(0, (source.armor ?? 0) + armorAdd),
            resistance: Math.max(0, (source.resistance ?? 0) + resistanceAdd),
            evasion: Math.min(SERVER_EVASION_CAP, Math.max(0, (source.evasion ?? 0) + evasionAdd)),
            reflection,
            incdmgamp: incdmgamp > 0 ? incdmgamp : undefined,
            hp: source.hp,
          };
        }
      : undefined;

  const loop = {
    t: 0,
    rng,
    sugarrushDuration: sugarrushDurationMs(G),
    poisonousSchedule,
    poisonousUntil: 0,
    nextPcoatAt: 0,
    mpPotionDef,
    hpPotionDef,
    nextPotionAt: 0,
    nextHpPotionAt: 0,
    mpState,
    monsterGoldsteal: Boolean(monsterGoldsteal),
    effectiveMonsterGoldstealFreq,
    nextMonsterGoldstealAt: monsterGoldsteal && effectiveMonsterGoldstealFreq > 0 ? 0 : Infinity,
    monsterAutoFreq: monsterAttackFrequency,
    monsterAutoHitDamage,
    monsterAutoReturnDamage,
    monsterAutoReturnKey,
    monsterAutoReturnLabel,
    monsterLifesteal: combatTarget.lifesteal ?? 0,
    nextMonsterAutoAt:
      monsterAttackFrequency > 0 && (monsterAutoHitDamage > 0 || monsterAutoReturnDamage > 0)
        ? 0
        : Number.POSITIVE_INFINITY,
    onHitBurn: (() => {
      const burn = mergedMonsterAbilities?.burn;
      const attr0 = burn?.attr0 ?? 0;
      if (!burn || !(attr0 > 0) || !(source.hp ?? 0)) return undefined;
      const burnMapMult = options?.mapKey ? mapProcMultipliers(G, options.mapKey).burn : 1;
      return {
        G,
        player: source,
        chancePercent: attr0 * burnMapMult,
        unlimited: burn.unlimited,
        rng,
      };
    })(),
    liveIncomingSwingAt:
      liveIncomingPlayerAt && monsterAttackFrequency > 0
        ? (tMs: number) =>
            timelineIncomingAutoSwing(combatTarget, {
              ...source,
              ...liveIncomingPlayerAt(tMs),
            })
        : undefined,
    liveIncomingPlayerAt,
    monsterAttackMultAt: isEventMode
      ? (tMs: number) => targetIncDmgAmp.multipliersAt(tMs)
      : undefined,
    monsterHealSchedules: buildTimelineMonsterHealSchedules(mergedMonsterAbilities, rng),
    monsterDegenSchedules: buildTimelineMonsterDegenSchedules(mergedMonsterAbilities, rng),
    monsterAbilityHitSchedules: buildTimelineMonsterAbilityHitSchedules(
      G,
      mergedMonsterAbilities,
      combatTarget,
      source,
      rng,
    ),
  };

  const targetAmpMultAt = (time: number) =>
    targetIncDmgAmp.incDmgAmpMultAt(time) / baseTargetAmpMult;
  const onTargetCondition = (key: string, condDurationMs?: number) => {
    targetIncDmgAmp.onCondition(key, loop.t, condDurationMs);
    if (key === "woven") {
      applyWovenProc(G, tickState.targetWoven, loop.t, combatTarget, true);
      const { stacks } = tickState.targetWoven;
      const label = `${G.conditions?.woven?.name ?? "Woven"} ×${stacks}`;
      applyTimelineAura(
        tickState.timelineAuras,
        "woven",
        label,
        "target",
        loop.t,
        tickState.targetWoven.until,
      );
      return;
    }
    const auraDurationMs = condDurationMs ?? conditionDurationMs(G, key);
    if (auraDurationMs <= 0) return;
    const label = G.conditions?.[key as keyof typeof G.conditions]?.name ?? key;
    applyTimelineAura(
      tickState.timelineAuras,
      key,
      label,
      "target",
      loop.t,
      loop.t + auraDurationMs,
    );
  };

  const playerOutgoingMultAt = (time: number) =>
    playerOutgoingEvent?.multipliersAt(time) ?? {
      frequencyMultiplier: 1,
      attackMultiplier: 1,
      skillBlockMultiplier: 1,
    };

  const conditionRule = options?.gearSwapRules?.find((r) => r.trigger.kind === "condition_active");
  const sugarrushSwapProfile =
    conditionRule && conditionRule.trigger.kind === "condition_active"
      ? (() => {
          const swapAbilities = collectGearAbilities(conditionRule.gear, G, options?.classKey);
          const swapBaseFreq = Math.max(0, conditionRule.source.frequency ?? 0);
          return {
            condition: conditionRule.trigger.condition,
            source: conditionRule.source,
            attackBeforeMitigationBase: conditionRule.source.attack ?? 0,
            mitigationMult: mitigationMultiplier(conditionRule.source, target),
            abilities: swapAbilities,
            attackFreq: swapBaseFreq,
            label: conditionRule.label ?? "Weapon swap",
            swapDelayMs: Math.max(0, conditionRule.swapDelayMs ?? 0),
          };
        })()
      : undefined;

  const impactRule = options?.gearSwapRules?.find((r) => r.trigger.kind === "projectile_impact");
  const impactSwapProfile =
    impactRule && impactRule.trigger.kind === "projectile_impact"
      ? {
          scope: impactRule.trigger.scope,
          source: impactRule.source,
          abilities: collectGearAbilities(impactRule.gear, G, options?.classKey),
          label: impactRule.label ?? "Impact swap",
        }
      : undefined;

  const isSugarrushSwapActive = (time: number) => {
    if (!sugarrushSwapProfile) return false;
    const cond = sugarrushSwapProfile.condition;
    if (cond === "sugarrush") {
      return (
        time < tickState.sugarrushUntil &&
        time >= (tickState.sugarrushStartedAt ?? 0) + sugarrushSwapProfile.swapDelayMs
      );
    }
    return (
      time < (tickState.selfBuffFreqUntil[cond] ?? 0) ||
      time < (tickState.selfBuffOutputUntil[cond] ?? 0)
    );
  };

  const currentFreq = (time: number) => {
    let freq = isSugarrushSwapActive(time) ? sugarrushSwapProfile!.attackFreq : scalars.attackFreq;
    freq += chargeBuffEvent?.frequencyBonusAt(time) ?? 0;
    freq += selfBuffFrequencyBonusAt(tickState, time);
    freq *= playerOutgoingMultAt(time).frequencyMultiplier;
    if (time < tickState.sugarrushUntil) freq += sugarrushFrequencyBonus(G);
    freq += killBuffEvent.freqBonus(time);
    return freq;
  };

  const selfBuffOutputMultAt = (time: number) =>
    selfBuffOutputAttackMultAt(tickState, time, classBaseOutput);

  const selfBuffFearScaleAt = (time: number) => {
    if (!isEventMode) return 1;
    if ((target as { "1hp"?: boolean })["1hp"]) return 1;
    if (!(fearMult > 0)) return 1;
    const bonus = selfBuffCourageBonusAt(tickState, time);
    const liveFear = fearFromTargetPack({
      splashTargetCount: options?.splashTargetCount ?? 0,
      targetDamageType: target.damage_type ?? "physical",
      courage: (source.courage ?? 0) + bonus.courage,
      mcourage: (source.mcourage ?? 0) + bonus.mcourage,
      pcourage: (source.pcourage ?? 0) + bonus.pcourage,
    });
    return fearAttackMultiplier(liveFear.fear) / fearMult;
  };

  attackMpCostAt = (time: number) => {
    const deltas: number[] = [];
    if (chargeBuffEvent) deltas.push(chargeBuffEvent.attackMpCostDeltaAt(time));
    if (isEventMode) {
      if (time < tickState.sugarrushUntil) deltas.push(sugarrushAttackMpCostDelta(G));
      deltas.push(selfBuffMpCostDeltaAt(tickState, time));
    }
    return resolveSimAttackMpCost(effectiveAttackMpCost, ...deltas);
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
    mitigationMult,
    forMult,
    konamiLocked,
    comboMult,
    baseAutoHit,
    dynamicMobbingCombo,
    scaledBaseHit,
    attackBeforeMitigationBase,
    attackBeforeMitigation,
    evasionChance,
    reflectionChance,
    missChance,
    avoidChance,
    reflectionSelf: {
      player: {
        resistance: source.resistance,
        rpiercing: source.rpiercing,
        avoidance: source.avoidance,
        incdmgamp: source.incdmgamp,
        "1hp": (source as { "1hp"?: boolean })["1hp"],
      },
      monster: { rpiercing: combatTarget.rpiercing },
    },
    merchantPreCapAttack,
    sneakCooldownMs,
    splashTargetCount,
    splashFactorPerPrimaryHit,
    splashFactorsPerTarget,
    splashAvoidChancesPerTarget,
    splashOneHpPerTarget,
    burnAbility,
    restoreMpAttr0,
    attackShareSkillKey: autoSwing?.skillKey,
    attackShareHitsPerSwing: autoSwing?.hitsPerSwing ?? 1,
    attackShareProcs: autoSwing?.procs ?? true,
    humanoidSkillTarget: Boolean(target.humanoid),
    attackMpCostAt,
    currentFreq,
    sugarrushSwap: sugarrushSwapProfile,
    impactSwap: impactSwapProfile,
    skillCastSwaps: Object.keys(skillCastSwaps).length > 0 ? skillCastSwaps : undefined,
    selfBuffOutputMultAt,
    selfBuffFearScaleAt,
    killBuffEvent,
    playerOutgoingMultAt,
    targetAmpMultAt,
    playerOutgoingEvent: playerOutgoingEvent ?? undefined,
    forcePoison: false,
    sugarrushDuration: loop.sugarrushDuration,
    onTargetCondition,
    purifyStripTrackedAt: (time: number) => targetIncDmgAmp.stripAt(time),
    monsterDisabledAt: (time: number) => targetIncDmgAmp.isMonsterDisabledAt(time),
    warpOnHitChance: warpOnHit,
    warpRepositionMs: chaseEvent.repositionMs,
    escapistActive,
    escapistContext,
  };

  const sim: CombatTimelineSimResult = {
    G,
    source,
    target,
    combatTarget,
    gear,
    options,
    abilities,
    scalars,
    totals: {
      potionHpTotal: 0,
      monsterHealTotal: 0,
      monsterDegenTotal: 0,
      goldStolenTotal: 0,
      chargeBuffFreqIntegral: 0,
    },
    tickState,
    tickCtx,
    loop,
    potionConfig,
    playerOutgoingEvent,
    targetIncDmgAmp,
    chargeBuffEvent,
    killBuffEvent,
    chaseUptime: chaseEvent,
  };

  return { earlyBreakdown: null, sim };
}
