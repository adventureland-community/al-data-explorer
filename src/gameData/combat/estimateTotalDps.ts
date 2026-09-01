import { ItemInfo, SlotType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  applyBurnProc,
  rollAbilityProcsOnHit,
  collectSplashHitStats,
  totalSplashPerHit,
  type ActiveBurn,
} from "./abilityProc";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffFrequencyBonus,
  sugarrushAttackMpCostDeltaWeighted,
  tickBurnDoTs,
} from "./conditionModel";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { resolveSimAttackMpCost } from "./skillMpCost";
import {
  buildSustainLines,
  outgoingReflectionRisk,
  playerReflectionReturnDps,
  rogueStackBonusAtHit,
  stunDebuffLine,
  rogueStackDpsBoost,
  rogueStackMaxFromG,
  onHitSustain,
} from "./hitModifiers";
import {
  collectGearAbilities,
  collectSplashIntensities,
  collectUnsimulatedOnHitEffects,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import { estimateSkillRotationDps } from "./skillRotationDps";
import { estimateSkillSustainLines } from "./skillSustain";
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
import { resolveBestAutoSwing } from "./attackShareDps";
import { applyComboMultiplierToSkillLines, comboDamageMultiplier } from "./comboMultiplier";
import { collectRotationDebuffLines, withAssumedTargetDebuffs } from "./targetDebuffs";
import { immuneTargetDebuffLine, targetIsImmune } from "./targetImmunity";
import { invincibleTargetDebuffLine, targetIsInvincible } from "./targetInvincible";
import { estimateClassBuffUplift, poisonousBuffSchedule } from "./classBuffDps";
import { estimateKillBuffUplift } from "./killBuffDps";
import { averageMerchantPreCapAttack, merchantHitWithGold } from "./merchantCombat";
import {
  applyMonsterGoldstealHit,
  monsterGoldstealEnabled,
  monsterGoldstealHitLandFactor,
} from "./monsterGoldsteal";
import { restoreMpAutoUpliftPerSecond } from "./restoreMp";
import {
  estimateInvisSneakDps,
  fearAttackMultiplier,
  fearFromTargetPack,
  outgoingDreturnRisk,
  playerDreturnReturnDps,
} from "./fearAndSneak";
import {
  estimateSlotGatedSkillDps,
  estimateThrowSkillDps,
  collectSlotGatedTimedSkills,
} from "./gearSkillDps";
import { collectTimedClassSkills } from "./timedSkillRotation";
import {
  monsterAuraPlayerOutgoingImpact,
  estimateIncomingClassBuffModifiers,
  type PlayerAuraResolveContext,
} from "./incomingPlayerModifiers";
import {
  estimateSecondsToKill,
  monsterAbilityPlayerOutgoingImpact,
  monsterDegenPerSecond,
  monsterLifestealHealPerSecond,
  monsterSelfHealPerSecond,
  collectEscapistTargetEffects,
  collectSkippedMonsterAbilityEffects,
  type MonsterAbilityDef,
} from "./monsterAbilityIncoming";
import {
  monsterOnHitPlayerOutgoingImpact,
  monsterPoisonousAttackOutgoingImpact,
} from "./monsterOnHitPlayerDebuffs";
import { isHealAttackWeapon } from "./healAttack";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { mergeMonsterAbilities } from "./serverCombatOverrides";
import { capPlayerReflectionDefault, sustainedPlayerReflection } from "./reflectionCap";
import type { CombatEntity, CombatSimOptions, DpsBreakdown } from "./types";
import type { PlayerStatBucket } from "./applyItemStats";
import type { SkillKey } from "./gIndexTypes";

/** Player combat stats passed as the outgoing attack source (includes MP fields). */
type OutgoingCombatSource = CombatEntity & { mp_cost?: number; mp_reduction?: number };

export type TotalDpsMode = "formulation" | "event";

export type TotalDpsOptions = CombatSimOptions & {
  mode?: TotalDpsMode;
  classKey?: string;
  /** Monster abilities that apply aura debuffs on the player (curse_aura, weakness_aura). */
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  /** Monster type key for server overrides (putrid on gpurplepro, etc.). */
  targetMonsterKey?: string;
  /** Monster auto-attack frequency — poisonous attack → player poisoned uptime. */
  monsterAttackFrequency?: number;
  /** Precomputed aura debuff lines (event sim — attack already adjusted). */
  playerAuraDebuffLines?: DpsBreakdown["debuffLines"];
  /** Loadout context for G-driven aura stat debuffs (weakness str, cursed output). */
  playerAuraResolveContext?: PlayerAuraResolveContext;
  /** Scales skill/ability DPS when monster applies blocked debuffs (event sim). */
  playerMonsterAbilitySkillMultiplier?: number;
  /** Scales auto-attack DPS from monster ability frequencym/blocked debuffs (event sim). */
  playerMonsterAbilityFrequencyMultiplier?: number;
};

/** Player reflection after server caps / Reflective Shield uptime (for return DPS). */
function resolveOutgoingPlayerReflection(
  source: CombatEntity,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options?: TotalDpsOptions,
): number {
  const base = Math.max(0, source.reflection ?? 0);
  if (options?.useSkillRotation && options.classKey) {
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction ?? (source as { mp_reduction?: number }).mp_reduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      gear,
      playerStats: source as unknown as PlayerStatBucket,
    });
    if (mods.reflectionBuffUptime > 0) {
      return sustainedPlayerReflection(base, mods.reflectionBuffUptime, G);
    }
  }
  return capPlayerReflectionDefault(base);
}

function sourceWithMonsterPlayerDebuffs(
  source: CombatEntity,
  monster: HitDamageTarget & Pick<CombatEntity, "hp">,
  G: CustomGData,
  options?: TotalDpsOptions,
): {
  source: CombatEntity;
  playerDebuffLines: DpsBreakdown["debuffLines"];
  skillBlockMultiplier: number;
  monsterAbilityFrequencyMultiplier: number;
} {
  const lines: NonNullable<DpsBreakdown["debuffLines"]> = [];
  let attackMultiplier = 1;
  let monsterAbilityFrequencyMultiplier = 1;
  let skillBlockMultiplier = 1;

  const monsterAbilities = mergeMonsterAbilities(
    options?.targetMonsterKey,
    options?.monsterAbilities,
  );

  if (monsterAbilities) {
    const classKey = options?.classKey as ClassKey | undefined;
    const baseOutput =
      (classKey ? (G.classes?.[classKey] as { output?: number } | undefined) : undefined)?.output ??
      100;
    const aura = monsterAuraPlayerOutgoingImpact(
      G,
      monsterAbilities,
      baseOutput,
      options?.playerAuraResolveContext,
    );
    if (aura.lines.length > 0) {
      lines.push(...aura.lines);
    }
    attackMultiplier *= aura.attackMultiplier;

    const abilityDebuff = monsterAbilityPlayerOutgoingImpact(
      G,
      monsterAbilities,
      source,
      monster as CombatEntity,
    );
    if (abilityDebuff.lines.length > 0) {
      lines.push(...abilityDebuff.lines);
    }
    monsterAbilityFrequencyMultiplier *= abilityDebuff.frequencyMultiplier;
    attackMultiplier *= abilityDebuff.attackMultiplier;
    skillBlockMultiplier *= abilityDebuff.skillBlockMultiplier;

    const hitFreq = source.frequency ?? 0;
    const onHitDebuff = monsterOnHitPlayerOutgoingImpact(
      G,
      monsterAbilities,
      hitFreq,
      options?.targetMonsterKey,
      source,
    );
    if (onHitDebuff.lines.length > 0) {
      lines.push(...onHitDebuff.lines);
    }
    monsterAbilityFrequencyMultiplier *= onHitDebuff.frequencyMultiplier;
    attackMultiplier *= onHitDebuff.attackMultiplier;
    skillBlockMultiplier *= onHitDebuff.skillBlockMultiplier;
  }

  const poisonousAttack = monsterPoisonousAttackOutgoingImpact(
    G,
    options?.targetMonsterKey,
    options?.monsterAttackFrequency ?? 0,
    source,
  );
  if (poisonousAttack.lines.length > 0) {
    lines.push(...poisonousAttack.lines);
  }
  monsterAbilityFrequencyMultiplier *= poisonousAttack.frequencyMultiplier;
  attackMultiplier *= poisonousAttack.attackMultiplier;
  skillBlockMultiplier *= poisonousAttack.skillBlockMultiplier;

  if (
    attackMultiplier === 1 &&
    monsterAbilityFrequencyMultiplier === 1 &&
    skillBlockMultiplier === 1 &&
    lines.length === 0
  ) {
    return {
      source,
      playerDebuffLines: undefined,
      skillBlockMultiplier: 1,
      monsterAbilityFrequencyMultiplier: 1,
    };
  }

  return {
    source:
      attackMultiplier !== 1
        ? { ...source, attack: Math.round(source.attack * attackMultiplier) }
        : source,
    playerDebuffLines: lines.length > 0 ? lines : undefined,
    skillBlockMultiplier,
    monsterAbilityFrequencyMultiplier,
  };
}

function buildSplashBreakdown(
  source: CombatEntity,
  target: Pick<CombatEntity, "armor" | "resistance">,
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  options: TotalDpsOptions | undefined,
  freq: number,
  primaryHitDamage: number,
): {
  splashDps: number;
  splashLines: DpsBreakdown["splashLines"];
  unsimulatedEffects: DpsBreakdown["unsimulatedEffects"];
} {
  const splashTargetCount = options?.splashTargetCount ?? 0;
  const intensities = collectSplashIntensities(gear, G, options?.classKey, source.damage_type);
  const splashStats = collectSplashHitStats(source, target, intensities, primaryHitDamage);
  const perHit = totalSplashPerHit(splashStats);

  if (splashTargetCount <= 0 || perHit <= 0 || freq <= 0) {
    return {
      splashDps: 0,
      splashLines: undefined,
      unsimulatedEffects: collectUnsimulatedOnHitEffects(
        gear,
        G,
        options?.classKey,
        source.damage_type,
        0,
        options?.assumeChargeBuffs,
        options?.useSkillRotation,
      ),
    };
  }

  const splashDps = freq * splashTargetCount * perHit;
  const splashLines = splashStats.map((row) => ({
    key: row.key,
    label: row.label,
    dps: freq * splashTargetCount * row.damagePerTarget,
    detail: `${splashTargetCount} nearby · radius ${row.radius.toFixed(
      1,
    )} · ${row.damagePerTarget.toFixed(1)} dmg/hit/target`,
  }));

  return { splashDps, splashLines, unsimulatedEffects: undefined };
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
  let attackFreq = baseFreq;
  let attackMultiplier = 1;
  let classBuffCourage = { courage: 0, mcourage: 0, pcourage: 0 };
  let effectiveAttackMpCost =
    options?.playerAttackMpCost ?? (source as OutgoingCombatSource).mp_cost ?? 1;
  if (options?.assumeChargeBuffs) {
    attackFreq += chargeBuffFrequencyBonus(abilities, G);
    effectiveAttackMpCost = resolveSimAttackMpCost(
      effectiveAttackMpCost,
      chargeBuffAttackMpCostDelta(abilities, G),
    );
  }
  if (abilities.sugarrush && (abilities.sugarrush.attr0 ?? 0) > 0) {
    effectiveAttackMpCost = resolveSimAttackMpCost(
      effectiveAttackMpCost,
      sugarrushAttackMpCostDeltaWeighted(abilities.sugarrush.attr0, durationMs, G),
    );
  }
  if (options?.useSkillRotation && options.classKey) {
    const classBuff = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput:
        (G.classes?.[options.classKey as ClassKey] as { output?: number } | undefined)?.output ??
        100,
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
  if (options?.useSkillRotation && options.classKey) {
    const swing = resolveBestAutoSwing(source, target, G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      mainhandWtype: options.mainhandWtype,
      splashTargetCount: options.splashTargetCount ?? 0,
      gear,
      simOptions: options,
    });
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
            playerAttackMpCost: effectiveAttackMpCost,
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
              playerAttackMpCost: effectiveAttackMpCost,
              mpReduction: options.mpReduction,
            },
            target,
          ),
        ]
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
          playerAttackMpCost: effectiveAttackMpCost,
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
  let splashDamage = 0;
  let sustainHp = 0;
  let sustainMp = 0;
  let potionHpTotal = 0;
  let potionMpTotal = 0;
  let mentalburstMpTotal = 0;
  let hits = 0;
  let rogueHitIndex = 0;
  let t = 0;
  let nextAttackAt = 0;
  let burns: ActiveBurn[] = [];
  let sugarrushUntil = 0;
  let targetMpRemaining = target.mp;
  const sugarrushDuration = sugarrushDurationMs(G);
  const sugarrushFreqBonus = sugarrushFrequencyBonus(G);
  const abilityTotals: Record<string, number> = {};
  const debuffProcCounts: Record<string, number> = {};
  let goldRemaining = options?.playerGold;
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
  const sneakMult = 1.25;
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

  const currentFreq = () => (t < sugarrushUntil ? attackFreq + sugarrushFreqBonus : attackFreq);

  while (t < durationMs) {
    const stepMs = Math.min(50, durationMs - t, nextAttackAt > t ? nextAttackAt - t : 50);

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

    const burnTick = tickBurnDoTs(burns, stepMs);
    burns = burnTick.burns;
    abilityDamage += burnTick.damage;
    if (burnTick.damage > 0) {
      abilityTotals.burn = (abilityTotals.burn ?? 0) + burnTick.damage;
    }

    if (poisonousSchedule && t >= nextPcoatAt) {
      poisonousUntil = t + poisonousSchedule.durationMs;
      nextPcoatAt = t + poisonousSchedule.cooldownMs;
    }

    if (mpPotionDef && mpState && t >= nextPotionAt) {
      const restored = effectivePotionRestore(mpPotionDef, G, potionConfig.poisoned);
      mpState.current = Math.min(mpState.max, mpState.current + restored);
      nextPotionAt = t + mpPotionDef.cooldownMs;
      sustainMp += restored;
      potionMpTotal += restored;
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
        let dmg = skill.rollDamage(skillSource, target, options, rng);
        if (dmg > 0 && skill.procs && comboMult !== 1) {
          dmg *= comboMult;
        }
        abilityDamage += dmg;
        abilityTotals[`skill:${skill.key}`] = (abilityTotals[`skill:${skill.key}`] ?? 0) + dmg;
        nextSkillAt[skill.key] = t + skill.cooldownMs;

        if (
          skill.key === "mentalburst" &&
          dmg > 0 &&
          target.hp != null &&
          target.hp > 0 &&
          dmg >= target.hp
        ) {
          const mpGain = target.hp;
          mentalburstMpTotal += mpGain;
          sustainMp += mpGain;
          if (mpState) {
            mpState.current = Math.min(mpState.max, mpState.current + mpGain);
          }
        }

        if (dmg > 0 && skill.procs) {
          const otherAbilities = { ...abilities };
          delete otherAbilities.burn;
          const procs = rollAbilityProcsOnHit(dmg, otherAbilities, rng, {
            forcePoison,
            G,
            mapProc: mapProcMultipliers(G, options?.mapKey),
            target,
          });
          abilityDamage += procs.total;
          for (const [key, amount] of Object.entries(procs.byKey)) {
            abilityTotals[key] = (abilityTotals[key] ?? 0) + amount;
          }
          if (procs.sugarrushProcs > 0) {
            sugarrushUntil = Math.max(sugarrushUntil, t + sugarrushDuration);
          }
          for (const [key, count] of Object.entries(procs.debuffProcs)) {
            debuffProcCounts[key] = (debuffProcCounts[key] ?? 0) + count;
          }
        }
      }
    }

    if (t >= nextAttackAt) {
      const freq = currentFreq();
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
        let hit = scaledBaseHit * variance * hitScale;

        if (sneakCooldownMs > 0 && t >= nextSneakAt) {
          hit *= sneakMult;
          nextSneakAt = t + sneakCooldownMs;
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
          hit += rogueStackBonusAtHit(rogueHitIndex, rogueStackMaxFromG(G)) * hitMult;
        }

        autoDamage += hit;
        hits += 1;

        const sustain = onHitSustain(source, hit, target.hp, targetMpRemaining);
        sustainHp += sustain.lifestealHp;
        sustainMp += sustain.manastealMp;
        if (sustain.targetMpRemaining != null) {
          targetMpRemaining = sustain.targetMpRemaining;
        }
        if (mpState && sustain.manastealMp > 0) {
          mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
        }

        if (burnAbility && burnAbility.attr0 > 0 && rng() < burnAbility.attr0 / 100) {
          burns = applyBurnProc(burns, hit, burnAbility.unlimited, target, G, rng);
        }

        const otherAbilities = { ...abilities };
        delete otherAbilities.burn;
        const procs = rollAbilityProcsOnHit(hit, otherAbilities, rng, {
          forcePoison,
          G,
          mapProc: mapProcMultipliers(G, options?.mapKey),
          target,
        });
        abilityDamage += procs.total;
        for (const [key, amount] of Object.entries(procs.byKey)) {
          abilityTotals[key] = (abilityTotals[key] ?? 0) + amount;
        }
        if (procs.sugarrushProcs > 0) {
          sugarrushUntil = Math.max(sugarrushUntil, t + sugarrushDuration);
        }
        for (const [key, count] of Object.entries(procs.debuffProcs)) {
          debuffProcCounts[key] = (debuffProcCounts[key] ?? 0) + count;
        }

        if (splashTargetCount > 0 && splashFactorPerPrimaryHit > 0) {
          splashDamage += hit * splashFactorPerPrimaryHit * splashTargetCount;
        }
      }

      nextAttackAt = t + 1000 / freq;
    }

    t += stepMs;
  }

  const seconds = durationMs / 1000;
  const autoAttackDps = autoDamage / seconds;
  const abilityDps = abilityDamage / seconds;
  const splashDps = splashDamage / seconds;

  const abilityLines = Object.entries(abilityTotals).map(([key, total]) => {
    const skillKey = key.startsWith("skill:") ? key.slice("skill:".length) : null;
    const skillName = skillKey ? G.skills[skillKey as SkillKey]?.name ?? skillKey : key;
    return {
      key,
      label: skillName,
      dps: total / seconds,
      detail:
        key === "burn"
          ? "Event sim DoT ticks"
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
    ...rotationDebuffs,
    ...staticDebuffs.map((line) => ({
      ...line,
      detail:
        debuffProcCounts[line.key] != null
          ? `${line.detail} · ${debuffProcCounts[line.key]} procs rolled`
          : line.detail,
    })),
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

  const sustainLines: DpsBreakdown["sustainLines"] = [];
  const lifestealHp = sustainHp - potionHpTotal;
  const manastealMp = sustainMp - potionMpTotal - mentalburstMpTotal;
  if (lifestealHp > 0) {
    sustainLines.push({
      key: "lifesteal",
      label: "Lifesteal",
      perSecond: lifestealHp / seconds,
      detail: `${source.lifesteal ?? 0}% · event sim`,
    });
  }
  if (manastealMp > 0) {
    sustainLines.push({
      key: "manasteal",
      label: "Manasteal",
      perSecond: manastealMp / seconds,
      detail: `${source.manasteal ?? 0}% · event sim`,
    });
  }
  if (mentalburstMpTotal > 0) {
    sustainLines.push({
      key: "mentalburst",
      label: "Mental Burst",
      perSecond: mentalburstMpTotal / seconds,
      detail: `+${mentalburstMpTotal.toFixed(0)} MP on kill · event sim`,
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
  const eventAbilityLines = [...abilityLines];
  if (eventReflectReturn) {
    eventAbilityLines.push({
      key: "reflection_return",
      label: "Reflection return",
      dps: eventReflectDps,
      detail: eventReflectReturn.detail,
    });
  }
  if (eventDreturnReturn) {
    eventAbilityLines.push({
      key: "dreturn_return",
      label: "Damage return",
      dps: eventDreturnDps,
      detail: eventDreturnReturn.detail,
    });
  }
  const eventReturnDps = eventReflectDps + eventDreturnDps;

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
    totalDps: scaledEventAutoDps + scaledEventAbilityDps + scaledEventSplashDps + eventReturnDps,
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

/** Formulation + ability uplift + optional splash targets. */
export function estimateTotalDps(
  source: CombatEntity,
  target: HitDamageTarget & Pick<CombatEntity, "hp">,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options?: TotalDpsOptions,
): DpsBreakdown {
  if (isHealAttackWeapon(G, gear)) {
    const mainName = gear.mainhand?.name ?? "heal weapon";
    const gItem = G.items[mainName as keyof CustomGData["items"]];
    return {
      hitDamage: 0,
      mitigationMult: 1,
      autoAttackDps: 0,
      abilityDps: 0,
      abilityLines: [
        {
          key: "heal_weapon",
          label: gItem?.name ?? mainName,
          dps: 0,
          detail:
            "Heal attacks restore HP instead of dealing damage — 0 DPS vs monsters (server cupid / damage_type heal)",
        },
      ],
      totalDps: 0,
      hitsToKill: null,
      secondsToKill: null,
    };
  }

  const effectiveTarget = withAssumedTargetDebuffs(target, G, options) as CombatEntity;
  const {
    source: auraAdjustedSource,
    playerDebuffLines: auraPlayerDebuffLines,
    skillBlockMultiplier,
    monsterAbilityFrequencyMultiplier,
  } = sourceWithMonsterPlayerDebuffs(source, target, G, {
    ...options,
    monsterAttackFrequency:
      options?.monsterAttackFrequency ?? (target as CombatEntity).frequency ?? 0,
  });

  if (options?.mode === "event") {
    return simulateCombatTimeline(auraAdjustedSource, effectiveTarget, gear, G, {
      ...options,
      playerAuraDebuffLines: auraPlayerDebuffLines,
      playerMonsterAbilitySkillMultiplier: skillBlockMultiplier,
      playerMonsterAbilityFrequencyMultiplier: monsterAbilityFrequencyMultiplier,
    });
  }

  source = auraAdjustedSource;

  const simDurationMs = options?.durationMs ?? 30_000;
  const abilities = collectGearAbilities(gear, G, options?.classKey);
  let freq = source.frequency ?? 0;
  if (options?.assumeChargeBuffs) {
    freq += chargeBuffFrequencyBonus(abilities, G);
  }

  const {
    damage: plainHitDamage,
    damageBeforeReflection: plainDamageBeforeReflection,
    mitigationMult: plainMitigation,
  } = estimateHitDamage(source, effectiveTarget, options);
  let hitDamage = plainHitDamage;
  let hitDamageBeforeReflection = plainDamageBeforeReflection;
  let mitigationMult = plainMitigation;
  const abilityLinesExtra: { key: string; label: string; dps: number; detail?: string }[] = [];

  if (options?.useSkillRotation && options.classKey) {
    const swing = resolveBestAutoSwing(source, effectiveTarget, G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      mainhandWtype: options.mainhandWtype,
      splashTargetCount: options.splashTargetCount ?? 0,
      gear,
      simOptions: options,
    });
    hitDamage = swing.perSwingDamage;
    hitDamageBeforeReflection = swing.damageBeforeReflection;
    mitigationMult = swing.mitigationMult;
    if (swing.skillKey && swing.perSwingDamage > plainHitDamage) {
      abilityLinesExtra.push({
        key: `skill:${swing.skillKey}`,
        label: swing.skillLabel ?? swing.skillKey,
        dps: 0,
        detail: swing.skillDetail,
      });
    }
  }

  const comboMult = comboDamageMultiplier(options?.comboStacks ?? 1, source.attack);
  if (comboMult > 1) {
    hitDamage *= comboMult;
    hitDamageBeforeReflection *= comboMult;
    abilityLinesExtra.push({
      key: "combo",
      label: "Mobbing combo",
      dps: 0,
      detail: `${options?.comboStacks ?? 1} stacks · ${comboMult.toFixed(2)}× attack`,
    });
  }

  let classBuffForFear: ReturnType<typeof estimateClassBuffUplift> | undefined;
  if (options?.useSkillRotation && options.classKey) {
    const baseOutput =
      (G.classes?.[options.classKey as ClassKey] as { output?: number } | undefined)?.output ?? 100;
    // Courage bonuses must land before fear; freq/output applied after hit damage is finalized.
    classBuffForFear = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput,
      autoAttackDps: 0,
      hitDamage: 0,
    });
  }

  const fearInfo = fearFromTargetPack({
    splashTargetCount: options?.splashTargetCount ?? 0,
    targetDamageType: effectiveTarget.damage_type ?? "physical",
    courage: (source.courage ?? 0) + (classBuffForFear?.courageBonus ?? 0),
    mcourage: (source.mcourage ?? 0) + (classBuffForFear?.mcourageBonus ?? 0),
    pcourage: (source.pcourage ?? 0) + (classBuffForFear?.pcourageBonus ?? 0),
  });
  const fearMult = (effectiveTarget as { "1hp"?: boolean })["1hp"]
    ? 1
    : fearAttackMultiplier(fearInfo.fear);
  if (fearMult < 1) {
    hitDamage *= fearMult;
    hitDamageBeforeReflection *= fearMult;
    abilityLinesExtra.push({
      key: "fear",
      label: "Fear",
      dps: 0,
      detail: `${fearInfo.targetCount} targets − ${fearInfo.courageBudget} courage → fear ${fearInfo.fear} · ${fearMult}× attack`,
    });
  }

  if (targetIsInvincible(effectiveTarget)) {
    hitDamage = 0;
    hitDamageBeforeReflection = 0;
  }

  let autoAttackDps = hitDamage * freq;
  let attackMultFromBuff = 1;
  let effectiveAttackMpCost =
    options?.playerAttackMpCost ?? (source as OutgoingCombatSource).mp_cost ?? 1;
  if (options?.assumeChargeBuffs) {
    effectiveAttackMpCost = resolveSimAttackMpCost(
      effectiveAttackMpCost,
      chargeBuffAttackMpCostDelta(abilities, G),
    );
  }
  if (abilities.sugarrush && (abilities.sugarrush.attr0 ?? 0) > 0) {
    effectiveAttackMpCost = resolveSimAttackMpCost(
      effectiveAttackMpCost,
      sugarrushAttackMpCostDeltaWeighted(abilities.sugarrush.attr0, simDurationMs, G),
    );
  }

  if (options?.useSkillRotation && options.classKey) {
    const baseOutput =
      (G.classes?.[options.classKey as ClassKey] as { output?: number } | undefined)?.output ?? 100;
    const classBuff = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput,
      autoAttackDps,
      hitDamage,
    });
    if (classBuff.frequencyBonus > 0) {
      freq += classBuff.frequencyBonus;
      autoAttackDps = hitDamage * freq;
    }
    if (classBuff.attackMultiplier > 1) {
      attackMultFromBuff = classBuff.attackMultiplier;
      autoAttackDps *= classBuff.attackMultiplier;
    }
    if (classBuff.attackMpCostDelta !== 0) {
      effectiveAttackMpCost = resolveSimAttackMpCost(
        effectiveAttackMpCost,
        classBuff.attackMpCostDelta,
      );
    }
    for (const line of classBuff.lines) {
      abilityLinesExtra.push(line);
    }

    const killBuff = estimateKillBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: options.mpReduction,
      useSkillRotation: options.useSkillRotation,
      targetHp: effectiveTarget.hp,
      baseOutput,
      autoAttackDps,
      hitDamage,
      simOptions: options,
      target: effectiveTarget,
    });
    if (killBuff.frequencyBonus > 0) {
      freq += killBuff.frequencyBonus;
      autoAttackDps = hitDamage * freq * attackMultFromBuff;
    }
    if (killBuff.attackMultiplier > 1) {
      attackMultFromBuff *= killBuff.attackMultiplier;
      autoAttackDps = hitDamage * freq * attackMultFromBuff;
    }
    for (const line of killBuff.lines) {
      abilityLinesExtra.push(line);
    }
  }

  const potionConfig = resolvePotionSimConfig(options);
  const poisonFreqMult = playerPoisonedFrequencyMultiplier(G, potionConfig.poisoned);
  if (poisonFreqMult < 1) {
    freq *= poisonFreqMult;
    autoAttackDps = hitDamage * freq * attackMultFromBuff;
  }

  let merchantGoldRisk: { perSecond: number; detail: string } | undefined;
  if (
    options?.classKey === "merchant" &&
    options.playerGold != null &&
    freq > 0 &&
    source.attack > 0
  ) {
    const preCapAttack = source.attack * comboMult * attackMultFromBuff * fearMult;
    const monsterAttackFrequency = options.monsterAttackFrequency ?? effectiveTarget.frequency ?? 0;
    const incomingGoldsteal = monsterGoldstealEnabled(G, options.targetMonsterKey);
    const goldstealLandFactor =
      incomingGoldsteal && monsterAttackFrequency > 0
        ? monsterGoldstealHitLandFactor(effectiveTarget, source)
        : 0;
    const { avgPreCapAttack, merchantGoldSpent, goldStolenTotal } = averageMerchantPreCapAttack(
      preCapAttack,
      freq,
      options.playerGold,
      simDurationMs,
      incomingGoldsteal && monsterAttackFrequency > 0 && goldstealLandFactor > 0
        ? {
            monsterAttackFrequency: monsterAttackFrequency * goldstealLandFactor,
            monsterGoldsteal: true,
          }
        : undefined,
    );
    if (preCapAttack > 0 && avgPreCapAttack < preCapAttack) {
      hitDamage *= avgPreCapAttack / preCapAttack;
      hitDamageBeforeReflection *= avgPreCapAttack / preCapAttack;
      autoAttackDps = hitDamage * freq;
    }
    const goldDrainTotal = merchantGoldSpent + goldStolenTotal;
    merchantGoldRisk = {
      perSecond: goldDrainTotal / (simDurationMs / 1000),
      detail:
        goldStolenTotal > 0
          ? `~${merchantGoldSpent.toFixed(0)} spent + ~${goldStolenTotal.toFixed(0)} stolen / ${(
              simDurationMs / 1000
            ).toFixed(0)}s (${options.playerGold.toLocaleString()} pool)`
          : `~${merchantGoldSpent.toFixed(0)} gold / ${(simDurationMs / 1000).toFixed(
              0,
            )}s (${options.playerGold.toLocaleString()} pool)`,
    };
  }

  const rogueBoost = rogueStackDpsBoost({
    classKey: options?.classKey,
    frequency: freq,
    hitDamage,
    sourceAttack: source.attack,
    simDurationMs,
    stackMax: rogueStackMaxFromG(G),
  });
  if (rogueBoost) {
    autoAttackDps += rogueBoost.dps;
    abilityLinesExtra.push({
      key: "stack",
      label: "Rogue stack",
      dps: rogueBoost.dps,
      detail: rogueBoost.detail,
    });
  }

  const sneak = estimateInvisSneakDps({
    classKey: options?.classKey,
    useSkillRotation: options?.useSkillRotation,
    hitDamage: (effectiveTarget as { "1hp"?: boolean })["1hp"] ? 0 : hitDamage,
    reuseCooldownMs: G.skills.invis?.reuse_cooldown,
  });
  if (sneak) {
    autoAttackDps += sneak.dps;
    abilityLinesExtra.push({
      key: "skill:invis",
      label: G.skills.invis?.name ?? "Assassin's Smoke",
      dps: sneak.dps,
      detail: sneak.detail,
    });
  }

  // Server calculate_player_stats: output buffs + fear scale attacker.attack before skills/procs.
  // Burn intensity uses mitigated expected hit (complete_attack → add_condition burned), not raw attack.
  const attackStatMult = attackMultFromBuff * fearMult;
  const abilityHitDamage = hitDamage * attackMultFromBuff;

  const { abilityDps, lines, debuffLines } = estimateAbilityDps(
    attackStatMult !== 1 ? { ...source, attack: source.attack * attackStatMult } : source,
    effectiveTarget,
    abilities,
    {
      simDurationMs,
      G,
      mapProc: mapProcMultipliers(G, options?.mapKey),
      hitDamage: abilityHitDamage,
    },
  );

  let skillDps = 0;
  let skillLines: DpsBreakdown["abilityLines"] = [];
  let skillUnsimulated: DpsBreakdown["unsimulatedEffects"];
  if (options?.useSkillRotation && options.classKey) {
    // Server calculate_player_stats bakes output + fear into attacker.attack before skills.
    const skillSource =
      attackStatMult !== 1 ? { ...source, attack: source.attack * attackStatMult } : source;
    const rotation = estimateSkillRotationDps(skillSource, effectiveTarget, G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      mainhandWtype: options.mainhandWtype,
      playerMp: options.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: options.mpReduction,
      splashTargetCount: options.splashTargetCount ?? 0,
      manasteal: source.manasteal,
      autoHitDamage: hitDamage * attackMultFromBuff,
      autoFrequency: freq,
      targetHp: effectiveTarget.hp,
      targetMp: effectiveTarget.mp,
      simDurationMs,
      simOptions: options,
      assumeConsumables: options?.assumeConsumables,
      inventory: options?.inventory,
      gear,
      restoreMpAttr0: abilities.restore_mp?.attr0,
      humanoidSkillTarget: Boolean(effectiveTarget.humanoid),
    });
    skillDps = rotation.skillDps;
    skillLines = rotation.lines;
    if (rotation.unsimulated.length > 0) {
      skillUnsimulated = rotation.unsimulated;
    }

    const slotSkills = estimateSlotGatedSkillDps(effectiveTarget, G, gear, {
      playerMp: options.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: options.mpReduction,
      simOptions: options,
    });
    skillDps += slotSkills.skillDps;
    skillLines = [...skillLines, ...slotSkills.lines];

    const throwSkills = estimateThrowSkillDps(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: options.mpReduction,
      inventory: options.inventory,
      assumeConsumables: options.assumeConsumables,
      throwItem: options.throwItem,
      targetImmune: Boolean(effectiveTarget.immune),
    });
    skillDps += throwSkills.skillDps;
    skillLines = [...skillLines, ...throwSkills.lines];

    // complete_attack: combo_m only when info.procs (G.skills[atype].procs).
    if (comboMult !== 1 && skillLines.length > 0) {
      const scaled = applyComboMultiplierToSkillLines(G, skillLines, comboMult);
      skillLines = scaled.lines;
      skillDps = scaled.skillDps;
    }
  }

  const allDebuffs = collectRotationDebuffLines(G, source, options, skillLines, stunDebuffLine);
  allDebuffs.push(...debuffLines);
  if (auraPlayerDebuffLines?.length) {
    allDebuffs.push(...auraPlayerDebuffLines);
  }
  if (targetIsImmune(effectiveTarget) && options?.useSkillRotation) {
    allDebuffs.push(immuneTargetDebuffLine());
  }
  if (targetIsInvincible(effectiveTarget)) {
    allDebuffs.push(invincibleTargetDebuffLine(G));
  }
  if (potionConfig.poisoned) {
    allDebuffs.push(
      conditionDebuffLine(
        G,
        "poisoned",
        `player debuff · ${(poisonFreqMult * 100).toFixed(0)}% attack speed`,
      ),
    );
  }

  const { splashDps, splashLines, unsimulatedEffects } = buildSplashBreakdown(
    source,
    effectiveTarget,
    gear,
    G,
    options,
    freq,
    hitDamage,
  );
  const sustainLines = buildSustainLines(source, hitDamage, freq, effectiveTarget.hp, {
    targetMp: effectiveTarget.mp,
    durationMs: simDurationMs,
  });
  const potionLines = potionSustainLines(G, resolvePotionSimConfig(options));
  const skillSustain = estimateSkillSustainLines(source, effectiveTarget, G, {
    classKey: options?.classKey,
    playerLevel: options?.playerLevel,
    playerMp: options?.playerMp,
    playerAttackMpCost: effectiveAttackMpCost,
    mpReduction: options?.mpReduction,
    useSkillRotation: options?.useSkillRotation,
    assumeConsumables: options?.assumeConsumables,
    inventory: options?.inventory,
    mainhandWtype: options?.mainhandWtype,
    simOptions: options,
  });
  const mergedSustain = [...sustainLines, ...potionLines, ...skillSustain];
  const restoreMp = abilities.restore_mp;
  if (restoreMp && (restoreMp.attr0 ?? 0) > 0) {
    const attackMp = effectiveAttackMpCost;
    const uplift = restoreMpAutoUpliftPerSecond({
      attr0: restoreMp.attr0,
      attackMpCost: attackMp,
      frequency: freq,
      mpReduction: options?.mpReduction ?? (source as OutgoingCombatSource).mp_reduction,
    });
    if (uplift) {
      mergedSustain.push({
        key: "ability-restore_mp",
        label: "Restore MP",
        perSecond: uplift.perSecond,
        detail: uplift.detail,
      });
    }
  }
  const reflectionRisk = outgoingReflectionRisk(
    source,
    effectiveTarget,
    hitDamageBeforeReflection,
    freq,
  );
  const dreturnRisk = outgoingDreturnRisk(source, effectiveTarget, freq, {
    attackBeforeMitigation: source.attack * comboMult * attackMultFromBuff * fearMult,
  });
  const riskLines = [
    ...(reflectionRisk
      ? [
          {
            key: "reflection",
            label: "Reflect risk",
            perSecond: reflectionRisk.perSecond,
            detail: reflectionRisk.detail,
          },
        ]
      : []),
    ...(dreturnRisk
      ? [
          {
            key: "dreturn",
            label: "Damage return",
            perSecond: dreturnRisk.perSecond,
            detail: dreturnRisk.detail,
          },
        ]
      : []),
    ...(merchantGoldRisk
      ? [
          {
            key: "gold",
            label: "Gold cost",
            perSecond: merchantGoldRisk.perSecond,
            detail: merchantGoldRisk.detail,
          },
        ]
      : []),
  ];
  const riskLinesOut = riskLines.length > 0 ? riskLines : undefined;

  if (options?.assumeChargeBuffs && chargeBuffFrequencyBonus(abilities, G) > 0) {
    const buffFreq = chargeBuffFrequencyBonus(abilities, G);
    const buffKey = abilities.xpower ? "xpower" : "power";
    const mpDelta = chargeBuffAttackMpCostDelta(abilities, G);
    const mpDetail = mpDelta !== 0 ? ` · ${mpDelta > 0 ? "+" : ""}${mpDelta} attack mp_cost` : "";
    lines.unshift({
      key: buffKey,
      label: `${buffKey} buff`,
      dps: hitDamage * buffFreq,
      detail: `+${buffFreq} frequency${mpDetail} (charge ability assumed active)`,
    });
  }

  let scaledAutoAttackDps = autoAttackDps * monsterAbilityFrequencyMultiplier;
  let scaledAbilityDps = abilityDps * skillBlockMultiplier;
  let scaledSkillDps = skillDps * skillBlockMultiplier;
  let scaledSplashDps = splashDps * skillBlockMultiplier;

  let totalDps = scaledAutoAttackDps + scaledAbilityDps + scaledSkillDps + scaledSplashDps;

  const reflectReflection = resolveOutgoingPlayerReflection(source, G, gear, options);
  const reflectReturn = playerReflectionReturnDps(
    { reflection: reflectReflection, rpiercing: source.rpiercing },
    effectiveTarget,
  );
  const reflectDps = reflectReturn?.dps ?? 0;
  if (reflectReturn) {
    lines.push({
      key: "reflection_return",
      label: "Reflection return",
      dps: reflectDps,
      detail: reflectReturn.detail,
    });
    totalDps += reflectDps;
  }

  const dreturnReturn = playerDreturnReturnDps({ dreturn: source.dreturn }, effectiveTarget);
  const dreturnReturnDps = dreturnReturn?.dps ?? 0;
  if (dreturnReturn) {
    lines.push({
      key: "dreturn_return",
      label: "Damage return",
      dps: dreturnReturnDps,
      detail: dreturnReturn.detail,
    });
    totalDps += dreturnReturnDps;
  }

  if (targetIsInvincible(effectiveTarget)) {
    const pureSkillDps = skillLines
      .filter((line) => {
        if (!line.key.startsWith("skill:")) return false;
        const skillKey = line.key.slice("skill:".length);
        return G.skills[skillKey as SkillKey]?.damage_type === "pure";
      })
      .reduce((sum, line) => sum + line.dps, 0);
    hitDamage = 0;
    totalDps = pureSkillDps;
    scaledAutoAttackDps = 0;
    scaledAbilityDps = 0;
    scaledSkillDps = pureSkillDps;
    scaledSplashDps = 0;
    // Reflection / dreturn return lines do not apply when we collapse to pure skills only.
    for (const key of ["reflection_return", "dreturn_return"]) {
      const idx = lines.findIndex((l) => l.key === key);
      if (idx >= 0) lines.splice(idx, 1);
    }
  }

  let hitsToKill: number | null = null;
  if (effectiveTarget.hp != null && effectiveTarget.hp > 0 && hitDamage > 0) {
    hitsToKill = Math.ceil(effectiveTarget.hp / hitDamage);
  }

  const targetPoisoned =
    Boolean(abilities.poison) ||
    allDebuffs.some((l) => l.key === "poisoned" || l.key === "poisonous");
  const selfHeal = monsterSelfHealPerSecond(options?.monsterAbilities, { targetPoisoned });
  const lifeStealHeal = monsterLifestealHealPerSecond(effectiveTarget, source);
  const monsterHealTotal = selfHeal.perSecond + lifeStealHeal.perSecond;
  const degen = monsterDegenPerSecond(options?.monsterAbilities);
  const secondsToKill = estimateSecondsToKill(
    effectiveTarget.hp,
    totalDps,
    monsterHealTotal,
    degen.perSecond,
  );
  const finalSustain = [...mergedSustain];
  if (selfHeal.lines.length > 0) {
    for (const line of selfHeal.lines) {
      finalSustain.push({
        key: line.key,
        label: line.label,
        perSecond: -line.perSecond,
        detail: line.detail,
      });
    }
  }
  if (lifeStealHeal.lines.length > 0) {
    for (const line of lifeStealHeal.lines) {
      finalSustain.push({
        key: line.key,
        label: line.label,
        perSecond: -line.perSecond,
        detail: line.detail,
      });
    }
  }
  if (degen.lines.length > 0) {
    for (const line of degen.lines) {
      finalSustain.push({
        key: line.key,
        label: line.label,
        perSecond: line.perSecond,
        detail: line.detail,
      });
    }
  }

  const mergedUnsimulated = [
    ...(unsimulatedEffects ?? []),
    ...(skillUnsimulated ?? []),
    ...collectSkippedMonsterAbilityEffects(G, options?.monsterAbilities),
    ...collectEscapistTargetEffects(G, options?.targetMonsterKey),
  ];

  return {
    hitDamage,
    mitigationMult,
    autoAttackDps: scaledAutoAttackDps,
    abilityDps:
      scaledAbilityDps +
      scaledSkillDps +
      (lines.some((l) => l.key === "reflection_return") ? reflectDps : 0) +
      (lines.some((l) => l.key === "dreturn_return") ? dreturnReturnDps : 0),
    abilityLines: [...lines, ...abilityLinesExtra, ...skillLines],
    debuffLines: allDebuffs.length > 0 ? allDebuffs : undefined,
    sustainLines: finalSustain.length > 0 ? finalSustain : undefined,
    riskLines: riskLinesOut,
    splashDps: scaledSplashDps > 0 ? scaledSplashDps : undefined,
    splashLines,
    unsimulatedEffects: mergedUnsimulated.length > 0 ? mergedUnsimulated : undefined,
    totalDps,
    hitsToKill,
    secondsToKill,
    monsterHealPerSecond: monsterHealTotal > 0 ? monsterHealTotal : undefined,
  };
}
