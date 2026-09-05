import {
  type CombatTimelineEvent,
  type CombatTimelineLog,
  type TimelineAuraSeries,
  type TimelineResourceSample,
  applyTimelineAura,
  createTimelineAuraBook,
  finalizeTimelineAuras,
  noteTimelineAuraTick,
  pushTimelineEvent,
  pushTimelineResourceSample,
} from "./combatTimelineEvents";
import { applyBurnProc, tickBurnDoTs, type ActiveBurn } from "./conditionModel";
import type { CustomGData } from "../../GDataContext";
import { estimateHitDamage } from "./estimateHitDamage";
import { playerPoisonedFrequencyMultiplier, poisonedPotionMultiplier } from "./gConditions";
import type { HitTarget } from "./hitModifiers";
import type { IncomingDefensiveSelfBuffSchedule } from "./incomingPlayerModifiers";
import { mshieldAbsorbHit } from "./mshieldModel";
import type { MonsterIncomingDebuffEventSim } from "./monsterIncomingDebuffEventSim";
import type { PlayerIncomingEventSim } from "./playerIncomingEventSim";
import { capPlayerReflectionDefault, reflectionBuffCap } from "./reflectionCap";
import { SERVER_EVASION_CAP } from "./serverCombatOverrides";
import { trySecondChanceRevive } from "./secondChance";
import type { CombatEntity } from "./types";

export type IncomingTimelineAbilityHit = {
  key: string;
  label: string;
  damage: number;
  intervalMs: number;
  /**
   * First cast time (ms). Monster ability hits should pass
   * `monsterAbilityFirstProcAtMs` (server spawn `cooldown * random`).
   * Defaults to 0 when omitted (player heals/potions, or deterministic tests).
   */
  nextAt?: number;
  /** Player condition applied on hit (e.g. burned, frozen). */
  conditionKey?: string;
  /** Duration for condition aura bars (from G.conditions / ability stun). */
  conditionDurationMs?: number;
  /**
   * Pre-mitigation ability attacker (server complete_attack uses live defender stats).
   * When set with remittigate, damage is recomputed during self-buff windows.
   */
  remittigateAttacker?: {
    attack: number;
    damage_type: CombatEntity["damage_type"];
    crit?: number;
    critdamage?: number;
  };
};

export type IncomingTimelineAuraSeed = {
  key: string;
  label: string;
  side: "player" | "target";
};

export type IncomingTimelineMshieldOptions = {
  playerMp: number;
  playerLevel: number;
  /** MP restored per second (potions). */
  mpRegenPerSec?: number;
  label?: string;
};

/** Burn DoT context for ability hits that apply G.conditions.burned. */
export type IncomingTimelineBurnContext = {
  G: CustomGData;
  player: HitTarget & { hp?: number };
  rng?: () => number;
  /**
   * Monster `a.burn` on-hit proc (fireroamer / gredpro).
   * Server prepare_attack → burned on landed autos; rolls `(attr0 * map.burn_multiplier)/100` per hit.
   * `chancePercent` should already include the map multiplier (may exceed 100 before Timeline clamp).
   */
  onHitBurn?: { chancePercent: number; unlimited?: boolean };
};

/** Optional WowSims fight-clock recording for Incoming event sims. */
export type IncomingTimelineRecordOptions = {
  playerHp: number;
  /** Monster ability hits interleaved with autos (formulation schedules). */
  abilityHits?: IncomingTimelineAbilityHit[];
  /** Timed heals (selfheal / partyheal) restoring Hero HP. */
  heals?: IncomingTimelineAbilityHit[];
  /** HP potion ticks restoring Hero HP. */
  hpPotions?: IncomingTimelineAbilityHit[];
  /** MP potion ticks restoring Hero MP (Mana Shield fights). */
  mpPotions?: IncomingTimelineAbilityHit[];
  /** Lifesteal HP restored on each successful player hit. */
  lifestealPerHit?: number;
  /** Manasteal MP restored on each successful player hit (Mana Shield fights). */
  manastealPerHit?: number;
  /**
   * Self-damage on each successful player hit (reflective / dreturn monsters).
   * Applied after lifesteal; drains Hero HP (and mshield MP when active).
   */
  playerHitSelfDamage?: { key: string; label: string; damage: number }[];
  /**
   * Monster goldsteal on landed autos (G.monsters.*.goldsteal).
   * `perAuto` is expected gold stolen per non-blocked swing.
   */
  goldsteal?: { startingGold: number; perAuto: number; label?: string };
  /** Debuff/buff bars (typically full-fight for Incoming formulation auras). */
  auraSeeds?: IncomingTimelineAuraSeed[];
  /** Absorb incoming through Mana Shield (MP drain + MP resource row). */
  mshield?: IncomingTimelineMshieldOptions;
  /** Enables burned DoT stacks from ability hits with conditionKey burned. */
  burnContext?: IncomingTimelineBurnContext;
  /**
   * Settings "Poisoned" checkbox — forces potion/heal halving even without event-sim poison auras.
   * Event poisonous/putrid auras also apply at cast time when active.
   */
  assumePoisoned?: boolean;
  /**
   * Gear `a.secondchance.attr0` — on lethal monster→player damage, restore HP to max
   * (server complete_attack). Not applied to reflection/dreturn self-damage or burn ticks.
   */
  secondChance?: { attr0: number; label?: string };
  /**
   * Gear `a.sugarrush` — on player hits, chance to gain G.conditions.sugarrush
   * (+frequency for subsequent player hits; paints player aura).
   */
  sugarrush?: {
    attr0: number;
    durationMs: number;
    frequencyBonus: number;
    label?: string;
  };
};

/** Live class self-buff remittigation (server calculate_player_stats while aura is up). */
export type IncomingRemittigateOptions = {
  monster: CombatEntity;
  /** Player without uptime-averaged class armor/resistance/evasion/reflection. */
  player: CombatEntity;
  /**
   * Uncapped gear reflection before server min(30|50, …).
   * Used to flip Reflective Shield cap while the aura is up.
   */
  baseReflection?: number;
  G?: CustomGData;
};

/** Event-sim monster auto-attack DPS with dynamic incoming debuff windows. */
export function simulateIncomingAutoAttackTimeline(options: {
  durationMs: number;
  hitDamage: number;
  baseFrequency: number;
  playerHitFrequency: number;
  debuffSim: MonsterIncomingDebuffEventSim;
  playerIncomingSim?: PlayerIncomingEventSim | null;
  /** Expected player hit damage for lethal proc guard (gear freeze/stun). */
  playerHitDamage: number;
  targetHp?: number;
  rng?: () => number;
  /** Surviving player hits teleport the monster (warp_on_hit) until it charges back. */
  warpOnHitChance?: number;
  warpRepositionMs?: number;
  /**
   * G.monsters.*.escapist — projectile commence ports the monster (chase downtime).
   * Not kill-gated (unlike warp_on_hit).
   */
  escapistActive?: boolean;
  /**
   * Class defensive self-buffs (hardshell, warcry, phaseout, …).
   * Cast on cooldown; remittigate autos while auras are up when `remittigate` is set.
   */
  defensiveSelfBuffs?: IncomingDefensiveSelfBuffSchedule[];
  remittigate?: IncomingRemittigateOptions;
  /** When set, emit casts + Hero HP samples for Timeline / Replay / Log. */
  recordTimeline?: IncomingTimelineRecordOptions;
}): {
  totalDamage: number;
  attackCount: number;
  blockedCount: number;
  poisonedUptimeFraction: number;
  /** Sum of remittigated (or baked) monster ability hit damage over the fight. */
  abilityDamageTotal?: number;
  timelineLog?: CombatTimelineLog;
  /** Measured Hero HP/MP accounting while recording (for mshield hero DPS). */
  timelineMetrics?: {
    hpDamageTotal: number;
    hpAbsorbedTotal: number;
    mpSpentTotal: number;
    deathAtMs: number | null;
    durationMs: number;
  };
} {
  const {
    durationMs,
    hitDamage,
    baseFrequency,
    playerHitFrequency,
    debuffSim,
    playerIncomingSim,
    playerHitDamage,
    targetHp,
    warpOnHitChance = 0,
    warpRepositionMs = 2000,
    escapistActive = false,
    defensiveSelfBuffs = [],
    remittigate,
    recordTimeline,
  } = options;
  const rng = options.rng ?? Math.random;

  if (durationMs <= 0) {
    return { totalDamage: 0, attackCount: 0, blockedCount: 0, poisonedUptimeFraction: 0 };
  }

  const hasScheduledTimelineWork =
    (recordTimeline?.abilityHits?.some((h) => h.damage > 0 && h.intervalMs > 0) ?? false) ||
    (recordTimeline?.heals?.some((h) => h.damage > 0 && h.intervalMs > 0) ?? false) ||
    (recordTimeline?.hpPotions?.some((h) => h.damage > 0 && h.intervalMs > 0) ?? false) ||
    (recordTimeline?.mpPotions?.some((h) => h.damage > 0 && h.intervalMs > 0) ?? false) ||
    (recordTimeline?.playerHitSelfDamage?.some((r) => r.damage > 0) ?? false) ||
    (recordTimeline?.lifestealPerHit ?? 0) > 0 ||
    (recordTimeline?.manastealPerHit ?? 0) > 0;

  if (
    baseFrequency <= 0 &&
    !hasScheduledTimelineWork &&
    !(playerHitFrequency > 0 && recordTimeline)
  ) {
    return { totalDamage: 0, attackCount: 0, blockedCount: 0, poisonedUptimeFraction: 0 };
  }

  let t = 0;
  let prevT = 0;
  let nextMonsterAt = baseFrequency > 0 ? 0 : Number.POSITIVE_INFINITY;
  let nextPlayerAt = playerHitFrequency > 0 ? 0 : Number.POSITIVE_INFINITY;
  let totalDamage = 0;
  let abilityDamageTotal = 0;
  let attackCount = 0;
  let blockedCount = 0;

  const casts: CombatTimelineEvent[] | undefined = recordTimeline ? [] : undefined;
  const playerHpSamples: TimelineResourceSample[] | undefined = recordTimeline ? [] : undefined;
  const mpSamples: TimelineResourceSample[] | undefined =
    recordTimeline?.mshield != null ? [] : undefined;
  const goldSamples: TimelineResourceSample[] | undefined =
    recordTimeline?.goldsteal != null && recordTimeline.goldsteal.startingGold > 0 ? [] : undefined;
  const auraBook = recordTimeline ? createTimelineAuraBook() : null;
  let heroHp = recordTimeline?.playerHp ?? 0;
  const heroHpMax = Math.max(1, recordTimeline?.playerHp ?? 1);
  let deathAtMs: number | null = null;
  let hpDamageTotal = 0;
  let hpAbsorbedTotal = 0;
  let mpSpentTotal = 0;
  const mshieldOpts = recordTimeline?.mshield;
  let mp = mshieldOpts?.playerMp ?? 0;
  const mpMax = Math.max(1, mshieldOpts?.playerMp ?? 1);
  const mpRegenPerMs = (mshieldOpts?.mpRegenPerSec ?? 0) / 1000;
  let lastMpRegenAt = 0;
  const mshieldLabel = mshieldOpts?.label ?? "Mana Shield";
  const playerLevel = mshieldOpts?.playerLevel ?? 80;
  const goldstealOpts = recordTimeline?.goldsteal;
  let gold = goldstealOpts?.startingGold ?? 0;
  const goldMax = Math.max(1, goldstealOpts?.startingGold ?? 1);
  const goldstealLabel = goldstealOpts?.label ?? "Goldsteal";
  const goldstealPerAuto = goldstealOpts?.perAuto ?? 0;

  const abilityRows =
    recordTimeline?.abilityHits
      ?.filter((h) => h.damage > 0 && h.intervalMs > 0)
      .map((h) => ({
        key: h.key,
        label: h.label,
        damage: h.damage,
        intervalMs: h.intervalMs,
        conditionKey: h.conditionKey,
        conditionDurationMs: h.conditionDurationMs,
        remittigateAttacker: h.remittigateAttacker,
        // Preserve spawn-phased first cast from buildTimelineMonsterAbilityHitSchedules.
        nextAt: h.nextAt ?? 0,
      })) ?? [];
  let nextAbilityAt =
    abilityRows.length > 0
      ? Math.min(...abilityRows.map((r) => r.nextAt))
      : Number.POSITIVE_INFINITY;

  const burnContext = recordTimeline?.burnContext;
  let playerBurns: ActiveBurn[] = [];
  const burnedLabel = burnContext?.G.conditions?.burned?.name ?? "Burned";
  const assumePoisoned = Boolean(recordTimeline?.assumePoisoned);
  const sugarrushOpts = recordTimeline?.sugarrush;
  let sugarrushUntil = 0;
  const sugarrushLabel = sugarrushOpts?.label ?? "Sugar Rush";
  const sugarrushProcRate =
    sugarrushOpts && sugarrushOpts.attr0 > 0 ? Math.min(1, sugarrushOpts.attr0 / 100) : 0;
  const sugarrushDurationMs = sugarrushOpts?.durationMs ?? 0;
  const sugarrushFrequencyBonus = sugarrushOpts?.frequencyBonus ?? 0;

  const isPoisonedAt = (atMs: number) => {
    if (assumePoisoned) return true;
    return (
      playerIncomingSim
        ?.playerDebuffAurasAt(atMs)
        .some((a) => a.key === "poisoned" && a.endMs > atMs) ?? false
    );
  };

  const scaleHealAmount = (atMs: number, amount: number) => {
    if (!(amount > 0) || !isPoisonedAt(atMs) || !burnContext?.G) return amount;
    const healm = burnContext.G.conditions?.poisoned?.healm ?? 0.25;
    return Math.round(amount * healm);
  };

  const scalePotionAmount = (atMs: number, amount: number) => {
    if (!(amount > 0) || !isPoisonedAt(atMs) || !burnContext?.G) return amount;
    return Math.round(amount * poisonedPotionMultiplier(burnContext.G));
  };

  /** Server calculate_common_stats: poisoned multiplies player frequency. */
  const playerFrequencyMultAt = (atMs: number) => {
    if (!isPoisonedAt(atMs)) return 1;
    return burnContext?.G ? playerPoisonedFrequencyMultiplier(burnContext.G, true) : 0.9;
  };

  const healRows =
    recordTimeline?.heals
      ?.filter((h) => h.damage > 0 && h.intervalMs > 0)
      .map((h) => ({
        key: h.key,
        label: h.label,
        damage: h.damage,
        intervalMs: h.intervalMs,
        nextAt: 0,
      })) ?? [];
  const hpPotionRows =
    recordTimeline?.hpPotions
      ?.filter((h) => h.damage > 0 && h.intervalMs > 0)
      .map((h) => ({
        key: h.key,
        label: h.label,
        damage: h.damage,
        intervalMs: h.intervalMs,
        nextAt: 0,
      })) ?? [];
  const mpPotionRows =
    recordTimeline?.mpPotions
      ?.filter((h) => h.damage > 0 && h.intervalMs > 0)
      .map((h) => ({
        key: h.key,
        label: h.label,
        damage: h.damage,
        intervalMs: h.intervalMs,
        nextAt: 0,
      })) ?? [];
  const lifestealPerHit = recordTimeline?.lifestealPerHit ?? 0;
  const manastealPerHit = recordTimeline?.manastealPerHit ?? 0;
  const playerHitSelfDamage =
    recordTimeline?.playerHitSelfDamage?.filter((r) => r.damage > 0) ?? [];
  let nextHealAt =
    healRows.length > 0 ? Math.min(...healRows.map((r) => r.nextAt)) : Number.POSITIVE_INFINITY;
  let nextHpPotionAt =
    hpPotionRows.length > 0
      ? Math.min(...hpPotionRows.map((r) => r.nextAt))
      : Number.POSITIVE_INFINITY;
  let nextMpPotionAt =
    mpPotionRows.length > 0
      ? Math.min(...mpPotionRows.map((r) => r.nextAt))
      : Number.POSITIVE_INFINITY;

  const defensiveBuffRows = defensiveSelfBuffs
    .filter((b) => b.cooldownMs > 0 && b.durationMs > 0)
    .map((b) => ({
      ...b,
      nextAt: 0,
    }));
  let nextDefensiveBuffAt =
    defensiveBuffRows.length > 0
      ? Math.min(...defensiveBuffRows.map((r) => r.nextAt))
      : Number.POSITIVE_INFINITY;
  const selfBuffArmorUntil: Record<string, number> = {};
  const selfBuffArmorAdd: Record<string, number> = {};
  const selfBuffResistanceUntil: Record<string, number> = {};
  const selfBuffResistanceAdd: Record<string, number> = {};
  const selfBuffEvasionUntil: Record<string, number> = {};
  const selfBuffEvasionAdd: Record<string, number> = {};
  const selfBuffReflectionUntil: Record<string, number> = {};
  const selfBuffReflectionAdd: Record<string, number> = {};

  const selfBuffArmorAt = (atMs: number) => {
    let add = 0;
    for (const [key, until] of Object.entries(selfBuffArmorUntil)) {
      if (atMs < until) add += selfBuffArmorAdd[key] ?? 0;
    }
    return add;
  };
  const selfBuffResistanceAt = (atMs: number) => {
    let add = 0;
    for (const [key, until] of Object.entries(selfBuffResistanceUntil)) {
      if (atMs < until) add += selfBuffResistanceAdd[key] ?? 0;
    }
    return add;
  };
  const selfBuffEvasionAt = (atMs: number) => {
    let add = 0;
    for (const [key, until] of Object.entries(selfBuffEvasionUntil)) {
      if (atMs < until) add += selfBuffEvasionAdd[key] ?? 0;
    }
    return add;
  };
  const selfBuffReflectionAt = (atMs: number) => {
    let add = 0;
    for (const [key, until] of Object.entries(selfBuffReflectionUntil)) {
      if (atMs < until) add += selfBuffReflectionAdd[key] ?? 0;
    }
    return add;
  };

  const livePlayerAt = (atMs: number): CombatEntity | null => {
    if (!remittigate) return null;
    const armorAdd = selfBuffArmorAt(atMs);
    const resistanceAdd = selfBuffResistanceAt(atMs);
    const evasionAdd = selfBuffEvasionAt(atMs);
    const reflectionAdd = selfBuffReflectionAt(atMs);
    if (armorAdd === 0 && resistanceAdd === 0 && evasionAdd === 0 && reflectionAdd === 0) {
      return remittigate.player;
    }
    const baseReflection = remittigate.baseReflection ?? remittigate.player.reflection ?? 0;
    const reflection =
      reflectionAdd > 0
        ? Math.min(reflectionBuffCap(remittigate.G), Math.max(0, baseReflection + reflectionAdd))
        : capPlayerReflectionDefault(baseReflection);
    return {
      ...remittigate.player,
      armor: Math.max(0, (remittigate.player.armor ?? 0) + armorAdd),
      resistance: Math.max(0, (remittigate.player.resistance ?? 0) + resistanceAdd),
      evasion: Math.min(
        SERVER_EVASION_CAP,
        Math.max(0, (remittigate.player.evasion ?? 0) + evasionAdd),
      ),
      reflection,
    };
  };

  const liveHitDamageAt = (atMs: number) => {
    if (!remittigate) return hitDamage;
    if (
      selfBuffArmorAt(atMs) === 0 &&
      selfBuffResistanceAt(atMs) === 0 &&
      selfBuffEvasionAt(atMs) === 0 &&
      selfBuffReflectionAt(atMs) === 0
    ) {
      return hitDamage;
    }
    const livePlayer = livePlayerAt(atMs);
    if (!livePlayer) return hitDamage;
    return estimateHitDamage(remittigate.monster, livePlayer, {
      attackerIsPlayer: false,
    }).damage;
  };

  const liveAbilityDamageAt = (
    atMs: number,
    row: {
      damage: number;
      remittigateAttacker?: IncomingTimelineAbilityHit["remittigateAttacker"];
    },
  ) => {
    if (!remittigate || !row.remittigateAttacker) return row.damage;
    const livePlayer = livePlayerAt(atMs);
    if (!livePlayer) return row.damage;
    const attacker: CombatEntity = {
      attack: row.remittigateAttacker.attack,
      frequency: 0,
      damage_type: row.remittigateAttacker.damage_type,
      crit: row.remittigateAttacker.crit,
      critdamage: row.remittigateAttacker.critdamage,
    };
    return estimateHitDamage(attacker, livePlayer, { attackerIsPlayer: false }).damage;
  };

  const samplePoisoned = (toMs: number) => {
    playerIncomingSim?.accumulatePoisonedMs(prevT, toMs);
    prevT = toMs;
  };

  const sampleHeroHp = (atMs: number) => {
    if (!playerHpSamples) return;
    pushTimelineResourceSample(playerHpSamples, atMs, Math.max(0, heroHp));
  };

  const sampleMp = (atMs: number) => {
    if (!mpSamples) return;
    pushTimelineResourceSample(mpSamples, atMs, Math.max(0, mp));
  };

  const sampleGold = (atMs: number) => {
    if (!goldSamples) return;
    pushTimelineResourceSample(goldSamples, atMs, Math.max(0, gold));
  };

  const applyGoldsteal = (atMs: number) => {
    if (!goldstealOpts || !(goldstealPerAuto > 0) || gold <= 0) return;
    const stolen = Math.min(gold, goldstealPerAuto);
    if (!(stolen > 0)) return;
    gold -= stolen;
    sampleGold(atMs);
    pushTimelineEvent(casts, {
      tMs: atMs,
      kind: "skill",
      key: "goldsteal",
      label: goldstealLabel,
      damage: stolen,
    });
  };

  const applyMpRegen = (toMs: number) => {
    if (!mshieldOpts || mpRegenPerMs <= 0 || toMs <= lastMpRegenAt) return;
    const gained = (toMs - lastMpRegenAt) * mpRegenPerMs;
    const next = Math.min(mpMax, mp + gained);
    if (next !== mp) {
      mp = next;
      sampleMp(toMs);
    }
    lastMpRegenAt = toMs;
  };

  const applyHeroDamage = (
    atMs: number,
    amount: number,
    opts?: { allowSecondChance?: boolean },
  ) => {
    if (!recordTimeline || !(amount > 0) || deathAtMs != null) return;
    applyMpRegen(atMs);
    let hpDamage = amount;
    if (mshieldOpts) {
      const absorbed = mshieldAbsorbHit(amount, mp, playerLevel);
      mp = absorbed.mpAfter;
      hpDamage = absorbed.hpDamage;
      hpAbsorbedTotal += absorbed.hpAbsorbed;
      mpSpentTotal += absorbed.mpSpent;
      sampleMp(atMs);
      if (absorbed.hpAbsorbed > 0 && auraBook) {
        applyTimelineAura(auraBook, "mshield", mshieldLabel, "player", atMs, atMs + 400);
      }
    }
    if (hpDamage > 0) {
      hpDamageTotal += hpDamage;
      heroHp = Math.max(0, heroHp - hpDamage);
      sampleHeroHp(atMs);
      if (heroHp <= 0) {
        const sc = recordTimeline.secondChance;
        if (opts?.allowSecondChance && sc && sc.attr0 > 0 && trySecondChanceRevive(sc.attr0, rng)) {
          heroHp = heroHpMax;
          sampleHeroHp(atMs);
          pushTimelineEvent(casts, {
            tMs: atMs,
            kind: "skill",
            key: "secondchance",
            label: sc.label ?? "Second Chance",
            damage: heroHpMax,
          });
          if (auraBook) {
            applyTimelineAura(
              auraBook,
              "secondchance",
              sc.label ?? "Second Chance",
              "player",
              atMs,
              atMs + 400,
            );
          }
        } else {
          deathAtMs = atMs;
        }
      }
    }
  };

  const applyHeroHeal = (atMs: number, amount: number, auraKey?: string, auraLabel?: string) => {
    if (!recordTimeline || !(amount > 0) || deathAtMs != null) return;
    if (heroHp >= heroHpMax) return;
    heroHp = Math.min(heroHpMax, heroHp + amount);
    sampleHeroHp(atMs);
    if (auraBook && auraKey) {
      applyTimelineAura(auraBook, auraKey, auraLabel ?? auraKey, "player", atMs, atMs + 400);
    }
  };

  const applyMpPotion = (atMs: number, amount: number, key: string, label: string) => {
    if (!recordTimeline || !mshieldOpts || !(amount > 0) || deathAtMs != null) return;
    applyMpRegen(atMs);
    if (mp >= mpMax) return;
    const restored = scalePotionAmount(atMs, amount);
    if (!(restored > 0)) return;
    mp = Math.min(mpMax, mp + restored);
    sampleMp(atMs);
    pushTimelineEvent(casts, {
      tMs: atMs,
      kind: "skill",
      key,
      label,
      damage: restored,
    });
  };

  const applyManasteal = (atMs: number, amount: number) => {
    if (!recordTimeline || !mshieldOpts || !(amount > 0) || deathAtMs != null) return;
    applyMpRegen(atMs);
    if (mp >= mpMax) return;
    const gained = Math.min(mpMax - mp, amount);
    if (!(gained > 0)) return;
    mp += gained;
    sampleMp(atMs);
    pushTimelineEvent(casts, {
      tMs: atMs,
      kind: "skill",
      key: "manasteal",
      label: "Manasteal",
      damage: gained,
    });
  };

  /** Direct HP drain (burn ticks) — does not go through mana shield. */
  const applyHeroHpDirect = (atMs: number, amount: number) => {
    if (!recordTimeline || !(amount > 0) || deathAtMs != null) return;
    hpDamageTotal += amount;
    heroHp = Math.max(0, heroHp - amount);
    sampleHeroHp(atMs);
    if (heroHp <= 0) deathAtMs = atMs;
  };

  const advanceBurns = (fromMs: number, toMs: number) => {
    const delta = toMs - fromMs;
    if (!(delta > 0) || playerBurns.length === 0) return;
    const tick = tickBurnDoTs(playerBurns, delta);
    playerBurns = tick.burns;
    if (tick.damage > 0) {
      applyHeroHpDirect(toMs, tick.damage);
      if (auraBook) {
        const burnEnd = toMs + Math.max(delta, ...playerBurns.map((b) => b.msRemaining), 0);
        applyTimelineAura(auraBook, "burned", burnedLabel, "player", toMs, burnEnd);
        noteTimelineAuraTick(auraBook, "burned", toMs);
      }
    }
  };

  const paintPlayerIncomingDebuffAuras = (atMs: number) => {
    if (!auraBook || !playerIncomingSim) return;
    for (const aura of playerIncomingSim.playerDebuffAurasAt(atMs)) {
      if (aura.endMs > atMs) {
        applyTimelineAura(auraBook, aura.key, aura.label, "player", atMs, aura.endMs);
      }
    }
  };

  const paintTargetDebuffAuras = (atMs: number) => {
    if (!auraBook) return;
    for (const aura of debuffSim.targetDebuffAurasAt(atMs)) {
      if (aura.endMs > atMs) {
        applyTimelineAura(auraBook, aura.key, aura.label, "target", atMs, aura.endMs);
      }
    }
  };

  const tryMonsterOnHitBurn = (atMs: number, landedDamage: number) => {
    const onHit = burnContext?.onHitBurn;
    if (!burnContext || !onHit || !(landedDamage > 0) || deathAtMs != null) return;
    const chance = Math.min(1, Math.max(0, onHit.chancePercent) / 100);
    if (!(chance > 0) || rng() >= chance) return;
    playerBurns = applyBurnProc(
      playerBurns,
      landedDamage,
      onHit.unlimited,
      { ...burnContext.player, hp: heroHp },
      burnContext.G,
      burnContext.rng ?? rng,
    );
    if (auraBook && playerBurns.length > 0) {
      const burnEnd = atMs + Math.max(...playerBurns.map((b) => b.msRemaining), 0);
      applyTimelineAura(auraBook, "burned", burnedLabel, "player", atMs, burnEnd);
    }
  };

  if (playerHpSamples) sampleHeroHp(0);
  if (mpSamples) sampleMp(0);
  if (goldSamples) sampleGold(0);

  while (t < durationMs) {
    debuffSim.tick(t);
    const abilityCasts = playerIncomingSim?.tick(t) ?? [];
    for (const cast of abilityCasts) {
      pushTimelineEvent(casts, {
        tMs: t,
        kind: "skill",
        key: cast.key,
        label: cast.label,
        damage: 0,
      });
      if (auraBook) {
        applyTimelineAura(
          auraBook,
          cast.conditionKey,
          cast.conditionLabel,
          "player",
          t,
          cast.endMs,
        );
      }
    }
    paintPlayerIncomingDebuffAuras(t);
    paintTargetDebuffAuras(t);

    // Cast defensive self-buffs before monster autos at this tick (apply_stats order).
    if (t >= nextDefensiveBuffAt && defensiveBuffRows.length > 0) {
      for (const row of defensiveBuffRows) {
        if (row.nextAt !== t) continue;
        const endMs = t + row.durationMs;
        if (row.armor !== 0) {
          selfBuffArmorAdd[row.conditionKey] = row.armor;
          selfBuffArmorUntil[row.conditionKey] = Math.max(
            selfBuffArmorUntil[row.conditionKey] ?? 0,
            endMs,
          );
        }
        if (row.resistance !== 0) {
          selfBuffResistanceAdd[row.conditionKey] = row.resistance;
          selfBuffResistanceUntil[row.conditionKey] = Math.max(
            selfBuffResistanceUntil[row.conditionKey] ?? 0,
            endMs,
          );
        }
        if (row.evasion !== 0) {
          selfBuffEvasionAdd[row.conditionKey] = row.evasion;
          selfBuffEvasionUntil[row.conditionKey] = Math.max(
            selfBuffEvasionUntil[row.conditionKey] ?? 0,
            endMs,
          );
        }
        if (row.reflection !== 0) {
          selfBuffReflectionAdd[row.conditionKey] = row.reflection;
          selfBuffReflectionUntil[row.conditionKey] = Math.max(
            selfBuffReflectionUntil[row.conditionKey] ?? 0,
            endMs,
          );
        }
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "skill",
          key: row.skillKey,
          label: row.label,
          damage: 0,
        });
        if (auraBook) {
          applyTimelineAura(auraBook, row.conditionKey, row.label, "player", t, endMs);
        }
        row.nextAt = t + row.cooldownMs;
      }
      nextDefensiveBuffAt = Number.POSITIVE_INFINITY;
      for (const row of defensiveBuffRows) {
        if (row.nextAt < nextDefensiveBuffAt) nextDefensiveBuffAt = row.nextAt;
      }
    }

    if (t >= nextPlayerAt) {
      if (playerIncomingSim?.canPlayerHit(t) ?? true) {
        debuffSim.onPlayerHit(t, playerHitDamage, targetHp);
        playerIncomingSim?.onPlayerProcHit(t);
        paintPlayerIncomingDebuffAuras(t);
        paintTargetDebuffAuras(t);
        if (lifestealPerHit > 0) {
          applyHeroHeal(t, lifestealPerHit, "lifesteal", "Lifesteal");
          pushTimelineEvent(casts, {
            tMs: t,
            kind: "skill",
            key: "lifesteal",
            label: "Lifesteal",
            damage: lifestealPerHit,
          });
        }
        if (manastealPerHit > 0) {
          applyManasteal(t, manastealPerHit);
        }
        for (const risk of playerHitSelfDamage) {
          pushTimelineEvent(casts, {
            tMs: t,
            kind: "skill",
            key: risk.key,
            label: risk.label,
            damage: risk.damage,
          });
          applyHeroDamage(t, risk.damage);
        }
        const lethal = targetHp != null && playerHitDamage >= targetHp;
        if (escapistActive) {
          nextMonsterAt = Math.max(nextMonsterAt, t + warpRepositionMs);
          pushTimelineEvent(casts, {
            tMs: t,
            kind: "skill",
            key: "monster:escapist",
            label: "Escapist",
            damage: 0,
          });
          if (auraBook) {
            applyTimelineAura(auraBook, "escapist", "Escapist", "target", t, t + warpRepositionMs);
          }
        }
        if (
          !lethal &&
          warpOnHitChance > 0 &&
          !debuffSim.multipliersAt(t).blocksAttacks &&
          rng() < warpOnHitChance
        ) {
          nextMonsterAt = Math.max(nextMonsterAt, t + warpRepositionMs);
          pushTimelineEvent(casts, {
            tMs: t,
            kind: "skill",
            key: "mability:warp_on_hit",
            label: "Warp on hit",
            damage: 0,
          });
          if (auraBook) {
            applyTimelineAura(
              auraBook,
              "warp_on_hit",
              "Warp on hit",
              "target",
              t,
              t + warpRepositionMs,
            );
          }
        }
        if (sugarrushProcRate > 0 && sugarrushDurationMs > 0 && rng() < sugarrushProcRate) {
          const endMs = Math.max(sugarrushUntil, t + sugarrushDurationMs);
          sugarrushUntil = endMs;
          pushTimelineEvent(casts, {
            tMs: t,
            kind: "skill",
            key: "sugarrush",
            label: sugarrushLabel,
            damage: 0,
          });
          if (auraBook) {
            applyTimelineAura(auraBook, "sugarrush", sugarrushLabel, "player", t, endMs);
          }
        }
        const sugarrushBonus = t < sugarrushUntil ? sugarrushFrequencyBonus : 0;
        const effPlayerFreq =
          playerHitFrequency *
            playerFrequencyMultAt(t) *
            (playerIncomingSim?.playerHitFrequencyMultiplierAt(t) ?? 1) +
          sugarrushBonus;
        nextPlayerAt += effPlayerFreq > 0 ? 1000 / effPlayerFreq : 50;
      } else {
        nextPlayerAt = t + 50;
      }
    }

    if (t >= nextMonsterAt) {
      const mult = debuffSim.multipliersAt(t);
      const incDmgAmp = playerIncomingSim?.incDmgAmpMultiplierAt(t) ?? 1;
      if (mult.blocksAttacks) {
        blockedCount += 1;
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "miss",
          key: "auto",
          label: "Auto attack",
          damage: 0,
        });
      } else {
        const dmg = liveHitDamageAt(t) * mult.outputMultiplier * incDmgAmp;
        totalDamage += dmg;
        attackCount += 1;
        playerIncomingSim?.onMonsterAttack(t);
        paintPlayerIncomingDebuffAuras(t);
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "auto",
          key: "auto",
          label: "Auto attack",
          damage: dmg,
        });
        applyHeroDamage(t, dmg, { allowSecondChance: true });
        tryMonsterOnHitBurn(t, dmg);
        applyGoldsteal(t);
      }
      const effFreq = baseFrequency * mult.frequencyMultiplier;
      nextMonsterAt += effFreq > 0 ? 1000 / effFreq : 50;
    }

    if (t >= nextAbilityAt && abilityRows.length > 0) {
      for (const row of abilityRows) {
        if (row.nextAt !== t) continue;
        const dmg = liveAbilityDamageAt(t, row);
        abilityDamageTotal += dmg;
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "skill",
          key: row.key,
          label: row.label,
          damage: dmg,
        });
        applyHeroDamage(t, dmg, { allowSecondChance: true });
        if (row.conditionKey === "burned" && burnContext && dmg > 0) {
          playerBurns = applyBurnProc(
            playerBurns,
            dmg,
            false,
            { ...burnContext.player, hp: heroHp },
            burnContext.G,
            burnContext.rng ?? rng,
          );
          if (auraBook && playerBurns.length > 0) {
            const burnEnd = t + Math.max(...playerBurns.map((b) => b.msRemaining), 0);
            applyTimelineAura(auraBook, "burned", burnedLabel, "player", t, burnEnd);
          }
        } else if (
          row.conditionKey &&
          auraBook &&
          row.conditionDurationMs != null &&
          row.conditionDurationMs > 0
        ) {
          const label =
            burnContext?.G.conditions?.[row.conditionKey as keyof typeof burnContext.G.conditions]
              ?.name ?? row.conditionKey;
          applyTimelineAura(
            auraBook,
            row.conditionKey,
            label,
            "player",
            t,
            t + row.conditionDurationMs,
          );
        }
        row.nextAt = t + row.intervalMs;
      }
      nextAbilityAt = Number.POSITIVE_INFINITY;
      for (const row of abilityRows) {
        if (row.nextAt < nextAbilityAt) nextAbilityAt = row.nextAt;
      }
    }

    if (t >= nextHealAt && healRows.length > 0) {
      for (const row of healRows) {
        if (row.nextAt !== t) continue;
        const restored = scaleHealAmount(t, row.damage);
        applyHeroHeal(t, restored, `skill:${row.key}`, row.label);
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "skill",
          key: row.key,
          label: row.label,
          damage: restored,
        });
        row.nextAt = t + row.intervalMs;
      }
      nextHealAt = Number.POSITIVE_INFINITY;
      for (const row of healRows) {
        if (row.nextAt < nextHealAt) nextHealAt = row.nextAt;
      }
    }

    if (t >= nextHpPotionAt && hpPotionRows.length > 0) {
      for (const row of hpPotionRows) {
        if (row.nextAt !== t) continue;
        const restored = scalePotionAmount(t, row.damage);
        applyHeroHeal(t, restored, row.key, row.label);
        pushTimelineEvent(casts, {
          tMs: t,
          kind: "skill",
          key: row.key,
          label: row.label,
          damage: restored,
        });
        row.nextAt = t + row.intervalMs;
      }
      nextHpPotionAt = Number.POSITIVE_INFINITY;
      for (const row of hpPotionRows) {
        if (row.nextAt < nextHpPotionAt) nextHpPotionAt = row.nextAt;
      }
    }

    if (t >= nextMpPotionAt && mpPotionRows.length > 0) {
      for (const row of mpPotionRows) {
        if (row.nextAt !== t) continue;
        applyMpPotion(t, row.damage, row.key, row.label);
        row.nextAt = t + row.intervalMs;
      }
      nextMpPotionAt = Number.POSITIVE_INFINITY;
      for (const row of mpPotionRows) {
        if (row.nextAt < nextMpPotionAt) nextMpPotionAt = row.nextAt;
      }
    }

    const nextEvent = Math.min(
      nextMonsterAt,
      nextPlayerAt,
      nextAbilityAt,
      nextHealAt,
      nextHpPotionAt,
      nextMpPotionAt,
      nextDefensiveBuffAt,
      durationMs,
    );
    advanceBurns(t, nextEvent);
    samplePoisoned(nextEvent);
    if (mshieldOpts) applyMpRegen(nextEvent);
    t = nextEvent;
  }

  const poisonedUptimeFraction = playerIncomingSim?.poisonedUptimeFraction(durationMs) ?? 0;

  if (!recordTimeline || !casts || !playerHpSamples) {
    return {
      totalDamage,
      attackCount,
      blockedCount,
      poisonedUptimeFraction,
      abilityDamageTotal,
    };
  }

  if (
    playerHpSamples.length === 0 ||
    playerHpSamples[playerHpSamples.length - 1]?.tMs !== durationMs
  ) {
    sampleHeroHp(durationMs);
  }
  if (
    mpSamples &&
    (mpSamples.length === 0 || mpSamples[mpSamples.length - 1]?.tMs !== durationMs)
  ) {
    sampleMp(durationMs);
  }
  if (
    goldSamples &&
    (goldSamples.length === 0 || goldSamples[goldSamples.length - 1]?.tMs !== durationMs)
  ) {
    sampleGold(durationMs);
  }

  const auraEndMs = deathAtMs != null ? Math.min(deathAtMs, durationMs) : durationMs;
  const auras: TimelineAuraSeries[] = [];
  for (const seed of recordTimeline.auraSeeds ?? []) {
    auras.push({
      key: seed.key,
      label: seed.label,
      side: seed.side,
      windows: [{ startMs: 0, endMs: auraEndMs, ticks: [] }],
    });
  }
  if (auraBook) {
    for (const series of finalizeTimelineAuras(auraBook, durationMs)) {
      auras.push(series);
    }
  }

  const resources = [
    {
      key: "player_hp",
      label: "Hero HP",
      max: heroHpMax,
      samples: playerHpSamples,
    },
  ];
  if (mpSamples) {
    resources.push({
      key: "mp",
      label: "MP",
      max: mpMax,
      samples: mpSamples,
    });
  }
  if (goldSamples) {
    resources.push({
      key: "gold",
      label: "Gold",
      max: goldMax,
      samples: goldSamples,
    });
  }

  return {
    totalDamage,
    attackCount,
    blockedCount,
    poisonedUptimeFraction,
    abilityDamageTotal,
    timelineLog: {
      durationMs,
      casts,
      auras,
      resources,
    },
    timelineMetrics: {
      hpDamageTotal,
      hpAbsorbedTotal,
      mpSpentTotal,
      deathAtMs,
      durationMs,
    },
  };
}
