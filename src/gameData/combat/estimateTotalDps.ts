import { ItemInfo, SlotType, ClassKey } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffFrequencyBonus,
  sugarrushAttackMpCostDeltaWeighted,
} from "./conditionModel";
import {
  chargeBuffFrequencyGUnits,
  formatGFrequencyDelta,
  conditionDebuffLine,
  estimateMonsterDisabledUptime,
  playerPoisonedFrequencyMultiplier,
} from "./gConditions";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import {
  resolveSimAttackMpCost,
  resolveAttackSwingMpConsumes,
  skillHitsPerCast,
} from "./skillMpCost";
import {
  buildSustainLines,
  buildSustainLinesFromProcHits,
  outgoingReflectionHitFrequency,
  stunDebuffLine,
  rogueStackDpsBoost,
  damagingSkillLineHitFrequency,
  proccingPlayerHitFrequency,
  rogueStackMaxFromG,
} from "./hitModifiers";
import {
  collectGearAbilities,
  collectSplashIntensities,
  estimateAbilityDps,
} from "./estimateAbilityDps";
import { estimateSkillRotationDps } from "./skillRotationDps";
import {
  formulationComboHitFrequency,
  expectedTangledUptime,
  expectedFrozenUptime,
  expectedCursedUptime,
} from "./timedSkillRotation";
import { estimateSkillSustainLines } from "./skillSustain";
import { potionSustainLines, resolvePotionSimConfig } from "./potionsAndElixirs";
import { resolveBestAutoSwing, attackShareSwingProcs } from "./attackShareDps";
import {
  attackShareOverlayDescriptor,
  fearOverlayDescriptor,
  formulationAbilityLine,
  formulationComboOverlay,
} from "./combatOverlayDescriptors";
import { resolveFormulationCombo } from "./comboMobbing";
import {
  collectRotationDebuffLines,
  collectRotationDebuffSchedules,
  dedupeDebuffLines,
  withAssumedTargetDebuffs,
} from "./targetDebuffs";
import { immuneTargetDebuffLine, targetIsImmune } from "./targetImmunity";
import { collapseInvincibleBreakdown, targetIsInvincible } from "./targetInvincible";
import { playerInvincibleBuffLine } from "./playerInvincible";
import { estimateClassBuffUplift, poisonousBuffUptimeFromSimOptions } from "./classBuffDps";
import { buildProccingHitSchedule } from "./rotationProccingHits";
import { estimateKillBuffUplift } from "./killBuffDps";
import { averageMerchantPreCapAttack, applyMerchantAutoAttackGate } from "./merchantCombat";
import { monsterGoldstealEnabled, monsterGoldstealHitLandFactor } from "./monsterGoldsteal";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { restoreMpAutoUpliftPerSecond, restoreMpUpliftPerConsume } from "./restoreMp";
import {
  estimateInvisSneakDps,
  fearAttackMultiplier,
  fearFromTargetPack,
  outgoingDreturnHitFrequency,
  playerDreturnReturnDps,
} from "./fearAndSneak";
import { buildOutgoingCombatRiskLines } from "./outgoingCombatRiskLines";
import { estimateSlotGatedSkillDps, estimateThrowSkillDps } from "./gearSkillDps";
import { monsterAuraPlayerOutgoingImpact } from "./incomingPlayerModifiers";
import {
  estimateSecondsToKill,
  monsterAbilityPlayerOutgoingImpact,
  monsterDegenPerSecond,
  monsterLifestealHealPerSecond,
  monsterSelfHealPerSecond,
  collectSkippedMonsterAbilityEffects,
} from "./monsterAbilityIncoming";
import {
  monsterOnHitPlayerOutgoingImpact,
  monsterPoisonousAttackOutgoingImpact,
} from "./monsterOnHitPlayerDebuffs";
import { ghostFirstHealLine, isGhostMonsterTarget, isHealAttackWeapon } from "./healAttack";
import { gSkill } from "./gIndexTypes";
import { resolveCombatSimPolicy } from "./combatSimPolicy";
import { konamiOverlayLine, applyKonamiDamageGate } from "./konamiCombat";
import { mergeMonsterAbilities } from "./serverCombatOverrides";
import {
  buildEscapistContext,
  buildMonsterChaseUptimeInput,
  resolveMonsterChaseUptime,
} from "./monsterCombatUptime";
import { escapistProjectileLandMultiplier } from "./projectileAttacks";
import { outgoingReflectionReturn } from "./outgoingPlayerReflection";
import { buildSplashBreakdown } from "./totalDpsSplash";
import {
  resolveSplashSecondaryTargets,
  splashFactorsPerTarget,
  splashSecondaryAvoidFactor,
} from "./splashSecondary";
import { simulateCombatTimeline } from "./simulateCombatTimeline";
import {
  buildFormulationAutoCompleteAttack,
  formulationAutoHitWithStack,
} from "./completeAttackDamage";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

export type { TotalDpsMode, TotalDpsOptions } from "./totalDpsTypes";
export { simulateCombatTimeline, simulateAutoAttackTimeline } from "./simulateCombatTimeline";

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
  let auraFrequencyMultiplier = 1;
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
    auraFrequencyMultiplier *= aura.frequencyMultiplier;

    if (!options?.skipMonsterAbilityDebuffs) {
      const abilityDebuff = monsterAbilityPlayerOutgoingImpact(
        G,
        monsterAbilities,
        source,
        monster as CombatEntity,
        { assumeFieldgenDampening: options?.assumeFieldgenDampening },
      );
      if (abilityDebuff.lines.length > 0) {
        lines.push(...abilityDebuff.lines);
      }
      monsterAbilityFrequencyMultiplier *= abilityDebuff.frequencyMultiplier;
      attackMultiplier *= abilityDebuff.attackMultiplier;
      skillBlockMultiplier *= abilityDebuff.skillBlockMultiplier;
    }
  }

  const poisonousAttack =
    options?.mode === "event"
      ? {
          frequencyMultiplier: 1,
          attackMultiplier: 1,
          skillBlockMultiplier: 1,
          lines: [] as NonNullable<DpsBreakdown["debuffLines"]>,
        }
      : monsterPoisonousAttackOutgoingImpact(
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
    auraFrequencyMultiplier === 1 &&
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

  const adjustedSource: CombatEntity = { ...source };
  if (attackMultiplier !== 1) {
    adjustedSource.attack = Math.round(source.attack * attackMultiplier);
  }
  if (auraFrequencyMultiplier !== 1) {
    adjustedSource.frequency = (source.frequency ?? 0) * auraFrequencyMultiplier;
  }

  return {
    source: adjustedSource,
    playerDebuffLines: lines.length > 0 ? lines : undefined,
    skillBlockMultiplier,
    monsterAbilityFrequencyMultiplier,
  };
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
    const abilityLines = [
      {
        key: "heal_weapon",
        label: gItem?.name ?? mainName,
        dps: 0,
        detail:
          "Heal attacks restore HP instead of dealing damage — 0 DPS vs monsters (server cupid / damage_type heal)",
      },
    ];
    if (isGhostMonsterTarget(G, options?.targetMonsterKey)) {
      abilityLines.push(ghostFirstHealLine());
    }
    return {
      hitDamage: 0,
      mitigationMult: 1,
      autoAttackDps: 0,
      abilityDps: 0,
      abilityLines,
      totalDps: 0,
      hitsToKill: null,
      secondsToKill: null,
    };
  }

  const effectiveTarget = withAssumedTargetDebuffs(target, G, {
    ...options,
    gear,
  }) as CombatEntity;
  const {
    source: auraAdjustedSource,
    playerDebuffLines: auraPlayerDebuffLines,
    skillBlockMultiplier,
    monsterAbilityFrequencyMultiplier,
  } = sourceWithMonsterPlayerDebuffs(source, target, G, {
    ...options,
    skipMonsterAbilityDebuffs: options?.mode === "event",
    monsterAttackFrequency:
      options?.monsterAttackFrequency ?? (target as CombatEntity).frequency ?? 0,
  });

  if (options?.mode === "event") {
    return simulateCombatTimeline(auraAdjustedSource, target as CombatEntity, gear, G, {
      ...options,
      playerAuraDebuffLines: auraPlayerDebuffLines,
      playerMonsterAbilitySkillMultiplier: skillBlockMultiplier,
      playerMonsterAbilityFrequencyMultiplier: monsterAbilityFrequencyMultiplier,
    });
  }

  source = auraAdjustedSource;

  const simDurationMs = options?.durationMs ?? 30_000;
  const { rotationClassKey, skillRotationOn, rotationOptions, konamiLocked } =
    resolveCombatSimPolicy(options);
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
  let attackShareSkillKey: string | undefined;

  if (skillRotationOn) {
    const rot = rotationOptions!;
    const swing = resolveBestAutoSwing(source, effectiveTarget, G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      mainhandWtype: rot.mainhandWtype,
      splashTargetCount: rot.splashTargetCount ?? 0,
      gear,
      simOptions: options,
    });
    hitDamage = swing.perSwingDamage;
    hitDamageBeforeReflection = swing.damageBeforeReflection;
    mitigationMult = swing.mitigationMult;
    attackShareSkillKey = swing.skillKey;
    if (swing.skillKey && swing.perSwingDamage > plainHitDamage) {
      const overlay = attackShareOverlayDescriptor(swing, plainHitDamage);
      if (overlay) abilityLinesExtra.push(formulationAbilityLine(overlay));
    }
  }

  const formulationCombo = resolveFormulationCombo(
    source.attack,
    formulationComboHitFrequency(
      freq,
      source,
      effectiveTarget,
      G,
      gear,
      rotationClassKey,
      rotationOptions,
      skillRotationOn,
    ),
    simDurationMs,
    options,
  );
  const { comboMult } = formulationCombo;
  // Pre-combo hit for timeline landFactor; displayed hit uses complete_attack ceil(combo).
  let hitDamageBeforeCombo = hitDamage;
  if (comboMult > 1) {
    const before = hitDamage;
    const auto = buildFormulationAutoCompleteAttack({
      source,
      target: effectiveTarget,
      comboMult,
      mitigationMult,
      autoHitDamage: hitDamage,
      expectedCrit: options?.expectedCrit,
    });
    hitDamage = formulationAutoHitWithStack(auto, 0);
    if (before > 0) {
      hitDamageBeforeReflection *= hitDamage / before;
    }
    const overlay = formulationComboOverlay(formulationCombo, options?.comboStacks ?? 1);
    if (overlay) abilityLinesExtra.push(formulationAbilityLine(overlay));
  }

  let classBuffForFear: ReturnType<typeof estimateClassBuffUplift> | undefined;
  if (skillRotationOn) {
    const rot = rotationOptions!;
    const baseOutput =
      (G.classes?.[rotationClassKey as ClassKey] as { output?: number } | undefined)?.output ?? 100;
    // Courage bonuses must land before fear; freq/output applied after hit damage is finalized.
    classBuffForFear = estimateClassBuffUplift(G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      playerMp: rot.playerMp,
      playerAttackMpCost: rot.playerAttackMpCost,
      mpReduction: rot.mpReduction,
      assumeConsumables: rot.assumeConsumables,
      inventory: rot.inventory,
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
    hitDamageBeforeCombo *= fearMult;
    const overlay = fearOverlayDescriptor(fearInfo, fearMult);
    if (overlay) abilityLinesExtra.push(formulationAbilityLine(overlay));
  }

  if (targetIsInvincible(effectiveTarget)) {
    hitDamage = 0;
    hitDamageBeforeReflection = 0;
    hitDamageBeforeCombo = 0;
  }

  const konamiLine = konamiOverlayLine(options, options?.targetMonsterKey);
  if (konamiLine) abilityLinesExtra.push(konamiLine);
  if (options?.assumePlayerInvincible || source.invincible) {
    abilityLinesExtra.push(playerInvincibleBuffLine(G));
  }
  hitDamage = applyKonamiDamageGate(hitDamage, konamiLocked);
  hitDamageBeforeReflection = applyKonamiDamageGate(hitDamageBeforeReflection, konamiLocked);
  hitDamageBeforeCombo = applyKonamiDamageGate(hitDamageBeforeCombo, konamiLocked);

  const merchantGate = applyMerchantAutoAttackGate(G, options?.classKey, gear, {
    hit: hitDamage,
    beforeReflection: hitDamageBeforeReflection,
    beforeCombo: hitDamageBeforeCombo,
  });
  hitDamage = merchantGate.hit;
  hitDamageBeforeReflection = merchantGate.beforeReflection;
  hitDamageBeforeCombo = merchantGate.beforeCombo;
  if (merchantGate.blocked) {
    abilityLinesExtra.push({
      key: "merchant",
      label: "Merchant",
      dps: 0,
      detail: "Auto-attack requires dartgun (server commence_attack)",
    });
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

  if (skillRotationOn) {
    const rot = rotationOptions!;
    const baseOutput =
      (G.classes?.[rotationClassKey as ClassKey] as { output?: number } | undefined)?.output ?? 100;
    const classBuff = estimateClassBuffUplift(G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      playerMp: rot.playerMp,
      playerAttackMpCost: rot.playerAttackMpCost,
      mpReduction: rot.mpReduction,
      assumeConsumables: rot.assumeConsumables,
      inventory: rot.inventory,
      baseOutput,
      autoAttackDps,
      hitDamage,
    });
    if (classBuff.frequencyBonus !== 0) {
      freq += classBuff.frequencyBonus;
      autoAttackDps = hitDamage * freq;
    }
    if (classBuff.attackMultiplier !== 1) {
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
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      playerMp: rot.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: rot.mpReduction,
      useSkillRotation: skillRotationOn,
      targetHp: effectiveTarget.hp,
      baseOutput,
      autoAttackDps,
      hitDamage,
      simOptions: options,
      target: effectiveTarget,
      resolveContext: options?.playerAuraResolveContext,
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
    source.attack > 0 &&
    !merchantGate.blocked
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
      hitDamageBeforeCombo *= avgPreCapAttack / preCapAttack;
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

  const sneak = estimateInvisSneakDps({
    classKey: options?.classKey,
    useSkillRotation: skillRotationOn,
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
  const attackShareHits = Math.max(
    1,
    attackShareSkillKey
      ? skillHitsPerCast(G, attackShareSkillKey, options?.splashTargetCount ?? 0)
      : 1,
  );
  const attackShareProcs = attackShareSwingProcs(G, attackShareSkillKey);
  const perTargetAbilityHit =
    attackShareProcs && attackShareHits > 1 ? abilityHitDamage / attackShareHits : abilityHitDamage;

  const poisonousBuffUptime = poisonousBuffUptimeFromSimOptions(
    G,
    skillRotationOn && rotationOptions
      ? {
          classKey: rotationClassKey,
          playerLevel: rotationOptions.playerLevel ?? 80,
          playerMp: rotationOptions.playerMp,
          playerAttackMpCost: effectiveAttackMpCost,
          mpReduction: rotationOptions.mpReduction,
          assumeConsumables: rotationOptions.assumeConsumables,
          inventory: rotationOptions.inventory,
        }
      : undefined,
    skillRotationOn,
  );

  let skillDps = 0;
  let skillLines: DpsBreakdown["abilityLines"] = [];
  let throwMonsterHeal = 0;
  let skillUnsimulated: DpsBreakdown["unsimulatedEffects"];
  if (skillRotationOn) {
    const rot = rotationOptions!;
    // Server calculate_player_stats bakes output + fear into attacker.attack before skills.
    const skillSource =
      attackStatMult !== 1 ? { ...source, attack: source.attack * attackStatMult } : source;
    const rotation = estimateSkillRotationDps(skillSource, effectiveTarget, G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      mainhandWtype: rot.mainhandWtype,
      playerMp: rot.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: rot.mpReduction,
      splashTargetCount: rot.splashTargetCount ?? 0,
      manasteal: source.manasteal,
      autoHitDamage: hitDamage * attackMultFromBuff,
      autoFrequency: freq,
      targetHp: effectiveTarget.hp,
      targetMp: effectiveTarget.mp,
      simDurationMs,
      simOptions: options,
      assumeConsumables: rot.assumeConsumables,
      inventory: rot.inventory,
      gear,
      restoreMpAttr0: abilities.restore_mp?.attr0,
      humanoidSkillTarget: Boolean(effectiveTarget.humanoid),
      comboMult,
    });
    skillDps = rotation.skillDps;
    skillLines = rotation.lines;
    if (rotation.unsimulated.length > 0) {
      skillUnsimulated = rotation.unsimulated;
    }

    const slotSkills = estimateSlotGatedSkillDps(effectiveTarget, G, gear, {
      playerMp: rot.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: rot.mpReduction,
      simOptions: options,
      comboMult,
      source,
    });
    skillDps += slotSkills.skillDps;
    skillLines = [...skillLines, ...slotSkills.lines];

    const throwSkills = estimateThrowSkillDps(G, {
      classKey: rotationClassKey,
      playerLevel: rot.playerLevel ?? 80,
      playerMp: rot.playerMp,
      playerAttackMpCost: effectiveAttackMpCost,
      mpReduction: rot.mpReduction,
      inventory: rot.inventory,
      assumeConsumables: rot.assumeConsumables,
      throwItem: rot.throwItem,
      targetImmune: Boolean(effectiveTarget.immune),
    });
    skillDps += throwSkills.skillDps;
    throwMonsterHeal = throwSkills.monsterHealPerSecond ?? 0;
    skillLines = [...skillLines, ...throwSkills.lines];
  }

  const procHitFrequency = proccingPlayerHitFrequency(
    G,
    freq,
    skillLines,
    options?.splashTargetCount ?? 0,
    attackShareSkillKey,
  );

  const skillSourceForProcs =
    attackStatMult !== 1 ? { ...source, attack: source.attack * attackStatMult } : source;
  const proccingHitSchedule =
    skillRotationOn && rotationOptions
      ? buildProccingHitSchedule(G, skillSourceForProcs, effectiveTarget, {
          classKey: rotationClassKey,
          playerLevel: rotationOptions.playerLevel ?? 80,
          mainhandWtype: rotationOptions.mainhandWtype,
          playerMp: rotationOptions.playerMp,
          playerAttackMpCost: effectiveAttackMpCost,
          mpReduction: rotationOptions.mpReduction,
          assumeConsumables: rotationOptions.assumeConsumables,
          inventory: rotationOptions.inventory,
          throwItem: rotationOptions.throwItem,
          gear,
          autoFrequency: freq,
          autoHitDamage: hitDamageBeforeCombo * attackMultFromBuff,
          simDurationMs,
          simOptions: options,
          comboMult,
          mitigationMult,
          restoreMpAttr0: abilities.restore_mp?.attr0,
          attackShareSkillKey,
          attackShareHitsPerSwing: attackShareHits,
          attackShareProcs,
          humanoidSkillTarget: Boolean(effectiveTarget.humanoid),
        })
      : undefined;

  const { abilityDps, lines, debuffLines } = estimateAbilityDps(
    attackStatMult !== 1 ? { ...source, attack: source.attack * attackStatMult } : source,
    effectiveTarget,
    abilities,
    {
      simDurationMs,
      G,
      mapProc: mapProcMultipliers(G, options?.mapKey),
      hitDamage: perTargetAbilityHit,
      poisonousBuffUptime,
      procHitFrequency,
      proccingHitSchedule,
    },
  );

  const rogueBoost = rogueStackDpsBoost({
    classKey: options?.classKey,
    frequency: freq,
    hitDamage,
    sourceAttack: source.attack,
    simDurationMs,
    stackMax: rogueStackMaxFromG(G),
    additionalHitFrequency: damagingSkillLineHitFrequency(
      G,
      skillLines,
      options?.splashTargetCount ?? 0,
    ),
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

  const putridImpact = monsterOnHitPlayerOutgoingImpact(
    G,
    mergeMonsterAbilities(options?.targetMonsterKey, options?.monsterAbilities),
    // After skill rotation: server putrid uses info.procs hits (autos + proccing skills).
    procHitFrequency,
    options?.targetMonsterKey,
    source,
  );
  const putridFreqMult = putridImpact.frequencyMultiplier;
  const putridAttackMult = putridImpact.attackMultiplier;
  const putridSkillBlock = putridImpact.skillBlockMultiplier;

  const allDebuffs = collectRotationDebuffLines(
    G,
    source,
    { ...options, gear },
    skillLines,
    stunDebuffLine,
  );
  allDebuffs.push(...debuffLines);
  if (putridImpact.lines.length > 0) {
    allDebuffs.push(...putridImpact.lines);
  }
  if (auraPlayerDebuffLines?.length) {
    allDebuffs.push(...auraPlayerDebuffLines);
  }
  if (targetIsImmune(effectiveTarget) && skillRotationOn) {
    allDebuffs.push(immuneTargetDebuffLine());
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
    // Server splash is on every complete_attack first-hit with procs (autos + proccing skills).
    skillRotationOn ? procHitFrequency : freq,
    skillRotationOn ? perTargetAbilityHit : hitDamage,
  );
  const splashTargetCount = options?.splashTargetCount ?? 0;
  const splashSecondariesForSustain =
    splashTargetCount > 0
      ? (() => {
          const secondaries = resolveSplashSecondaryTargets(
            effectiveTarget,
            splashTargetCount,
            options?.splashSecondaryTargets,
          );
          const intensities = collectSplashIntensities(
            gear,
            G,
            options?.classKey,
            source.damage_type,
          );
          const factors = splashFactorsPerTarget(source, secondaries, intensities);
          return secondaries.map((row, index) => ({
            factor: factors[index] ?? 0,
            avoidFactor: splashSecondaryAvoidFactor(row),
            oneHp: Boolean(row["1hp"]),
          }));
        })()
      : [];
  const sustainLines =
    skillRotationOn && proccingHitSchedule && proccingHitSchedule.length > 0
      ? buildSustainLinesFromProcHits(
          source,
          proccingHitSchedule,
          simDurationMs,
          effectiveTarget.hp,
          {
            targetMp: effectiveTarget.mp,
            splashSecondaries: splashSecondariesForSustain,
            splashTargetHp: effectiveTarget.hp,
            splashTargetMp: effectiveTarget.mp,
          },
        )
      : buildSustainLines(source, hitDamage, freq, effectiveTarget.hp, {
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
    useSkillRotation: skillRotationOn,
    assumeConsumables: options?.assumeConsumables,
    inventory: options?.inventory,
    mainhandWtype: options?.mainhandWtype,
    simOptions: options,
    sustainWindowSeconds: simDurationMs / 1000,
  });
  const mergedSustain = [...sustainLines, ...potionLines, ...skillSustain];
  const restoreMp = abilities.restore_mp;
  if (restoreMp && (restoreMp.attr0 ?? 0) > 0) {
    const mpReduction = options?.mpReduction ?? (source as OutgoingCombatSource).mp_reduction ?? 0;
    const humanoid = Boolean(effectiveTarget.humanoid);
    if (attackShareSkillKey) {
      const bills = resolveAttackSwingMpConsumes(G, effectiveAttackMpCost, attackShareSkillKey);
      let upliftPerSwing = 0;
      for (let i = 0; i < bills.length; i++) {
        const bill = bills[i];
        if (!bill || bill.rawMp <= 0) continue;
        upliftPerSwing += restoreMpUpliftPerConsume({
          rawMp: bill.rawMp,
          attr0: restoreMp.attr0,
          mpReduction,
          humanoidSkillTarget: bill.useTargetHumanoid && humanoid,
        });
      }
      if (upliftPerSwing > 0 && freq > 0) {
        const skill = gSkill(G, attackShareSkillKey);
        mergedSustain.push({
          key: "ability-restore_mp",
          label: "Restore MP",
          perSecond: upliftPerSwing * freq,
          detail: `${skill?.name ?? attackShareSkillKey} swing MP · humanoid ×${
            humanoid && bills.some((b) => b.useTargetHumanoid) ? 5 : 1
          }`,
        });
      }
    } else {
      const uplift = restoreMpAutoUpliftPerSecond({
        attr0: restoreMp.attr0,
        attackMpCost: effectiveAttackMpCost,
        frequency: freq,
        mpReduction,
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
  }
  const dreturnHitFrequency = outgoingDreturnHitFrequency(
    G,
    source,
    freq,
    skillLines,
    options?.splashTargetCount ?? 0,
  );
  const reflectionHitFrequency = outgoingReflectionHitFrequency(
    G,
    source,
    freq,
    skillLines,
    options?.splashTargetCount ?? 0,
  );
  const combatRiskLines = buildOutgoingCombatRiskLines(source, effectiveTarget, {
    hitDamageBeforeReflection,
    attackBeforeMitigation: source.attack * comboMult * attackMultFromBuff * fearMult,
    // Reflection rewrite uses pre-combo commence (combo only on landed hits).
    preComboAttackBeforeMitigation: source.attack * attackMultFromBuff * fearMult,
    hitFrequency: freq,
    reflectionHitFrequency,
    dreturnHitFrequency,
    G,
    skillLines,
    splashTargetCount: options?.splashTargetCount ?? 0,
    autoHitFrequency: freq,
    playerMp: options?.playerMp,
  });
  const riskLines = [
    ...combatRiskLines,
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
    const buffFreqG = chargeBuffFrequencyGUnits(G, abilities);
    const buffKey = abilities.xpower ? "xpower" : "power";
    const mpDelta = chargeBuffAttackMpCostDelta(abilities, G);
    const mpDetail = mpDelta !== 0 ? ` · ${mpDelta > 0 ? "+" : ""}${mpDelta} attack mp_cost` : "";
    lines.unshift({
      key: buffKey,
      label: `${buffKey} buff`,
      dps: hitDamage * buffFreq,
      detail: `${formatGFrequencyDelta(buffFreqG)}${mpDetail} (charge ability assumed active)`,
    });
  }

  const disabledUptime = estimateMonsterDisabledUptime({
    G,
    playerAbilities: abilities,
    playerStun: source.stun,
    playerDamageType: source.damage_type,
    playerHitFrequency: procHitFrequency,
    skillDebuffSchedules: collectRotationDebuffSchedules(G, options),
    targetImmune: Boolean(effectiveTarget.immune),
    targetResist: {
      phresistance: effectiveTarget.phresistance,
      fzresistance: effectiveTarget.fzresistance,
      stresistance: effectiveTarget.stresistance,
      pnresistance: effectiveTarget.pnresistance,
      firesistance: effectiveTarget.firesistance,
    },
    mapProc: mapProcMultipliers(G, options?.mapKey),
  });

  const chaseUptime = resolveMonsterChaseUptime(
    buildMonsterChaseUptimeInput(G, {
      targetMonsterKey: options?.targetMonsterKey,
      monsterAbilities: options?.monsterAbilities,
      classKey: options?.classKey,
      gear,
      konamiSkin: options?.konamiSkin,
      assumeFieldgenDampening: options?.assumeFieldgenDampening,
      assumeNightSchedule: options?.assumeNightSchedule,
      monsterLevel: options?.monsterLevel,
      monsterGrow: options?.monsterGrow,
      hitFrequency:
        freq + damagingSkillLineHitFrequency(G, skillLines, options?.splashTargetCount ?? 0),
      disabledUptime,
      weaveHitFrequency: procHitFrequency,
      playerAbilities: abilities,
      targetImmune: Boolean(effectiveTarget.immune),
      tangledUptime: expectedTangledUptime(G, {
        useSkillRotation: skillRotationOn,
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
        useSkillRotation: skillRotationOn,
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
        playerHitFrequency: procHitFrequency,
        targetImmune: Boolean(effectiveTarget.immune),
        targetResist: {
          phresistance: effectiveTarget.phresistance,
          fzresistance: effectiveTarget.fzresistance,
          stresistance: effectiveTarget.stresistance,
          pnresistance: effectiveTarget.pnresistance,
          firesistance: effectiveTarget.firesistance,
        },
        mapProc: mapProcMultipliers(G, options?.mapKey),
      }),
      cursedUptime: expectedCursedUptime(G, {
        useSkillRotation: skillRotationOn,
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
    }),
  );
  const { chaseUptimeMult } = chaseUptime;
  if (chaseUptime.abilityLines.length > 0) {
    lines.push(...chaseUptime.abilityLines);
  }
  if (chaseUptime.debuffLines.length > 0) {
    allDebuffs.push(...chaseUptime.debuffLines);
  }

  const escapistCtx = buildEscapistContext({
    targetMonsterKey: options?.targetMonsterKey,
    classKey: options?.classKey,
    gear,
    konamiSkin: options?.konamiSkin,
    assumeFieldgenDampening: options?.assumeFieldgenDampening,
  });
  const projectileAutoLandMult = escapistProjectileLandMultiplier(G, escapistCtx, "attack");
  if (skillLines.length > 0) {
    skillLines = skillLines.map((line) => {
      if (!line.key.startsWith("skill:")) return line;
      const skillKey = line.key.slice("skill:".length);
      const mult = escapistProjectileLandMultiplier(G, escapistCtx, skillKey);
      return mult < 1 ? { ...line, dps: line.dps * mult } : line;
    });
    skillDps = skillLines.reduce((sum, line) => {
      if (!line.key.startsWith("skill:")) return sum;
      return sum + line.dps;
    }, 0);
  }

  const scaledAutoAttackDps =
    autoAttackDps *
    monsterAbilityFrequencyMultiplier *
    putridFreqMult *
    putridAttackMult *
    chaseUptimeMult *
    projectileAutoLandMult;
  const scaledAbilityDps =
    abilityDps *
    skillBlockMultiplier *
    putridAttackMult *
    putridSkillBlock *
    chaseUptimeMult *
    projectileAutoLandMult;
  const scaledSkillDps =
    skillDps * skillBlockMultiplier * putridAttackMult * putridSkillBlock * chaseUptimeMult;
  const scaledSplashDps =
    splashDps *
    skillBlockMultiplier *
    putridAttackMult *
    putridSkillBlock *
    chaseUptimeMult *
    projectileAutoLandMult;

  let totalDps = scaledAutoAttackDps + scaledAbilityDps + scaledSkillDps + scaledSplashDps;

  const reflectReturn = outgoingReflectionReturn(source, effectiveTarget, G, gear, options);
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

  let hitsToKill: number | null = null;
  const effectiveHitDamage = hitDamage * projectileAutoLandMult;
  if (effectiveTarget.hp != null && effectiveTarget.hp > 0 && effectiveHitDamage > 0) {
    hitsToKill = Math.ceil(effectiveTarget.hp / effectiveHitDamage);
  }

  const targetPoisoned =
    Boolean(abilities.poison) ||
    allDebuffs.some((l) => l.key === "poisoned" || l.key === "poisonous");
  const mergedMonsterAbilities = mergeMonsterAbilities(
    options?.targetMonsterKey,
    options?.monsterAbilities,
  );
  const selfHeal = monsterSelfHealPerSecond(mergedMonsterAbilities, { targetPoisoned });
  const lifeStealHeal = monsterLifestealHealPerSecond(effectiveTarget, source);
  const monsterHealTotal = selfHeal.perSecond + lifeStealHeal.perSecond + throwMonsterHeal;
  const degen = monsterDegenPerSecond(mergedMonsterAbilities);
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
    ...collectSkippedMonsterAbilityEffects(G, mergedMonsterAbilities),
    ...chaseUptime.unsimulatedEffects,
  ];

  const mergedDebuffLines = dedupeDebuffLines(allDebuffs);

  return collapseInvincibleBreakdown(G, effectiveTarget, {
    hitDamage,
    mitigationMult,
    autoAttackDps: scaledAutoAttackDps,
    abilityDps:
      scaledAbilityDps +
      scaledSkillDps +
      (lines.some((l) => l.key === "reflection_return") ? reflectDps : 0) +
      (lines.some((l) => l.key === "dreturn_return") ? dreturnReturnDps : 0),
    abilityLines: [...lines, ...abilityLinesExtra, ...skillLines],
    debuffLines: mergedDebuffLines.length > 0 ? mergedDebuffLines : undefined,
    sustainLines: finalSustain.length > 0 ? finalSustain : undefined,
    riskLines: riskLinesOut,
    splashDps: scaledSplashDps > 0 ? scaledSplashDps : undefined,
    splashLines,
    unsimulatedEffects: mergedUnsimulated.length > 0 ? mergedUnsimulated : undefined,
    totalDps,
    hitsToKill,
    secondsToKill,
    monsterHealPerSecond: monsterHealTotal > 0 ? monsterHealTotal : undefined,
  });
}
