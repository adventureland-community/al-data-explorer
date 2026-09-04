import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { ResolvedAutoSwing } from "./attackShareDps";
import type { ChargeBuffEventSim } from "./chargeBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "./combatTimelineTickState";
import type { collectGearAbilities, collectSplashIntensities } from "./estimateAbilityDps";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { KillBuffEventState } from "./killBuffEventSim";
import type { PlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import type { PotionDef, PotionSimConfig } from "./potionsAndElixirs";
import type { TargetIncDmgAmpEventSim } from "./targetIncDmgAmpEventSim";
import type { MonsterChaseUptimeResult } from "./monsterCombatUptime";
import type { CombatEntity, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";
import type {
  TimelineIncomingReturnKey,
  TimelineIncomingAutoSwing,
} from "./combatTimelineIncomingAutos";
import type { MonsterIncomingDebuffMultipliers } from "./monsterIncomingDebuffEventSim";
import type {
  TimelineMonsterHealSchedule,
  TimelineMonsterDegenSchedule,
} from "./combatTimelineMonsterHeal";
import type { TimelineMonsterAbilityHitSchedule } from "./combatTimelineMonsterAbilityHits";

/** Scalar combat values derived once before the event loop. */
export type CombatTimelineSimScalars = {
  durationMs: number;
  baseFreq: number;
  attackFreq: number;
  scaledBaseHit: number;
  mitigationMult: number;
  comboMult: number;
  attackMultiplier: number;
  fearMult: number;
  baseHit: number;
  splashIntensities: ReturnType<typeof collectSplashIntensities>;
  splashTargetCount: number;
  splashFactorPerPrimaryHit: number;
  restoreMpAttr0: number;
  autoSwing?: ResolvedAutoSwing;
  fearInfo: { targetCount: number; courageBudget: number; fear: number };
  classBaseOutput: number;
  sneakMult: number;
  /** Pre-mitigation hit for reflection risk (combo/fear/attack-share; not class attack buff). */
  reflectionRiskHit: number;
  /** Pre-mitigation attack for dreturn risk (combo × class attack buff × fear). */
  attackBeforeMitigation: number;
  /** Formulation physical melee hit rate for dreturn (autos + physical skills). */
  dreturnHitFrequency: number;
  /** Formulation magical hit rate for reflection (autos + magical skills). */
  reflectionHitFrequency: number;
  /** Rotation skill lines for per-skill risk (dreturn i_attack). */
  riskSkillLines?: { key: string; dps: number }[];
};

/** Totals accumulated during the event loop for breakdown assembly. */
export type CombatTimelineSimTotals = {
  potionHpTotal: number;
  monsterHealTotal: number;
  monsterDegenTotal: number;
  goldStolenTotal: number;
  chargeBuffFreqIntegral: number;
};

/** Mutable loop scheduling state (time, potions, goldsteal, poisonous buff). */
export type CombatTimelineLoopSched = {
  t: number;
  rng: () => number;
  sugarrushDuration: number;
  poisonousSchedule: { durationMs: number; cooldownMs: number } | null;
  poisonousUntil: number;
  nextPcoatAt: number;
  mpPotionDef: PotionDef | null;
  hpPotionDef: PotionDef | null;
  nextPotionAt: number;
  nextHpPotionAt: number;
  mpState?: { current: number; max: number };
  monsterGoldsteal: boolean;
  effectiveMonsterGoldstealFreq: number;
  nextMonsterGoldstealAt: number;
  /** Monster auto-attack rate for Replay/Timeline player HP drains. */
  monsterAutoFreq: number;
  /** Expected damage per monster auto (mitigation + land factors). */
  monsterAutoHitDamage: number;
  /** Expected reflection return to the monster per auto (0 if physical / no reflect). */
  monsterAutoReturnDamage: number;
  monsterAutoReturnKey?: TimelineIncomingReturnKey;
  monsterAutoReturnLabel?: string;
  /** Monster lifesteal % applied on each auto that hits the player. */
  monsterLifesteal?: number;
  nextMonsterAutoAt: number;
  /**
   * Event mode: remittigate player hit + reflection return from live Reflective Shield.
   * When set, overrides baked monsterAutoHitDamage / monsterAutoReturnDamage per swing.
   */
  liveIncomingSwingAt?: (tMs: number) => TimelineIncomingAutoSwing;
  /**
   * Event mode: live player defenses for remittigating monster ability hits.
   */
  liveIncomingPlayerAt?: (tMs: number) => HitDamageTarget;
  /**
   * Event Outgoing: cursed/frozen/stunned multipliers on monster→player autos + abilities.
   */
  monsterAttackMultAt?: (tMs: number) => MonsterIncomingDebuffMultipliers;
  /** Monster self_healing / heal / healing cooldown schedules. */
  monsterHealSchedules: TimelineMonsterHealSchedule[];
  /** Monster degen self-damage cooldown schedules. */
  monsterDegenSchedules: TimelineMonsterDegenSchedule[];
  /** Monster ability hits (zap, multi_burn, …) draining player HP. */
  monsterAbilityHitSchedules: TimelineMonsterAbilityHitSchedule[];
};

/** Full event timeline run: setup → loop → breakdown. */
export type CombatTimelineSimResult = {
  G: CustomGData;
  source: CombatEntity;
  target: HitDamageTarget;
  combatTarget: CombatEntity;
  gear: { [slot in SlotType]?: ItemInfo };
  options?: TotalDpsOptions;
  abilities: ReturnType<typeof collectGearAbilities>;
  scalars: CombatTimelineSimScalars;
  totals: CombatTimelineSimTotals;
  tickState: TimelineTickState;
  tickCtx: TimelineTickContext;
  loop: CombatTimelineLoopSched;
  potionConfig: PotionSimConfig;
  playerOutgoingEvent: PlayerOutgoingEventSim | null;
  targetIncDmgAmp: TargetIncDmgAmpEventSim;
  chargeBuffEvent: ChargeBuffEventSim | null;
  killBuffEvent: KillBuffEventState;
  chaseUptime: MonsterChaseUptimeResult;
};

export type CombatTimelineRun = {
  earlyBreakdown: DpsBreakdown | null;
  sim: CombatTimelineSimResult | null;
};
