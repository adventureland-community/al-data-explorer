import type { MobbingComboState } from "./comboMobbing";
import type { ActiveBurn } from "./abilityProc";
import type { ActiveFixedDot } from "./conditionModel";
import type { GearAbilities } from "./combatTimelineHitProcs";
import type { GearAbility } from "./estimateAbilityDps";
import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { KillBuffEventState } from "./killBuffEventSim";
import type { MergedTimedSkill } from "./mergedTimedSkills";
import type { PlayerOutgoingEventSim } from "./playerOutgoingEventSim";
import type {
  CombatTimelineEvent,
  TimelineAuraBook,
  TimelineResourceSample,
} from "./combatTimelineEvents";
import type { CombatEntity } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";
import type { EscapistContext } from "./projectileAttacks";

/** Mutable per-timeline combat state shared by skill casts and auto-attacks. */
export type TimelineTickState = {
  nextAttackAt: number;
  nextSkillAt: Record<string, number>;
  autoDamage: number;
  abilityDamage: number;
  splashDamage: number;
  hits: number;
  /** Physical skill casts that passed hit gates (dreturn frequency in event sim). */
  physicalSkillHits: number;
  /** Magical skill casts that passed hit gates (reflection risk in event sim). */
  magicalSkillHits: number;
  remainingHp: number;
  rogueHitIndex: number;
  /** Server `target.s.stack.ms` expiry; stacks reset when hit lands at/after this time. */
  rogueStackUntil: number;
  rogueStackBonusDamage: number;
  sneakBonusDamage: number;
  nextSneakAt: number;
  restoreMpAutoTotal: number;
  restoreMpSkillTotal: number;
  skillKillMpTotal: number;
  sustainHp: number;
  manastealMpTotal: number;
  targetMpRemaining: number | undefined;
  /** Remaining HP for splash secondaries (complete_attack lifesteal cap). */
  splashHpRemaining: number[];
  /** Remaining MP for splash secondaries (manasteal drain). */
  splashMpRemaining: (number | undefined)[];
  goldRemaining?: number;
  goldSpentTotal: number;
  burns: ActiveBurn[];
  /** Burn DoTs on the player from monster ability hits (multi_burn, etc.). */
  playerBurns: ActiveBurn[];
  fixedDots: ActiveFixedDot[];
  sugarrushUntil: number;
  sugarrushStartedAt?: number;
  /**
   * Class self-buff frequency overlays (warcry, energize, phaseout, …).
   * Event sim applies G.conditions.frequency via apply_stats ÷100 while the aura is up.
   */
  selfBuffFreqUntil: Record<string, number>;
  selfBuffFreqAps: Record<string, number>;
  /**
   * Class self-buff output overlays (darkblessing, mfrenzy, …).
   * Event sim applies G.conditions.output via attack × (base+Σadds)/base while auras are up.
   */
  selfBuffOutputUntil: Record<string, number>;
  selfBuffOutputAdd: Record<string, number>;
  /**
   * Class self-buff mp_cost overlays (mfrenzy −20, …) → a_mp_cost while aura is up.
   */
  selfBuffMpCostUntil: Record<string, number>;
  selfBuffMpCostAdd: Record<string, number>;
  /**
   * Class self-buff courage overlays (mcourage, …) → live fear attack mult while aura is up.
   */
  selfBuffCourageUntil: Record<string, number>;
  selfBuffCourageAdd: Record<string, { courage: number; mcourage: number; pcourage: number }>;
  /**
   * Class self-buff reflection overlays (Reflective Shield) → live return / incoming magical remittigation.
   */
  selfBuffReflectionUntil: Record<string, number>;
  selfBuffReflectionAdd: Record<string, number>;
  /**
   * Class self-buff armor/resistance/evasion (hardshell, warcry, phaseout, …)
   * → remittigate Event Outgoing monster→player hits while auras are up.
   */
  selfBuffArmorUntil: Record<string, number>;
  selfBuffArmorAdd: Record<string, number>;
  selfBuffResistanceUntil: Record<string, number>;
  selfBuffResistanceAdd: Record<string, number>;
  selfBuffEvasionUntil: Record<string, number>;
  selfBuffEvasionAdd: Record<string, number>;
  abilityTotals: Record<string, number>;
  debuffProcCounts: Record<string, number>;
  /** Accumulated self-damage from dreturn (complete_attack i_attack × dreturn%). */
  dreturnSelfDamageTotal: number;
  /** Accumulated self-damage from reflection procs (complete_attack reflect rewrite). */
  reflectionSelfDamageTotal: number;
  /** warp_on_hit chase downtime added to nextAttackAt (event sim). */
  warpOnHitDowntimeMs: number;
  warpOnHitCount: number;
  /** escapist port chase downtime added to nextAttackAt (event sim). */
  escapistDowntimeMs: number;
  escapistCount: number;
  /** Projectile hits avoided after escapist port (target.m mismatch). */
  escapistAvoidCount: number;
  /** Server target.combo counter for dynamic mobbing combo in event sim. */
  mobbingCombo: MobbingComboState;
  /** Sum of combo multipliers applied on dynamic mobbing proc hits (autos + proccing skills). */
  mobbingComboMultSum: number;
  mobbingComboProcCount: number;
  /** Live woven stacks on the target (weave procs) for chase reposition. */
  targetWoven: import("./wovenStackEventSim").WovenStackState;
  /** Cast/miss markers for Results → Timeline. */
  timelineEvents: CombatTimelineEvent[];
  /** Aura apply/refresh windows for Results → Timeline. */
  timelineAuras: TimelineAuraBook;
  /** MP samples for the resource row. */
  timelineMpSamples: TimelineResourceSample[];
  timelineMpMax: number;
  /** Target HP samples (remainingHp). */
  timelineTargetHpSamples: TimelineResourceSample[];
  timelineTargetHpMax: number;
  /** Player HP pool samples (incoming autos / sustain / self-damage / potions). */
  timelinePlayerHpSamples: TimelineResourceSample[];
  timelinePlayerHpMax: number;
  /** Live player HP during the event fight (starts at max). */
  playerHpRemaining: number;
  playerHpMax: number;
  /**
   * First unrecovered lethal on the player (server rip).
   * Null while alive / after secondchance revive.
   */
  deathAtMs: number | null;
};

/** APS from active class self-buff auras (server apply_stats frequency ÷100). */
export function selfBuffFrequencyBonusAt(
  tickState: Pick<TimelineTickState, "selfBuffFreqUntil" | "selfBuffFreqAps">,
  time: number,
): number {
  let bonus = 0;
  for (const [key, until] of Object.entries(tickState.selfBuffFreqUntil)) {
    if (time < until) bonus += tickState.selfBuffFreqAps[key] ?? 0;
  }
  return bonus;
}

/**
 * Attack multiplier from active class self-buff output (server apply_stats then × output/100).
 * Adds stack; empty → 1.
 */
export function selfBuffOutputAttackMultAt(
  tickState: Pick<TimelineTickState, "selfBuffOutputUntil" | "selfBuffOutputAdd">,
  time: number,
  baseOutput: number,
): number {
  if (!(baseOutput > 0)) return 1;
  let add = 0;
  for (const [key, until] of Object.entries(tickState.selfBuffOutputUntil)) {
    if (time < until) add += tickState.selfBuffOutputAdd[key] ?? 0;
  }
  if (add === 0) return 1;
  return (baseOutput + add) / baseOutput;
}

/** a_mp_cost delta from active class self-buff auras (server apply_stats mp_cost). */
export function selfBuffMpCostDeltaAt(
  tickState: Pick<TimelineTickState, "selfBuffMpCostUntil" | "selfBuffMpCostAdd">,
  time: number,
): number {
  let delta = 0;
  for (const [key, until] of Object.entries(tickState.selfBuffMpCostUntil)) {
    if (time < until) delta += tickState.selfBuffMpCostAdd[key] ?? 0;
  }
  return delta;
}

/** Courage budget adds from active class self-buff auras (server apply_stats). */
export function selfBuffCourageBonusAt(
  tickState: Pick<TimelineTickState, "selfBuffCourageUntil" | "selfBuffCourageAdd">,
  time: number,
): { courage: number; mcourage: number; pcourage: number } {
  let courage = 0;
  let mcourage = 0;
  let pcourage = 0;
  for (const [key, until] of Object.entries(tickState.selfBuffCourageUntil)) {
    if (time >= until) continue;
    const add = tickState.selfBuffCourageAdd[key];
    if (!add) continue;
    courage += add.courage;
    mcourage += add.mcourage;
    pcourage += add.pcourage;
  }
  return { courage, mcourage, pcourage };
}

/** Flat reflection add from active Reflective Shield (and similar) auras. */
export function selfBuffReflectionAddAt(
  tickState: Pick<TimelineTickState, "selfBuffReflectionUntil" | "selfBuffReflectionAdd">,
  time: number,
): number {
  let add = 0;
  for (const [key, until] of Object.entries(tickState.selfBuffReflectionUntil)) {
    if (time < until) add += tickState.selfBuffReflectionAdd[key] ?? 0;
  }
  return add;
}

function sumSelfBuffAddAt(
  untilMap: Record<string, number>,
  addMap: Record<string, number>,
  time: number,
): number {
  let add = 0;
  for (const [key, until] of Object.entries(untilMap)) {
    if (time < until) add += addMap[key] ?? 0;
  }
  return add;
}

/** Armor flat from active class self-buff auras (server apply_stats). */
export function selfBuffArmorAddAt(
  tickState: Pick<TimelineTickState, "selfBuffArmorUntil" | "selfBuffArmorAdd">,
  time: number,
): number {
  return sumSelfBuffAddAt(tickState.selfBuffArmorUntil, tickState.selfBuffArmorAdd, time);
}

/** Resistance flat from active class self-buff auras. */
export function selfBuffResistanceAddAt(
  tickState: Pick<TimelineTickState, "selfBuffResistanceUntil" | "selfBuffResistanceAdd">,
  time: number,
): number {
  return sumSelfBuffAddAt(tickState.selfBuffResistanceUntil, tickState.selfBuffResistanceAdd, time);
}

/** Evasion flat from active class self-buff auras. */
export function selfBuffEvasionAddAt(
  tickState: Pick<TimelineTickState, "selfBuffEvasionUntil" | "selfBuffEvasionAdd">,
  time: number,
): number {
  return sumSelfBuffAddAt(tickState.selfBuffEvasionUntil, tickState.selfBuffEvasionAdd, time);
}

/** Read-only timeline context built once before the main loop. */
export type TimelineTickContext = {
  G: CustomGData;
  source: CombatEntity;
  skillSource: CombatEntity;
  target: HitDamageTarget;
  options?: TotalDpsOptions;
  abilities: GearAbilities;
  rng: () => number;
  timedSkills: MergedTimedSkill[];
  mpState?: { current: number; max: number };
  oneHp: boolean;
  hitMult: number;
  /** Precomputed swap profile active while a player condition is up (when configured). */
  sugarrushSwap?: {
    condition: string;
    source: CombatEntity;
    attackBeforeMitigationBase: number;
    mitigationMult: number;
    abilities: GearAbilities;
    attackFreq: number;
    label: string;
    swapDelayMs: number;
  };
  /** Precomputed in-flight projectile impact swap (complete_attack pierce + sugarrush). */
  impactSwap?: {
    scope: "all" | "skills" | string;
    source: CombatEntity;
    abilities: GearAbilities;
    label: string;
  };
  /** Precomputed pre-cast gear swaps keyed by G.skills key (e.g. "cleave", "stomp"). */
  skillCastSwaps?: Record<
    string,
    {
      source: CombatEntity;
      abilities: GearAbilities;
      label: string;
    }
  >;
  /** Armor/resistance multiplier only (complete_attack mitigation step). */
  mitigationMult: number;
  /** Player vs target FOR multiplier (complete_attack dmg_mult). */
  forMult: number;
  /** Konami target-lock mismatch zeros dealt damage (complete_attack). */
  konamiLocked: boolean;
  comboMult: number;
  /** Auto hit at comboMult=1 (dynamic mobbing applies combo per hit in event sim). */
  baseAutoHit: number;
  dynamicMobbingCombo: boolean;
  scaledBaseHit: number;
  /** Pre-mitigation auto i_attack without combo (combo applied per hit when dynamic). */
  attackBeforeMitigationBase: number;
  attackBeforeMitigation: number;
  evasionChance: number;
  reflectionChance: number;
  missChance: number;
  avoidChance: number;
  /** Player/monster pierce+resistance for reflected self-damage second complete_attack. */
  reflectionSelf?: {
    player: import("./reflectionSelfDamage").ReflectionSelfDamagePlayer;
    monster: import("./reflectionSelfDamage").ReflectionSelfDamageMonster;
  };
  merchantPreCapAttack: number | null;
  sneakCooldownMs: number;
  splashTargetCount: number;
  splashFactorPerPrimaryHit: number;
  splashFactorsPerTarget: number[];
  splashAvoidChancesPerTarget: number[];
  /** Per-secondary 1hp flags (same length as splashFactorsPerTarget). */
  splashOneHpPerTarget: boolean[];
  burnAbility: GearAbility | undefined;
  restoreMpAttr0: number;
  /** Attack-share skill replacing autos (3shot, piercingshot, …) for consume_mp. */
  attackShareSkillKey?: string;
  /** commence_attack count per attack swing (3shot multi-target). */
  attackShareHitsPerSwing?: number;
  /** G.skills[attackShare].procs — false skips lifesteal/burn/splash on the swing. */
  attackShareProcs?: boolean;
  /** Target is G.monsters.*.humanoid — skill consume_mp ×5 for restore_mp. */
  humanoidSkillTarget?: boolean;
  attackMpCostAt: (time: number) => number;
  currentFreq: (time: number) => number;
  /** Live class self-buff output → attack mult (darkblessing, mfrenzy, …). */
  selfBuffOutputMultAt: (time: number) => number;
  /**
   * Live courage → fear attack scale vs setup fearMult (event mode).
   * Formulation bakes fear into base hits → always 1.
   */
  selfBuffFearScaleAt: (time: number) => number;
  killBuffEvent: KillBuffEventState;
  playerOutgoingMultAt: (time: number) => {
    frequencyMultiplier: number;
    attackMultiplier: number;
    skillBlockMultiplier: number;
  };
  targetAmpMultAt: (time: number) => number;
  playerOutgoingEvent?: PlayerOutgoingEventSim;
  /** Updated each tick before skill/auto processing. */
  forcePoison: boolean;
  sugarrushDuration: number;
  onTargetCondition: (key: string, durationMs?: number) => void;
  /**
   * Event purify: strip tracked target conditions (incdmgamp / disable / incoming).
   * Parallel burn/woven/stack/fixed-dot state is cleared in applyLivePurifyStrip.
   */
  purifyStripTrackedAt?: (time: number) => { keys: string[]; count: number };
  monsterDisabledAt?: (time: number) => boolean;
  /** G.monsters.*.abilities.warp_on_hit.attr0 — surviving-hit warp chance. */
  warpOnHitChance?: number;
  /** Warp/escapist re-engage ms (formulation average; event sim prefers live woven/tangled). */
  warpRepositionMs?: number;
  /** G.monsters.*.escapist — port on projectile commence unless dampened. */
  escapistActive?: boolean;
  escapistContext?: EscapistContext;
};
