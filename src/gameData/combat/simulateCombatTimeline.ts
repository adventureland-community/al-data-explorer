import { ItemInfo, SlotType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  rollAbilityProcsOnHit,
  collectSplashHitStats,
  totalSplashPerHit,
  tryRollBurnProcOnHit,
  tryRollStunStatProc,
  type ActiveBurn,
} from "./abilityProc";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffFrequencyBonus,
  sugarrushAttackMpCostDeltaWeighted,
  tickBurnDoTs,
  applyFixedConditionDot,
  tickFixedDoTs,
  recordSkillConditionProc,
  type ActiveFixedDot,
} from "./conditionModel";
import { createChargeBuffEventSim } from "./chargeBuffEventSim";
import { nextAutoAttackAt, timelineStepMs } from "./combatTimelineSchedule";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { resolveSimAttackMpCost } from "./skillMpCost";
import {
  incDmgAmpMult,
  playerReflectionReturnDps,
  rogueStackBonusAtHit,
  stunDebuffLine,
  rogueStackMaxFromG,
  onHitSustain,
  targetHasOneHp,
} from "./hitModifiers";
import {
  collectGearAbilities,
  collectSplashIntensities,
  collectUnsimulatedOnHitEffects,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import { applySkillKillMpGain, mentalburstSustainLine } from "./skillSustain";
import {
  potionDefByKey,
  potionSustainLines,
  resolvePotionSimConfig,
  effectivePotionRestore,
} from "./potionsAndElixirs";
import {
  conditionDebuffLine,
  playerPoisonedFrequencyMultiplier,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
} from "./gConditions";
import { resolveBestAutoSwing, type ResolvedAutoSwing } from "./attackShareDps";
import { comboDamageMultiplier } from "./comboMultiplier";
import { collectRotationDebuffLines } from "./targetDebuffs";
import { estimateClassBuffUplift, poisonousBuffSchedule } from "./classBuffDps";
import { rollMpAfterConsume } from "./restoreMp";
import { createKillBuffEventState } from "./killBuffEventSim";
import { createPlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import { createTargetIncDmgAmpEventSim } from "./targetIncDmgAmpEventSim";
import { buildEventSimOverlayLines, mergeEventAbilityLines } from "./eventSimOverlayLines";
import { purifyKillBuffConfig } from "./killBuffDps";
import { merchantHitWithGold } from "./merchantCombat";
import {
  applyMonsterGoldstealHit,
  monsterGoldstealEnabled,
  monsterGoldstealHitLandFactor,
} from "./monsterGoldsteal";
import {
  fearAttackMultiplier,
  fearFromTargetPack,
  INVIS_SNEAK_MULTIPLIER,
  playerDreturnReturnDps,
} from "./fearAndSneak";
import {
  collectSlotGatedTimedSkills,
  collectMerchantThrowTimedSkill,
  type SlotTimedSkill,
} from "./gearSkillDps";
import { collectTimedClassSkills } from "./timedSkillRotation";
import {
  collectEscapistTargetEffects,
  collectSkippedMonsterAbilityEffects,
} from "./monsterAbilityIncoming";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { resolveOutgoingPlayerReflection } from "./outgoingPlayerReflection";
import { buildSplashBreakdown } from "./totalDpsSplash";
import { gSkill } from "./gIndexTypes";
import type { CombatEntity, CombatSimOptions, DpsBreakdown } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

type GearAbilities = ReturnType<typeof collectGearAbilities>;

type EventHitProcResult = {
  extraDamage: number;
  byKey: Record<string, number>;
  sugarrushProc: boolean;
  debuffProcs: Record<string, number>;
};

/** Live HP for server `target.hp > attack` lethal guards during event sim. */
function targetAtHp(target: HitDamageTarget, hp: number): HitDamageTarget {
  return { ...target, hp };
}

function rollEventHitProcs(
  hitDamage: number,
  abilities: GearAbilities,
  rng: () => number,
  args: {
    forcePoison: boolean;
    G: CustomGData;
    mapKey?: string;
    target: HitDamageTarget;
  },
): EventHitProcResult {
  const otherAbilities = { ...abilities };
  delete otherAbilities.burn;
  const procs = rollAbilityProcsOnHit(hitDamage, otherAbilities, rng, {
    forcePoison: args.forcePoison,
    G: args.G,
    mapProc: mapProcMultipliers(args.G, args.mapKey),
    target: args.target,
  });
  return {
    extraDamage: procs.total,
    byKey: procs.byKey,
    sugarrushProc: procs.sugarrushProcs > 0,
    debuffProcs: procs.debuffProcs,
  };
}

function mergeEventHitProcs(
  result: EventHitProcResult,
  abilityTotals: Record<string, number>,
  debuffProcCounts: Record<string, number>,
  onDebuffProc?: (key: string) => void,
): number {
  for (const [key, amount] of Object.entries(result.byKey)) {
    abilityTotals[key] = (abilityTotals[key] ?? 0) + amount;
  }
  for (const [key, count] of Object.entries(result.debuffProcs)) {
    debuffProcCounts[key] = (debuffProcCounts[key] ?? 0) + count;
    if (count > 0) onDebuffProc?.(key);
  }
  return result.extraDamage;
}

function withEventDebuffProcCounts(
  lines: { key: string; label: string; detail: string }[],
  debuffProcCounts: Record<string, number>,
): { key: string; label: string; detail: string }[] {
  return lines.map((line) => ({
    ...line,
    detail:
      debuffProcCounts[line.key] != null
        ? `${line.detail} · ${debuffProcCounts[line.key]} procs rolled`
        : line.detail,
  }));
}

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
      ? [
          ...collectTimedClassSkills(skillSource, target, G, {
            classKey: options.classKey,
            playerLevel: options.playerLevel ?? 80,
            mainhandWtype: options.mainhandWtype,
            playerMp: options.playerMp,
            playerAttackMpCost: skillCollectionAttackMpCost,
            mpReduction: options.mpReduction,
            splashTargetCount: options.splashTargetCount ?? 0,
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
            gear,
            restoreMpAttr0: collectGearAbilities(gear, G, options.classKey).restore_mp?.attr0,
            humanoidSkillTarget: Boolean(target.humanoid),
          }),
          ...collectSlotGatedTimedSkills(
            G,
            gear,
            {
              playerMp: options.playerMp,
              playerAttackMpCost: skillCollectionAttackMpCost,
              mpReduction: options.mpReduction,
            },
            target,
          ),
          ...(options.classKey === "merchant"
            ? [
                collectMerchantThrowTimedSkill(
                  G,
                  {
                    classKey: options.classKey,
                    playerLevel: options.playerLevel,
                    playerMp: options.playerMp,
                    playerAttackMpCost: skillCollectionAttackMpCost,
                    mpReduction: options.mpReduction,
                    inventory: options.inventory,
                    assumeConsumables: options.assumeConsumables,
                    throwItem: options.throwItem,
                    targetImmune: Boolean(target.immune),
                  },
                  target,
                ),
              ].filter((skill): skill is NonNullable<typeof skill> => skill != null)
            : []),
        ]
      : [];
  timedSkills.sort((a, b) => {
    const aUtil = "conditionOnly" in a && a.conditionOnly ? 0 : 1;
    const bUtil = "conditionOnly" in b && b.conditionOnly ? 0 : 1;
    if (aUtil !== bUtil) return aUtil - bUtil;
    return (a.killMpGain ? 0 : 1) - (b.killMpGain ? 0 : 1);
  });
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

  let autoDamage = 0;
  let abilityDamage = 0;
  let monsterHealTotal = 0;
  let splashDamage = 0;
  let sustainHp = 0;
  let manastealMpTotal = 0;
  let potionHpTotal = 0;
  let skillKillMpTotal = 0;
  let restoreMpAutoTotal = 0;
  let restoreMpSkillTotal = 0;
  const restoreMpAttr0 = abilities.restore_mp?.attr0 ?? 0;
  let hits = 0;
  let rogueHitIndex = 0;
  let t = 0;
  let nextAttackAt = 0;
  let burns: ActiveBurn[] = [];
  let fixedDots: ActiveFixedDot[] = [];
  let sugarrushUntil = 0;
  let targetMpRemaining = target.mp;
  const sugarrushDuration = sugarrushDurationMs(G);
  const sugarrushFreqBonus = sugarrushFrequencyBonus(G);
  const abilityTotals: Record<string, number> = {};
  const debuffProcCounts: Record<string, number> = {};
  let goldRemaining = options?.playerGold;
  let remainingHp = target.hp ?? Number.POSITIVE_INFINITY;
  const oneHp = targetHasOneHp(target);
  const monsterAttackFrequency = options?.monsterAttackFrequency ?? target.frequency ?? 0;
  const monsterGoldsteal =
    goldRemaining != null && monsterGoldstealEnabled(G, options?.targetMonsterKey);
  const monsterGoldstealLandFactor =
    monsterGoldsteal && monsterAttackFrequency > 0
      ? monsterGoldstealHitLandFactor(combatTarget, source)
      : 0;
  const effectiveMonsterGoldstealFreq = monsterAttackFrequency * monsterGoldstealLandFactor;
  const merchantPreCapAttack =
    options?.classKey === "merchant" && goldRemaining != null
      ? source.attack * comboMult * attackMultiplier * fearMult
      : null;
  let goldSpentTotal = 0;
  let goldStolenTotal = 0;
  let nextMonsterGoldstealAt = monsterGoldsteal && effectiveMonsterGoldstealFreq > 0 ? 0 : Infinity;
  const sneakCooldownMs =
    options?.useSkillRotation && options.classKey === "rogue"
      ? G.skills.invis?.reuse_cooldown ?? 12_000
      : 0;
  let nextSneakAt = 0;
  let sneakBonusDamage = 0;
  let rogueStackBonusDamage = 0;
  const sneakMult = INVIS_SNEAK_MULTIPLIER;
  let nextPotionAt = 0;
  const potionConfig = resolvePotionSimConfig({
    potionSim: options?.potionSim,
    assumeMpPotions: options?.assumeMpPotions,
  });
  const mpPotionDef =
    potionConfig.enabled && potionConfig.mpPotion ? potionDefByKey(G, potionConfig.mpPotion) : null;
  const hpPotionDef =
    potionConfig.enabled && potionConfig.hpPotion ? potionDefByKey(G, potionConfig.hpPotion) : null;
  let nextHpPotionAt = 0;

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
    if (time < sugarrushUntil) freq += sugarrushFreqBonus;
    freq += killBuffEvent.freqBonus(time);
    return freq;
  };

  while (t < durationMs) {
    playerOutgoingEvent?.tick(t);
    chargeBuffEvent?.tick(t);

    while (
      monsterGoldsteal &&
      goldRemaining != null &&
      effectiveMonsterGoldstealFreq > 0 &&
      t >= nextMonsterGoldstealAt
    ) {
      if (goldRemaining > 0) {
        const stolen = applyMonsterGoldstealHit(goldRemaining, rng);
        goldRemaining = stolen.gold;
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
      sustainHp += restored;
      potionHpTotal += restored;
    }

    const forcePoison = poisonousSchedule != null && t < poisonousUntil;

    for (const skill of timedSkills) {
      if (t >= (nextSkillAt[skill.key] ?? 0)) {
        if (playerOutgoingMultAt(t).skillBlockMultiplier <= 0) {
          nextSkillAt[skill.key] = t + 50;
          continue;
        }
        if ("conditionOnly" in skill && skill.conditionOnly) {
          const castMp = skill.castMp ?? 0;
          if (mpState && castMp > mpState.current) {
            continue;
          }
          const hpBeforeUtility = remainingHp;
          skill.rollDamage(skillSource, target, options, rng);
          const procTarget = targetAtHp(target, hpBeforeUtility);
          recordSkillConditionProc(
            G,
            skill.key,
            0,
            procTarget,
            debuffProcCounts,
            "utility",
            onTargetCondition,
          );
          nextSkillAt[skill.key] = t + skill.cooldownMs;
          continue;
        }

        const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
        if (mpState && castMp > 0 && castMp > mpState.current) {
          continue;
        }
        const mpBeforeSkillCast = mpState?.current;
        let dmg = skill.rollDamage(skillSource, target, options, rng);
        if (mpState && castMp > 0 && mpBeforeSkillCast != null) {
          const baseline = Math.max(0, mpBeforeSkillCast - castMp);
          restoreMpSkillTotal += Math.max(0, mpState.current - baseline);
        }
        if (options?.classKey === "rogue" && !oneHp && dmg > 0) {
          rogueHitIndex += 1;
          const stackBonus = rogueStackBonusAtHit(rogueHitIndex, rogueStackMaxFromG(G)) * hitMult;
          rogueStackBonusDamage += stackBonus;
          dmg += stackBonus;
        }
        const hpBeforeSkill = remainingHp;
        if (dmg > 0 && skill.capDealtDamage) {
          dmg = skill.capDealtDamage(dmg, { remainingHp, oneHp });
        }
        const outputMult = killBuffEvent.outputMult(t);
        if (outputMult !== 1) dmg *= outputMult;
        dmg *= playerOutgoingMultAt(t).attackMultiplier;
        dmg *= targetAmpMultAt(t);
        if (dmg > 0 && skill.procs && comboMult !== 1) {
          dmg *= comboMult;
        }
        if (oneHp && dmg > 0) {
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
        if (throwItemKey === "essenceoffire" && !target.immune) {
          fixedDots = applyFixedConditionDot(fixedDots, G, "eburn");
        }
        if (throwItemKey === "essenceoflife" && !target.immune) {
          fixedDots = applyFixedConditionDot(fixedDots, G, "eheal");
        }

        const mpGain = skill.killMpGain?.(dmg, hpBeforeSkill) ?? null;
        if (mpGain != null) {
          skillKillMpTotal += mpGain;
          applySkillKillMpGain(mpGain, mpState);
        }

        killBuffEvent.onSkillHit(skill.key, dmg, hpBeforeSkill, t);

        if (dmg > 0) {
          const procTarget = targetAtHp(target, hpBeforeSkill);
          recordSkillConditionProc(
            G,
            skill.key,
            dmg,
            procTarget,
            debuffProcCounts,
            "onHit",
            onTargetCondition,
          );
          if (skill.procs) {
            burns = tryRollBurnProcOnHit(burns, dmg, burnAbility, procTarget, G, rng);
            const procResult = rollEventHitProcs(dmg, abilities, rng, {
              forcePoison,
              G,
              mapKey: options?.mapKey,
              target: procTarget,
            });
            tryRollStunStatProc(dmg, source, procTarget, procResult.debuffProcs, rng);
            abilityDamage += mergeEventHitProcs(
              procResult,
              abilityTotals,
              debuffProcCounts,
              onTargetCondition,
            );
            if (procResult.sugarrushProc) {
              sugarrushUntil = Math.max(sugarrushUntil, t + sugarrushDuration);
            }
          }
          playerOutgoingEvent?.onProcHit(t, Boolean(skill.procs));
        }
      }
    }

    while (t >= nextAttackAt) {
      const attackT = nextAttackAt;
      const freq = currentFreq(attackT);
      if (freq <= 0) {
        nextAttackAt = nextAutoAttackAt(attackT, 0);
        continue;
      }

      const evaded = evasionChance > 0 && rng() * 100 < evasionChance;
      const reflected = reflectionChance > 0 && rng() * 100 < reflectionChance;
      const missed =
        (missChance > 0 && rng() * 100 < missChance) ||
        (avoidChance > 0 && rng() * 100 < avoidChance);

      if (!evaded && !missed && !reflected) {
        const variance = 0.9 + rng() * 0.2;
        let hitScale = 1;
        if (merchantPreCapAttack != null && goldRemaining != null) {
          const merchantHit = merchantHitWithGold(merchantPreCapAttack, goldRemaining);
          hitScale = merchantPreCapAttack > 0 ? merchantHit.damage / merchantPreCapAttack : 1;
          goldSpentTotal += merchantHit.goldSpent;
          goldRemaining = merchantHit.goldRemaining;
        }
        const outputMult = killBuffEvent.outputMult(attackT);
        let hit = scaledBaseHit * variance * hitScale * outputMult;
        hit *= playerOutgoingMultAt(attackT).attackMultiplier;
        hit *= targetAmpMultAt(attackT);

        if (sneakCooldownMs > 0 && attackT >= nextSneakAt) {
          sneakBonusDamage += hit * (sneakMult - 1);
          hit *= sneakMult;
          nextSneakAt = attackT + sneakCooldownMs;
        }

        if (source.crit && rng() < source.crit / 100) {
          const critMult = 2 + (source.critdamage ?? 0) / 100;
          hit *= critMult;
          if ((target as { "1hp"?: boolean })["1hp"]) {
            hit = 2;
          }
        } else if ((target as { "1hp"?: boolean })["1hp"]) {
          hit = 1;
        }

        if (options?.classKey === "rogue" && !(target as { "1hp"?: boolean })["1hp"]) {
          rogueHitIndex += 1;
          const stackBonus = rogueStackBonusAtHit(rogueHitIndex, rogueStackMaxFromG(G)) * hitMult;
          rogueStackBonusDamage += stackBonus;
          hit += stackBonus;
        }

        const hpBeforeAuto = remainingHp;
        autoDamage += hit;
        if (hit > 0) {
          remainingHp = Math.max(0, remainingHp - hit);
        }
        killBuffEvent.recordAutoHit(hit, outputMult);
        hits += 1;

        if (mpState && attackMpCostAt(attackT) > 0) {
          const mpReduction =
            options?.mpReduction ?? (source as OutgoingCombatSource).mp_reduction ?? 0;
          const before = mpState.current;
          const spent = (attackMpCostAt(attackT) * (100 - mpReduction)) / 100;
          const baseline = Math.max(0, before - spent);
          mpState.current = rollMpAfterConsume(
            {
              currentMp: before,
              rawMp: attackMpCostAt(attackT),
              maxMp: mpState.max,
              attr0: restoreMpAttr0,
              mpReduction,
              humanoidSkillTarget: false,
            },
            rng,
          );
          restoreMpAutoTotal += Math.max(0, mpState.current - baseline);
        }

        const sustain = onHitSustain(source, hit, hpBeforeAuto, targetMpRemaining);
        sustainHp += sustain.lifestealHp;
        manastealMpTotal += sustain.manastealMp;
        if (sustain.targetMpRemaining != null) {
          targetMpRemaining = sustain.targetMpRemaining;
        }
        if (mpState && sustain.manastealMp > 0) {
          mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
        }

        const procTarget = targetAtHp(target, hpBeforeAuto);
        burns = tryRollBurnProcOnHit(burns, hit, burnAbility, procTarget, G, rng);

        const procResult = rollEventHitProcs(hit, abilities, rng, {
          forcePoison,
          G,
          mapKey: options?.mapKey,
          target: procTarget,
        });
        tryRollStunStatProc(hit, source, procTarget, procResult.debuffProcs, rng);
        abilityDamage += mergeEventHitProcs(
          procResult,
          abilityTotals,
          debuffProcCounts,
          onTargetCondition,
        );
        if (procResult.sugarrushProc) {
          sugarrushUntil = Math.max(sugarrushUntil, attackT + sugarrushDuration);
        }
        if (hit > 0) {
          playerOutgoingEvent?.onProcHit(attackT, true);
        }

        if (splashTargetCount > 0 && splashFactorPerPrimaryHit > 0) {
          splashDamage += hit * splashFactorPerPrimaryHit * splashTargetCount;
        }
      }

      nextAttackAt = nextAutoAttackAt(attackT, freq);
    }

    const stepMs = timelineStepMs(t, durationMs, nextAttackAt);

    const burnTick = tickBurnDoTs(burns, stepMs);
    burns = burnTick.burns;
    abilityDamage += burnTick.damage;
    if (burnTick.damage > 0) {
      abilityTotals.burn = (abilityTotals.burn ?? 0) + burnTick.damage;
      remainingHp = Math.max(0, remainingHp - burnTick.damage);
    }

    const fixedDotTick = tickFixedDoTs(fixedDots, stepMs);
    fixedDots = fixedDotTick.dots;
    if (fixedDotTick.damage > 0) {
      abilityDamage += fixedDotTick.damage;
      abilityTotals.eburn = (abilityTotals.eburn ?? 0) + fixedDotTick.damage;
      remainingHp = Math.max(0, remainingHp - fixedDotTick.damage);
    }
    if (fixedDotTick.heal > 0) {
      monsterHealTotal += fixedDotTick.heal;
      abilityTotals.eheal = (abilityTotals.eheal ?? 0) + fixedDotTick.heal;
      const maxHp = target.hp ?? remainingHp;
      remainingHp = Math.min(maxHp, remainingHp + fixedDotTick.heal);
    }

    killBuffEvent.tick(stepMs, t);

    t += stepMs;
  }

  const seconds = durationMs / 1000;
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
      const buffFreq = chargeBuffFrequencyBonus(abilities, G);
      eventAbilityLines = [
        ...chargeLines.map((line) => ({
          key: line.key,
          label: line.label,
          dps: buffDisplayHit * buffFreq,
          detail: line.detail,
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
