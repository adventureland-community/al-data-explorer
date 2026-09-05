import type { ItemInfo, SlotType } from "typed-adventureland";
import type { CustomGData } from "../../GDataContext";
import type { PlayerStatBucket } from "./applyItemStats";
import type { GearAbility } from "./estimateAbilityDps";
import { collectGearAbilities } from "./estimateAbilityDps";
import { estimateHitDamage } from "./estimateHitDamage";
import { outgoingDreturnHitFrequency, dreturnSelfDamagePerHit } from "./fearAndSneak";
import { expectedOutgoingReflectionSelfDamage } from "./reflectionSelfDamage";
import { collectRotationProccingSkillLines } from "./rotationProccingHits";
import {
  monsterIncomingDebuffImpact,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
  sugarrushFrequencyGUnits,
  type SkillUtilityDebuffSchedule,
} from "./gConditions";
import {
  createMonsterIncomingDebuffEventSim,
  createNoopMonsterIncomingDebuffEventSim,
} from "./monsterIncomingDebuffEventSim";
import { createPlayerIncomingEventSim } from "./playerIncomingEventSim";
import { buildTimelineMonsterAbilityHitSchedules } from "./combatTimelineMonsterAbilityHits";
import { simulateIncomingAutoAttackTimeline } from "./simulateIncomingAutoTimeline";
import { outgoingReflectionHitFrequency, buildSustainLines, onHitSustain } from "./hitModifiers";
import { incomingProccingHitFrequency } from "./incomingHitFrequency";
import { buildOutgoingCombatRiskLines } from "./outgoingCombatRiskLines";
import {
  estimateIncomingClassBuffModifiers,
  listIncomingDefensiveSelfBuffs,
  monsterAuraPlayerDebuffModifiers,
  playerForIncomingHits,
  type IncomingDefensiveSelfBuffSchedule,
} from "./incomingPlayerModifiers";
import { mapProcMultipliers } from "./mapProcMultipliers";
import { effectiveFrequencyWithSugarrush } from "./conditionModel";
import {
  collectSkippedMonsterAbilityEffects,
  estimateMonsterAbilityIncoming,
  monsterAbilityPlayerOutgoingImpact,
  type MonsterAbilityDef,
} from "./monsterAbilityIncoming";
import {
  monsterOnHitPlayerIncomingImpact,
  monsterPoisonousAttackIncomingImpact,
} from "./monsterOnHitPlayerDebuffs";
import {
  mshieldBuffLine,
  paladinMshieldEligible,
  simulateMshieldIncomingTimeline,
} from "./mshieldModel";
import {
  potionSustainLines,
  potionDefByKey,
  potionRestorePerSecond,
  resolvePotionSimConfig,
  type PotionSimConfig,
} from "./potionsAndElixirs";
import { capPlayerReflectionDefault } from "./reflectionCap";
import { mainhandWtypeFromGear } from "./resolveCombatStats";
import { secondChanceBuffLine, secondChanceEffectiveHpMultiplier } from "./secondChance";
import { dedupeDebuffLines } from "./targetDebuffs";
import { estimatePartyhealHpPerSecond, estimateSelfhealHpPerSecond } from "./selfhealSustain";
import { mergeMonsterAbilities } from "./serverCombatOverrides";
import { buildMonsterChaseUptimeInput, resolveMonsterChaseUptime } from "./monsterCombatUptime";
import {
  expectedTangledUptime,
  expectedFrozenUptime,
  expectedCursedUptime,
} from "./timedSkillRotation";
import {
  EXPECTED_MONSTER_GOLDSTEAL_PER_HIT,
  monsterGoldstealEnabled,
  monsterGoldstealHitLandFactor,
  monsterGoldstealIncomingRisk,
} from "./monsterGoldsteal";
import type { CombatTimelineLog } from "./combatTimelineEvents";
import type { CombatEntity, DpsBreakdown } from "./types";

export type IncomingDpsBreakdown = DpsBreakdown & {
  evasionFactor: number;
  reflectionFactor: number;
  critFactor: number;
  secondsToDeath: number | null;
  /** Event-sim fight clock for Incoming Timeline / Replay / Log. */
  timelineLog?: CombatTimelineLog;
};

export type IncomingDpsMode = "formulation" | "event";

const INCOMING_EVENT_SIM_MS = 30_000;

/**
 * Self-damage from hitting reflective / dreturn monsters (complete_attack).
 * Uses the player's outgoing hit rate and attack stats.
 */
function collectOutgoingSelfDamageRisk(
  player: CombatEntity,
  monster: CombatEntity,
  playerHitFrequency: number,
  playerDamageType?: string,
  dreturnOptions?: {
    G: CustomGData;
    skillLines?: { key: string; dps: number }[];
    splashTargetCount?: number;
    playerMp?: number;
  },
): NonNullable<DpsBreakdown["riskLines"]> {
  if (playerHitFrequency <= 0) return [];
  const attacker: CombatEntity = {
    ...player,
    damage_type: (playerDamageType as CombatEntity["damage_type"]) ?? player.damage_type,
  };
  if (!attacker.attack || attacker.attack <= 0) return [];

  const { damageBeforeReflection } = estimateHitDamage(attacker, monster);
  const dreturnHitFrequency = dreturnOptions?.G
    ? outgoingDreturnHitFrequency(
        dreturnOptions.G,
        attacker,
        playerHitFrequency,
        dreturnOptions.skillLines,
        dreturnOptions.splashTargetCount ?? 0,
      )
    : playerHitFrequency;
  const reflectionHitFrequency = dreturnOptions?.G
    ? outgoingReflectionHitFrequency(
        dreturnOptions.G,
        attacker,
        playerHitFrequency,
        dreturnOptions.skillLines,
        dreturnOptions.splashTargetCount ?? 0,
      )
    : playerHitFrequency;
  return buildOutgoingCombatRiskLines(attacker, monster, {
    hitDamageBeforeReflection: damageBeforeReflection,
    attackBeforeMitigation: attacker.attack,
    hitFrequency: playerHitFrequency,
    reflectionHitFrequency,
    dreturnHitFrequency,
    G: dreturnOptions?.G,
    skillLines: dreturnOptions?.skillLines,
    splashTargetCount: dreturnOptions?.splashTargetCount ?? 0,
    autoHitFrequency: playerHitFrequency,
    playerMp: dreturnOptions?.playerMp,
  });
}

/** Monster auto-attack DPS against a player loadout (incoming damage). */
export function estimateIncomingDps(
  monster: CombatEntity,
  player: CombatEntity,
  options?: {
    G?: CustomGData;
    abilities?: Record<string, MonsterAbilityDef>;
    potionSim?: PotionSimConfig;
    assumeMpPotions?: boolean;
    /** Player gear on-hit abilities (poison/freeze/weave) slow the target monster. */
    playerAbilities?: Record<string, GearAbility>;
    playerHitFrequency?: number;
    playerStun?: number;
    playerDamageType?: string;
    skillUtilityDebuffs?: SkillUtilityDebuffSchedule[];
    useSkillRotation?: boolean;
    /** Paladin mana shield toggle — absorbs damage via MP (server complete_attack). */
    assumeMshield?: boolean;
    classKey?: string;
    playerLevel?: number;
    playerMp?: number;
    /** Raw loadout stats for G-condition armor/evasion recompute (str/int/dex). */
    playerStats?: PlayerStatBucket;
    /**
     * Conditions already on playerStats at full uptime (Settings assume toggles).
     * Skips rotation uptime blend for those defensive self-buffs.
     */
    assumedFullUptimeConditions?: string[];
    assumeConsumables?: boolean;
    inventory?: string[];
    /** Gear for slot-gated defensive buffs (shelter / lantern shield). */
    gear?: { [slot in SlotType]?: ItemInfo };
    /** Monster type key for server overrides (putrid on gpurplepro, etc.). */
    targetMonsterKey?: string;
    /** G.maps key for freeze/poison/burn proc multipliers. */
    mapKey?: string;
    /** Nearby mobs for multi-target skill hit frequency (cleave/cburst/3shot). */
    splashTargetCount?: number;
    /** Player gold pool for goldsteal Timeline resource (merchant / risk viz). */
    playerGold?: number;
    /** Suppress warpstomp stun (server fieldgen0 dampening). */
    assumeFieldgenDampening?: boolean;
    /** Server E.schedule.night — longer warp/escapist chase. */
    assumeNightSchedule?: boolean;
    monsterLevel?: number;
    monsterGrow?: boolean;
    mode?: IncomingDpsMode;
    durationMs?: number;
    rng?: () => number;
  },
): IncomingDpsBreakdown {
  const abilities = mergeMonsterAbilities(options?.targetMonsterKey, options?.abilities);
  const gearReflection = Math.max(0, player.reflection ?? 0);
  let effectivePlayer: CombatEntity = {
    ...player,
    reflection: capPlayerReflectionDefault(gearReflection),
  };
  const incomingBuffLines: DpsBreakdown["debuffLines"] = [];
  let defensiveSelfBuffs: IncomingDefensiveSelfBuffSchedule[] = [];
  let onHitPlayerDebuffs: ReturnType<typeof monsterOnHitPlayerIncomingImpact> | undefined;
  let poisonousAttackDebuffs: ReturnType<typeof monsterPoisonousAttackIncomingImpact> | undefined;

  if (options?.G && options.useSkillRotation && options.playerStats) {
    const classBuffOpts = {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: (player as { mp_cost?: number }).mp_cost,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      gear: options.gear,
      playerStats: options.playerStats,
      assumedFullUptimeConditions: options.assumedFullUptimeConditions,
    };
    const classBuffs = estimateIncomingClassBuffModifiers(options.G, classBuffOpts);
    if (classBuffs.lines.length > 0) {
      incomingBuffLines.push(...classBuffs.lines);
    }
    // Event Incoming remittigates armor/res/eva/reflection during real cast windows.
    const eventLiveArmor = options.mode === "event";
    if (eventLiveArmor) {
      defensiveSelfBuffs = listIncomingDefensiveSelfBuffs(options.G, classBuffOpts);
      effectivePlayer = playerForIncomingHits(
        { ...player, ...options.playerStats, reflection: gearReflection },
        {
          armorBonus: 0,
          evasionBonus: 0,
          resistanceBonus: 0,
          reflectionBonus: 0,
          reflectionBuffUptime: 0,
        },
        options.G,
      );
      effectivePlayer = {
        ...effectivePlayer,
        reflection: capPlayerReflectionDefault(effectivePlayer.reflection),
      };
    } else {
      effectivePlayer = playerForIncomingHits(
        { ...player, ...options.playerStats, reflection: gearReflection },
        classBuffs,
        options.G,
      );
      if (!(classBuffs.reflectionBuffUptime > 0)) {
        effectivePlayer = {
          ...effectivePlayer,
          reflection: capPlayerReflectionDefault(effectivePlayer.reflection),
        };
      }
    }
  }

  if (options?.G && abilities && options.playerStats) {
    const auraDebuffs = monsterAuraPlayerDebuffModifiers(
      options.G,
      abilities,
      options.playerStats,
      options.playerLevel ?? 80,
    );
    if (auraDebuffs.lines.length > 0) {
      incomingBuffLines.push(...auraDebuffs.lines);
    }
    effectivePlayer = playerForIncomingHits(effectivePlayer, auraDebuffs);
  }

  const sugarrushAttr0 = options?.playerAbilities?.sugarrush?.attr0 ?? 0;
  const rawPlayerHitFrequency = options?.playerHitFrequency ?? 0;
  /** Formulation folds expected sugarrush uptime into hit rate; event Timeline rolls procs. */
  const basePlayerHitFrequency =
    options?.mode !== "event" && options?.G && sugarrushAttr0 > 0 && rawPlayerHitFrequency > 0
      ? effectiveFrequencyWithSugarrush(
          rawPlayerHitFrequency,
          sugarrushAttr0,
          options.durationMs ?? INCOMING_EVENT_SIM_MS,
          options.G,
        )
      : rawPlayerHitFrequency;
  const proccingPlayerHitFrequency =
    options?.G && basePlayerHitFrequency > 0
      ? incomingProccingHitFrequency(options.G, player, monster, basePlayerHitFrequency, {
          useSkillRotation: options.useSkillRotation,
          classKey: options.classKey,
          playerLevel: options.playerLevel,
          mainhandWtype: options.gear ? mainhandWtypeFromGear(options.gear, options.G) : undefined,
          playerMp: options.playerMp,
          playerAttackMpCost: (player as { mp_cost?: number }).mp_cost,
          mpReduction: (player as { mp_reduction?: number }).mp_reduction,
          assumeConsumables: options.assumeConsumables,
          inventory: options.inventory,
          gear: options.gear,
          splashTargetCount: options.splashTargetCount,
        })
      : basePlayerHitFrequency;
  let effectivePlayerHitFrequency = proccingPlayerHitFrequency;
  if (options?.G && abilities && basePlayerHitFrequency > 0 && options?.mode !== "event") {
    const monsterPlayerImpact = monsterAbilityPlayerOutgoingImpact(
      options.G,
      abilities,
      effectivePlayer,
      monster,
      { assumeFieldgenDampening: options.assumeFieldgenDampening },
    );
    if (monsterPlayerImpact.lines.length > 0) {
      incomingBuffLines.push(...monsterPlayerImpact.lines);
    }
    effectivePlayerHitFrequency =
      proccingPlayerHitFrequency * monsterPlayerImpact.frequencyMultiplier;
  }

  if (options?.G && abilities && effectivePlayerHitFrequency > 0 && options?.mode !== "event") {
    onHitPlayerDebuffs = monsterOnHitPlayerIncomingImpact(
      options.G,
      abilities,
      effectivePlayerHitFrequency,
      options.targetMonsterKey,
      effectivePlayer,
    );
    if (onHitPlayerDebuffs.lines.length > 0) {
      incomingBuffLines.push(...onHitPlayerDebuffs.lines);
    }
    if (onHitPlayerDebuffs.incdmgampBonus > 0) {
      effectivePlayer = {
        ...effectivePlayer,
        incdmgamp: (effectivePlayer.incdmgamp ?? 0) + onHitPlayerDebuffs.incdmgampBonus,
      };
    }
  }

  if (options?.G && options.targetMonsterKey && options?.mode !== "event") {
    poisonousAttackDebuffs = monsterPoisonousAttackIncomingImpact(
      options.G,
      options.targetMonsterKey,
      monster.frequency ?? 0,
      effectivePlayer,
    );
    if (poisonousAttackDebuffs.lines.length > 0) {
      incomingBuffLines.push(...poisonousAttackDebuffs.lines);
    }
  }

  const noCritHit = estimateHitDamage(monster, effectivePlayer, {
    attackerIsPlayer: false,
    expectedCrit: false,
  });
  const {
    damage: rawHit,
    damageBeforeReflection,
    mitigationMult,
    evasionFactor,
    reflectionFactor,
  } = estimateHitDamage(monster, effectivePlayer, {
    attackerIsPlayer: false,
  });
  const critFactor =
    noCritHit.damageBeforeReflection > 0
      ? damageBeforeReflection / noCritHit.damageBeforeReflection
      : 1;
  // rawHit already includes reflectionFactor from estimateHitDamage.
  let hitDamage = rawHit;
  let freq = monster.frequency ?? 0;
  const playerHp = player.hp ?? 0;

  const incomingChase =
    options?.G && effectivePlayerHitFrequency > 0
      ? resolveMonsterChaseUptime(
          buildMonsterChaseUptimeInput(options.G, {
            targetMonsterKey: options.targetMonsterKey,
            monsterAbilities: abilities,
            classKey: options.classKey,
            gear: options.gear,
            assumeFieldgenDampening: options.assumeFieldgenDampening,
            assumeNightSchedule: options.assumeNightSchedule,
            monsterLevel: options.monsterLevel,
            monsterGrow: options.monsterGrow,
            hitFrequency: effectivePlayerHitFrequency,
            playerAbilities: options.playerAbilities,
            targetImmune: Boolean(monster.immune),
            tangledUptime: expectedTangledUptime(options.G, {
              useSkillRotation: options.useSkillRotation,
              classKey: options.classKey ?? "",
              playerLevel: options.playerLevel ?? 80,
              playerMp: options.playerMp,
              assumeConsumables: options.assumeConsumables,
              inventory: options.inventory,
              gear: options.gear,
            }),
            frozenUptime: expectedFrozenUptime(options.G, {
              useSkillRotation: options.useSkillRotation,
              classKey: options.classKey ?? "",
              playerLevel: options.playerLevel ?? 80,
              playerMp: options.playerMp,
              assumeConsumables: options.assumeConsumables,
              inventory: options.inventory,
              gear: options.gear,
              playerAbilities: options.playerAbilities,
              playerHitFrequency: effectivePlayerHitFrequency,
              targetImmune: Boolean(monster.immune),
            }),
            cursedUptime: expectedCursedUptime(options.G, {
              useSkillRotation: options.useSkillRotation,
              classKey: options.classKey ?? "",
              playerLevel: options.playerLevel ?? 80,
              playerMp: options.playerMp,
              assumeConsumables: options.assumeConsumables,
              inventory: options.inventory,
              gear: options.gear,
            }),
          }),
        )
      : undefined;

  let targetDebuffLines: DpsBreakdown["debuffLines"];
  let eventAutoAttackDps: number | undefined;
  let eventAbilityDps: number | undefined;
  let eventPoisonedUptime: number | undefined;
  let eventPlayerDebuffLines: DpsBreakdown["debuffLines"];
  let eventTimelineLog: CombatTimelineLog | undefined;
  let eventTimelineMetrics:
    | {
        hpDamageTotal: number;
        hpAbsorbedTotal: number;
        mpSpentTotal: number;
        deathAtMs: number | null;
        durationMs: number;
      }
    | undefined;
  const secondChanceAttr0 =
    options?.playerAbilities?.secondchance?.attr0 ??
    (options?.gear && options?.G
      ? collectGearAbilities(options.gear, options.G, options.classKey).secondchance?.attr0
      : undefined) ??
    0;
  const useEventDebuffs = options?.mode === "event" && options?.G && basePlayerHitFrequency > 0;

  if (useEventDebuffs) {
    const simG = options.G!;
    const playerHitFrequency = proccingPlayerHitFrequency;
    const debuffSim =
      createMonsterIncomingDebuffEventSim(simG, {
        playerAbilities: options.playerAbilities,
        playerStun: options.playerStun,
        playerDamageType: options.playerDamageType,
        skillUtilityDebuffs: options.useSkillRotation ? options.skillUtilityDebuffs : undefined,
        targetImmune: monster.immune,
        targetResist: monster,
        mapProc: options.mapKey ? mapProcMultipliers(simG, options.mapKey) : undefined,
        rng: options.rng,
      }) ?? createNoopMonsterIncomingDebuffEventSim();
    const playerIncomingSim = createPlayerIncomingEventSim(simG, {
      targetMonsterKey: options.targetMonsterKey,
      monsterAbilities: abilities,
      monster,
      player: effectivePlayer,
      rng: options.rng,
      assumeFieldgenDampening: options.assumeFieldgenDampening,
    });
    const playerOutgoingHit = estimateHitDamage(
      {
        attack: player.attack ?? 0,
        frequency: playerHitFrequency,
        damage_type:
          (options.playerDamageType as CombatEntity["damage_type"]) ?? player.damage_type,
      },
      monster,
    ).damage;
    const mshieldForLog =
      options.assumeMshield ??
      Boolean(options.useSkillRotation && paladinMshieldEligible(simG, options.classKey));
    const auraSeeds: { key: string; label: string; side: "player" | "target" }[] = [];
    const liveBuffSkillKeys = new Set(defensiveSelfBuffs.map((b) => `skill:${b.skillKey}`));
    for (const line of incomingBuffLines) {
      // Live defensive casts paint real windows; skip full-fight seeds for those.
      if (liveBuffSkillKeys.has(line.key)) continue;
      auraSeeds.push({ key: line.key, label: line.label, side: "player" });
    }
    const earlyPotionConfig = resolvePotionSimConfig({
      potionSim: options.potionSim,
      assumeMpPotions: options.assumeMpPotions,
    });
    const earlyMpPotionDef =
      earlyPotionConfig.enabled && earlyPotionConfig.mpPotion
        ? potionDefByKey(simG, earlyPotionConfig.mpPotion)
        : null;
    const earlyMpRegen =
      earlyMpPotionDef != null
        ? potionRestorePerSecond(earlyMpPotionDef, simG, {
            poisoned: earlyPotionConfig.poisoned,
          })
        : 0;
    const earlyHpPotionDef =
      earlyPotionConfig.enabled && earlyPotionConfig.hpPotion
        ? potionDefByKey(simG, earlyPotionConfig.hpPotion)
        : null;
    const playerMpForLog = options.playerMp ?? (player as { mp?: number }).mp ?? 0;
    const playerLevelForLog = options.playerLevel ?? 80;
    const timelineHeals: {
      key: string;
      label: string;
      damage: number;
      intervalMs: number;
    }[] = [];
    if (options.useSkillRotation && options.classKey === "paladin") {
      const selfheal = estimateSelfhealHpPerSecond(simG, playerLevelForLog, effectivePlayer, {
        targetPoisoned: false,
        mpRegenPerSec: earlyMpRegen,
      });
      if (selfheal && selfheal.castsPerSecond > 0) {
        timelineHeals.push({
          key: "selfheal",
          label: simG.skills?.selfheal?.name ?? "Heal",
          damage: selfheal.perCast,
          intervalMs: 1000 / selfheal.castsPerSecond,
        });
      }
    }
    if (options.useSkillRotation && options.classKey === "priest") {
      const partyheal = estimatePartyhealHpPerSecond(simG, playerLevelForLog, effectivePlayer, {
        targetPoisoned: false,
        mpRegenPerSec: earlyMpRegen,
      });
      if (partyheal && partyheal.castsPerSecond > 0) {
        timelineHeals.push({
          key: "partyheal",
          label: simG.skills?.partyheal?.name ?? "Party Heal",
          damage: partyheal.perCast,
          intervalMs: 1000 / partyheal.castsPerSecond,
        });
      }
    }
    const timelineHpPotions =
      earlyHpPotionDef != null
        ? [
            {
              key: `potion:${earlyHpPotionDef.key}`,
              label: earlyHpPotionDef.label ?? earlyHpPotionDef.key,
              damage: earlyHpPotionDef.restore,
              intervalMs: earlyHpPotionDef.cooldownMs,
            },
          ]
        : [];
    const timelineMpPotions =
      earlyMpPotionDef != null && mshieldForLog && playerMpForLog > 0
        ? [
            {
              key: `potion:${earlyMpPotionDef.key}`,
              label: earlyMpPotionDef.label ?? earlyMpPotionDef.key,
              damage: earlyMpPotionDef.restore,
              intervalMs: earlyMpPotionDef.cooldownMs,
            },
          ]
        : [];
    const lifestealPerHit =
      (effectivePlayer.lifesteal ?? 0) > 0 && playerOutgoingHit > 0
        ? onHitSustain(effectivePlayer, playerOutgoingHit, monster.hp).lifestealHp
        : 0;
    const manastealPerHit =
      mshieldForLog && (effectivePlayer.manasteal ?? 0) > 0 && playerOutgoingHit > 0
        ? onHitSustain(
            effectivePlayer,
            playerOutgoingHit,
            monster.hp,
            (monster as { mp?: number }).mp,
          ).manastealMp
        : 0;
    const playerDamageTypeForRisk =
      (options.playerDamageType as CombatEntity["damage_type"]) ?? effectivePlayer.damage_type;
    const riskAttacker: CombatEntity = {
      ...effectivePlayer,
      damage_type: playerDamageTypeForRisk,
    };
    const playerHitSelfDamage: { key: string; label: string; damage: number }[] = [];
    if ((monster.reflection ?? 0) > 0 && playerDamageTypeForRisk === "magical") {
      const commence = riskAttacker.attack ?? 0;
      const selfHit = expectedOutgoingReflectionSelfDamage(commence, riskAttacker, monster);
      const expected = selfHit * (Math.min(100, monster.reflection ?? 0) / 100);
      if (expected > 0) {
        playerHitSelfDamage.push({
          key: "reflection",
          label: "Reflect risk",
          damage: expected,
        });
      }
    }
    if ((monster.dreturn ?? 0) > 0) {
      const dreturnHit = dreturnSelfDamagePerHit(riskAttacker, monster, riskAttacker.attack ?? 0);
      if (dreturnHit > 0) {
        playerHitSelfDamage.push({
          key: "dreturn",
          label: "Dreturn risk",
          damage: dreturnHit,
        });
      }
    }
    const timeline = simulateIncomingAutoAttackTimeline({
      durationMs: options.durationMs ?? INCOMING_EVENT_SIM_MS,
      hitDamage,
      baseFrequency: freq,
      playerHitFrequency,
      debuffSim,
      playerIncomingSim,
      playerHitDamage: playerOutgoingHit,
      targetHp: monster.hp,
      rng: options.rng,
      warpOnHitChance: incomingChase?.warpChance ?? 0,
      warpRepositionMs: incomingChase?.repositionMs,
      escapistActive: incomingChase?.escapistActive ?? false,
      defensiveSelfBuffs: defensiveSelfBuffs.length > 0 ? defensiveSelfBuffs : undefined,
      remittigate:
        defensiveSelfBuffs.length > 0
          ? {
              monster,
              player: effectivePlayer,
              baseReflection: gearReflection,
              G: simG,
            }
          : undefined,
      recordTimeline:
        playerHp > 0
          ? {
              playerHp,
              abilityHits: buildTimelineMonsterAbilityHitSchedules(
                simG,
                abilities,
                monster,
                effectivePlayer,
                options.rng ?? (() => 0),
              ).map((row) => ({
                key: row.key,
                label: row.label,
                damage: row.damage,
                intervalMs: row.cooldownMs,
                nextAt: row.nextAt,
                conditionKey: row.conditionKey,
                conditionDurationMs: row.conditionDurationMs,
                remittigateAttacker: row.remittigateAttacker,
              })),
              heals: timelineHeals,
              hpPotions: timelineHpPotions,
              mpPotions: timelineMpPotions.length > 0 ? timelineMpPotions : undefined,
              assumePoisoned: earlyPotionConfig.poisoned || undefined,
              lifestealPerHit: lifestealPerHit > 0 ? lifestealPerHit : undefined,
              manastealPerHit: manastealPerHit > 0 ? manastealPerHit : undefined,
              playerHitSelfDamage: playerHitSelfDamage.length > 0 ? playerHitSelfDamage : undefined,
              sugarrush:
                sugarrushAttr0 > 0
                  ? {
                      attr0: sugarrushAttr0,
                      durationMs: sugarrushDurationMs(simG),
                      frequencyBonus: sugarrushFrequencyBonus(simG),
                      label: simG.conditions?.sugarrush?.name ?? "Sugar Rush",
                    }
                  : undefined,
              secondChance:
                secondChanceAttr0 > 0
                  ? { attr0: secondChanceAttr0, label: "Second Chance" }
                  : undefined,
              goldsteal:
                options.targetMonsterKey &&
                monsterGoldstealEnabled(simG, options.targetMonsterKey) &&
                (options.playerGold ?? 0) > 0
                  ? {
                      startingGold: options.playerGold!,
                      perAuto:
                        EXPECTED_MONSTER_GOLDSTEAL_PER_HIT *
                        monsterGoldstealHitLandFactor(monster, effectivePlayer),
                      label: "Goldsteal",
                    }
                  : undefined,
              auraSeeds,
              burnContext: {
                G: simG,
                player: effectivePlayer,
                rng: options.rng,
                onHitBurn:
                  abilities?.burn && (abilities.burn.attr0 ?? 0) > 0
                    ? {
                        chancePercent:
                          (abilities.burn.attr0 ?? 0) *
                          (options.mapKey ? mapProcMultipliers(simG, options.mapKey).burn : 1),
                        unlimited: abilities.burn.unlimited,
                      }
                    : undefined,
              },
              mshield:
                mshieldForLog && playerMpForLog > 0
                  ? {
                      playerMp: playerMpForLog,
                      playerLevel: playerLevelForLog,
                      // Discrete mpPotions restore MP on cast; avoid double-counting continuous regen.
                      mpRegenPerSec: timelineMpPotions.length > 0 ? 0 : earlyMpRegen,
                      label: simG.conditions?.mshield?.name ?? "Mana Shield",
                    }
                  : undefined,
            }
          : undefined,
    });
    const seconds = (options.durationMs ?? INCOMING_EVENT_SIM_MS) / 1000;
    eventAutoAttackDps = timeline.totalDamage / seconds;
    eventAbilityDps = (timeline.abilityDamageTotal ?? 0) / seconds;
    eventPoisonedUptime = timeline.poisonedUptimeFraction;
    eventTimelineLog = timeline.timelineLog;
    eventTimelineMetrics = timeline.timelineMetrics;
    const debuffLinesFromSim = debuffSim.debuffLines(simG);
    targetDebuffLines = debuffLinesFromSim.length > 0 ? debuffLinesFromSim : undefined;
    if (playerIncomingSim) {
      const lines = playerIncomingSim.debuffLines(simG);
      eventPlayerDebuffLines = lines.length > 0 ? lines : undefined;
    }
    if (eventTimelineLog) {
      const extraAuras = [
        ...(eventPlayerDebuffLines ?? []).map((line) => ({
          key: line.key,
          label: line.label,
          side: "player" as const,
          windows: [{ startMs: 0, endMs: eventTimelineLog!.durationMs, ticks: [] as number[] }],
        })),
        ...(targetDebuffLines ?? []).map((line) => ({
          key: line.key,
          label: line.label,
          side: "target" as const,
          windows: [{ startMs: 0, endMs: eventTimelineLog!.durationMs, ticks: [] as number[] }],
        })),
      ];
      if (extraAuras.length > 0) {
        const seen = new Set(eventTimelineLog.auras.map((a) => `${a.side}:${a.key}`));
        for (const aura of extraAuras) {
          const id = `${aura.side}:${aura.key}`;
          if (seen.has(id)) continue;
          seen.add(id);
          eventTimelineLog.auras.push(aura);
        }
      }
    }
  }

  if (eventAutoAttackDps == null && options?.G && effectivePlayerHitFrequency > 0) {
    const debuff = monsterIncomingDebuffImpact({
      G: options.G,
      playerAbilities: options.playerAbilities,
      playerHitFrequency: effectivePlayerHitFrequency,
      playerStun: options.playerStun,
      playerDamageType: options.playerDamageType,
      skillUtilityDebuffs: options.useSkillRotation ? options.skillUtilityDebuffs : undefined,
      targetImmune: monster.immune,
      targetResist: monster,
      mapProc: options.mapKey ? mapProcMultipliers(options.G, options.mapKey) : undefined,
    });
    if (debuff.factor < 1 || debuff.outputFactor < 1 || debuff.lines.length > 0) {
      freq *= debuff.factor;
      hitDamage *= debuff.outputFactor;
      targetDebuffLines = debuff.lines;
    }
  }

  if (eventAutoAttackDps == null && incomingChase && incomingChase.chaseUptimeMult < 1) {
    freq *= incomingChase.chaseUptimeMult;
  }

  const sustainLines: DpsBreakdown["sustainLines"] = [];
  if (reflectionFactor < 1 && (effectivePlayer.reflection ?? 0) > 0) {
    sustainLines.push({
      key: "reflection",
      label: "Reflection",
      perSecond: (damageBeforeReflection - rawHit) * freq,
      detail: `${effectivePlayer.reflection}% magical hits reflected (returned to attacker)`,
    });
  }

  let abilityDps = 0;
  let abilityLines: DpsBreakdown["abilityLines"];
  let debuffLines: DpsBreakdown["debuffLines"];
  let abilityHitSchedules: { key?: string; damage: number; intervalMs: number }[] = [];
  if (options?.G && abilities) {
    const abilityResult = estimateMonsterAbilityIncoming(
      abilities,
      options.G,
      monster,
      effectivePlayer,
      {
        mapProc: options.mapKey ? mapProcMultipliers(options.G, options.mapKey) : undefined,
        assumeFieldgenDampening: options.assumeFieldgenDampening,
      },
    );
    abilityDps = abilityResult.abilityDps;
    abilityLines = abilityResult.abilityLines.length > 0 ? abilityResult.abilityLines : undefined;
    if (incomingChase && incomingChase.abilityLines.length > 0) {
      abilityLines = [...(abilityLines ?? []), ...incomingChase.abilityLines];
    }
    debuffLines = abilityResult.debuffLines.length > 0 ? abilityResult.debuffLines : undefined;
    abilityHitSchedules = abilityResult.hitSchedules;
    if (abilityResult.monsterSustainLines.length > 0) {
      for (const line of abilityResult.monsterSustainLines) {
        sustainLines.push({
          key: `monster:${line.key}`,
          label: `${line.label} (monster)`,
          perSecond: line.perSecond,
          detail: line.detail,
        });
      }
    }
  }

  const mshieldActive =
    options?.assumeMshield ??
    Boolean(
      options?.useSkillRotation &&
        options?.G &&
        paladinMshieldEligible(options.G, options.classKey),
    );
  const playerLevel = options?.playerLevel ?? 80;
  const playerMp = options?.playerMp ?? (player as { mp?: number }).mp ?? 0;
  const potionConfig = resolvePotionSimConfig({
    potionSim: options?.potionSim,
    assumeMpPotions: options?.assumeMpPotions,
  });
  const onHitPoisonedUptime = Math.max(
    onHitPlayerDebuffs?.poisonedUptime ?? 0,
    eventPoisonedUptime ?? poisonousAttackDebuffs?.poisonedUptime ?? 0,
  );
  const effectivePoisoned = potionConfig.poisoned || onHitPoisonedUptime >= 0.5;
  const mpPotionDef =
    potionConfig.enabled && potionConfig.mpPotion && options?.G
      ? potionDefByKey(options.G, potionConfig.mpPotion)
      : null;
  const mpRegenPerSec =
    mpPotionDef && options?.G
      ? potionRestorePerSecond(mpPotionDef, options.G, { poisoned: effectivePoisoned })
      : 0;

  let totalDps = hitDamage * freq + abilityDps;
  let autoAttackDps = hitDamage * freq;
  if (eventAutoAttackDps != null) {
    autoAttackDps = eventAutoAttackDps;
    if (eventAbilityDps != null && abilityHitSchedules.length > 0) {
      const scheduledFormulationDps = abilityHitSchedules.reduce(
        (sum, h) => sum + (h.intervalMs > 0 ? h.damage / (h.intervalMs / 1000) : 0),
        0,
      );
      abilityDps = Math.max(0, abilityDps - scheduledFormulationDps) + eventAbilityDps;
    }
    totalDps = eventAutoAttackDps + abilityDps;
  }
  let secondsToDeath: number | null = null;
  let playerBuffLines: DpsBreakdown["debuffLines"];

  if (mshieldActive && playerMp > 0 && playerHp > 0 && options?.G) {
    if (eventTimelineMetrics && eventTimelineLog) {
      const simSec =
        (eventTimelineMetrics.deathAtMs != null
          ? eventTimelineMetrics.deathAtMs
          : eventTimelineMetrics.durationMs) / 1000;
      const avgHpDps = simSec > 0 ? eventTimelineMetrics.hpDamageTotal / simSec : 0;
      const mpDrainPerSec = simSec > 0 ? eventTimelineMetrics.mpSpentTotal / simSec : 0;
      const hpAbsorbedPerSec = simSec > 0 ? eventTimelineMetrics.hpAbsorbedTotal / simSec : 0;
      totalDps = avgHpDps;
      autoAttackDps =
        freq > 0 ? (avgHpDps * (hitDamage * freq)) / Math.max(abilityDps + hitDamage * freq, 1) : 0;
      secondsToDeath =
        eventTimelineMetrics.deathAtMs != null ? eventTimelineMetrics.deathAtMs / 1000 : null;

      if (hpAbsorbedPerSec > 0 || mpDrainPerSec > 0) {
        const dpm = mpDrainPerSec > 0 ? hpAbsorbedPerSec / mpDrainPerSec : 0;
        playerBuffLines = [
          mshieldBuffLine(
            options.G,
            `${hpAbsorbedPerSec.toFixed(0)} HP/s absorbed · ${mpDrainPerSec.toFixed(
              0,
            )} MP/s · ${dpm.toFixed(1)} HP/MP · event sim`,
          ),
        ];
        sustainLines.push({
          key: "mshield:mp",
          label: "Mana Shield drain",
          perSecond: -mpDrainPerSec,
          detail: `${mpDrainPerSec.toFixed(0)} MP/s while shield holds (event sim)`,
        });
      }
    } else {
      const hits = [
        ...(freq > 0 && hitDamage > 0
          ? [{ key: "auto", damage: hitDamage, intervalMs: 1000 / freq }]
          : []),
        ...abilityHitSchedules,
      ];
      const timeline = simulateMshieldIncomingTimeline({
        hits,
        playerHp,
        playerMp,
        playerLevel,
        mpRegenPerSec,
        playerMaxMp: playerMp,
      });
      totalDps = timeline.avgHpDps;
      autoAttackDps =
        freq > 0
          ? (timeline.avgHpDps * (hitDamage * freq)) / Math.max(abilityDps + hitDamage * freq, 1)
          : 0;
      if (hitDamage > 0) {
        hitDamage = timeline.firstAutoHpDamage ?? hitDamage;
      }
      secondsToDeath = timeline.secondsToDeath;

      if (timeline.hpAbsorbedPerSec > 0 || timeline.mpDrainPerSec > 0) {
        const dpm =
          timeline.mpDrainPerSec > 0 ? timeline.hpAbsorbedPerSec / timeline.mpDrainPerSec : 0;
        playerBuffLines = [
          mshieldBuffLine(
            options.G,
            `${timeline.hpAbsorbedPerSec.toFixed(
              0,
            )} HP/s absorbed · ${timeline.mpDrainPerSec.toFixed(0)} MP/s · ${dpm.toFixed(1)} HP/MP`,
          ),
        ];
        sustainLines.push({
          key: "mshield:mp",
          label: "Mana Shield drain",
          perSecond: -timeline.mpDrainPerSec,
          detail: `${timeline.mpDrainPerSec.toFixed(0)} MP/s while shield holds`,
        });
      }
    }
  } else if (eventAutoAttackDps == null) {
    totalDps = hitDamage * freq + abilityDps;
  }

  const potionConfigForSustain = potionConfig;
  if (options?.G && potionConfigForSustain.enabled) {
    for (const line of potionSustainLines(options.G, potionConfigForSustain)) {
      if (line.key.includes("(HP)")) sustainLines.push(line);
    }
  }

  if (
    options?.G &&
    options.useSkillRotation &&
    options.classKey === "paladin" &&
    options.G.skills?.selfheal
  ) {
    const selfheal = estimateSelfhealHpPerSecond(options.G, playerLevel, effectivePlayer, {
      targetPoisoned: effectivePoisoned,
    });
    if (selfheal) {
      sustainLines.push({
        key: "skill:selfheal",
        label: options.G.skills.selfheal.name ?? "Heal",
        perSecond: selfheal.perSecond,
        detail: `${selfheal.detail} (skill rotation)`,
      });
    }
  }

  if (
    options?.G &&
    options.useSkillRotation &&
    options.classKey === "priest" &&
    options.G.skills?.partyheal
  ) {
    const partyheal = estimatePartyhealHpPerSecond(options.G, playerLevel, effectivePlayer, {
      targetPoisoned: effectivePoisoned,
      mpRegenPerSec,
    });
    if (partyheal) {
      sustainLines.push({
        key: "skill:partyheal",
        label: options.G.skills.partyheal.name ?? "Party Heal",
        perSecond: partyheal.perSecond,
        detail: `${partyheal.detail} (skill rotation · solo/self)`,
      });
    }
  }

  // Server complete_attack heals the attacker on every landed proccing hit (info.lifesteal).
  if ((effectivePlayer.lifesteal ?? 0) > 0 && effectivePlayerHitFrequency > 0) {
    const outgoingHit = estimateHitDamage(effectivePlayer, monster).damage;
    if (outgoingHit > 0) {
      for (const line of buildSustainLines(
        effectivePlayer,
        outgoingHit,
        effectivePlayerHitFrequency,
        monster.hp,
      )) {
        if (line.key !== "lifesteal") continue;
        sustainLines.push({
          ...line,
          detail: `${line.detail} (outgoing on-hit)`,
        });
      }
    }
  }

  const hpRegen =
    sustainLines
      .filter(
        (l) =>
          (l.key.startsWith("potion:") && l.label.includes("(HP)")) ||
          l.key === "skill:selfheal" ||
          l.key === "skill:partyheal" ||
          l.key === "lifesteal",
      )
      .reduce((sum, l) => sum + l.perSecond, 0) ?? 0;

  const riskLines = collectOutgoingSelfDamageRisk(
    effectivePlayer,
    monster,
    effectivePlayerHitFrequency,
    options?.playerDamageType,
    options?.G && options.useSkillRotation && options.classKey
      ? {
          G: options.G,
          splashTargetCount: options.splashTargetCount ?? 0,
          playerMp: options.playerMp,
          skillLines: collectRotationProccingSkillLines(options.G, effectivePlayer, monster, {
            classKey: options.classKey,
            playerLevel: options.playerLevel,
            mainhandWtype: options.gear
              ? mainhandWtypeFromGear(options.gear, options.G)
              : undefined,
            playerMp: options.playerMp,
            playerAttackMpCost: (player as { mp_cost?: number }).mp_cost,
            mpReduction: (player as { mp_reduction?: number }).mp_reduction,
            assumeConsumables: options.assumeConsumables,
            inventory: options.inventory,
            gear: options.gear,
          }),
        }
      : options?.G
      ? { G: options.G }
      : undefined,
  );
  if (options?.G) {
    const landFactor = monsterGoldstealHitLandFactor(monster, effectivePlayer);
    const goldsteal = monsterGoldstealIncomingRisk(
      options.G,
      options.targetMonsterKey,
      monster.frequency ?? 0,
      landFactor,
    );
    if (goldsteal) {
      riskLines.push({
        key: "goldsteal",
        label: "Gold stolen",
        perSecond: goldsteal.perSecond,
        detail: goldsteal.detail,
      });
    }
  }
  const riskPerSecond = riskLines
    .filter((line) => line.key !== "goldsteal")
    .reduce((sum, l) => sum + l.perSecond, 0);

  /** Event Timeline already applied reflect/dreturn/heals into deathAtMs — don't re-fold formulation risk/sustain. */
  const eventTimelineOwnsTtd = Boolean(eventTimelineMetrics && eventTimelineLog);

  if (mshieldActive && secondsToDeath != null && playerHp > 0 && !eventTimelineOwnsTtd) {
    const monsterHpRate = playerHp / secondsToDeath;
    const net = Math.max(0, monsterHpRate + riskPerSecond - hpRegen);
    secondsToDeath = net > 0 ? playerHp / net : null;
  } else if (mshieldActive && secondsToDeath == null && !eventTimelineOwnsTtd) {
    const net = Math.max(0, riskPerSecond - hpRegen);
    secondsToDeath = net > 0 && playerHp > 0 ? playerHp / net : null;
  } else if (secondsToDeath == null) {
    const netDps = Math.max(0, totalDps + riskPerSecond - hpRegen);
    secondsToDeath =
      netDps > 0 && playerHp > 0
        ? playerHp / netDps
        : totalDps + riskPerSecond > 0 && playerHp > 0 && hpRegen >= totalDps + riskPerSecond
        ? null
        : totalDps + riskPerSecond > 0 && playerHp > 0
        ? playerHp / (totalDps + riskPerSecond)
        : null;
  }

  if (secondChanceAttr0 > 0) {
    const line = secondChanceBuffLine(secondChanceAttr0);
    if (!playerBuffLines) playerBuffLines = [];
    playerBuffLines.push(line);
    // Event Timeline already rolls lethal revives into deathAtMs — don't also fold 1/(1-p).
    if (!eventTimelineOwnsTtd && secondsToDeath != null && secondsToDeath > 0) {
      const hpMult = secondChanceEffectiveHpMultiplier(secondChanceAttr0);
      if (hpMult === Number.POSITIVE_INFINITY) {
        secondsToDeath = null;
      } else {
        secondsToDeath *= hpMult;
      }
    }
  }

  if (sugarrushAttr0 > 0 && options?.G) {
    const uptimeFreq = effectiveFrequencyWithSugarrush(
      rawPlayerHitFrequency > 0 ? rawPlayerHitFrequency : 1,
      sugarrushAttr0,
      options.durationMs ?? INCOMING_EVENT_SIM_MS,
      options.G,
    );
    const bonus = Math.max(0, uptimeFreq - (rawPlayerHitFrequency > 0 ? rawPlayerHitFrequency : 1));
    if (!playerBuffLines) playerBuffLines = [];
    playerBuffLines.push({
      key: "sugarrush",
      label: options.G.conditions?.sugarrush?.name ?? "Sugar Rush",
      detail: `${sugarrushAttr0}% on hit · +${sugarrushFrequencyGUnits(
        options.G,
      )} frequency · ~+${bonus.toFixed(1)} expected hits/s`,
    });
  }

  const mergedDebuffLines = dedupeDebuffLines([
    ...(eventPlayerDebuffLines ?? []),
    ...(debuffLines ?? []),
    ...(targetDebuffLines ?? []),
    ...(playerBuffLines ?? []),
    ...(incomingBuffLines ?? []),
  ]);

  const skippedAbilities =
    options?.G && abilities ? collectSkippedMonsterAbilityEffects(options.G, abilities) : [];

  const scaledAbilityDps = mshieldActive ? Math.max(0, totalDps - autoAttackDps) : abilityDps;
  let scaledAbilityLines = abilityLines;
  if (
    mshieldActive &&
    abilityLines &&
    abilityLines.length > 0 &&
    abilityDps > 0 &&
    Math.abs(scaledAbilityDps - abilityDps) > 1e-9
  ) {
    const scale = scaledAbilityDps / abilityDps;
    scaledAbilityLines = abilityLines.map((line) => ({
      ...line,
      dps: line.dps * scale,
    }));
  }

  return {
    hitDamage,
    mitigationMult,
    evasionFactor,
    reflectionFactor,
    critFactor,
    autoAttackDps,
    abilityDps: scaledAbilityDps,
    abilityLines: scaledAbilityLines,
    debuffLines: mergedDebuffLines.length > 0 ? mergedDebuffLines : undefined,
    totalDps,
    sustainLines: sustainLines.length > 0 ? sustainLines : undefined,
    riskLines: riskLines.length > 0 ? riskLines : undefined,
    unsimulatedEffects: skippedAbilities.length > 0 ? skippedAbilities : undefined,
    hitsToKill: hitDamage > 0 && playerHp > 0 ? Math.ceil(playerHp / hitDamage) : null,
    secondsToDeath,
    timelineLog: eventTimelineLog,
  };
}
