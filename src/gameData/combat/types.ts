import type { MonsterKey } from "typed-adventureland";
import type { CombatTimelineEvent, CombatTimelineLog } from "./combatTimelineEvents";

export type DamageType = "physical" | "magical" | "pure";

/** Minimal entity shape for hit / DPS math (player or monster). */
export type CombatEntity = {
  attack: number;
  frequency: number;
  damage_type: DamageType;
  armor?: number;
  resistance?: number;
  apiercing?: number;
  rpiercing?: number;
  crit?: number;
  critdamage?: number;
  hp?: number;
  evasion?: number;
  for?: number;
  firesistance?: number;
  pnresistance?: number;
  fzresistance?: number;
  phresistance?: number;
  stresistance?: number;
  lifesteal?: number;
  manasteal?: number;
  stun?: number;
  reflection?: number;
  miss?: number;
  avoidance?: number;
  incdmgamp?: number;
  /** Player attack range (dreturn applies when < 75). */
  range?: number;
  /** Damage return % on physical melee hits taken by target. */
  dreturn?: number;
  courage?: number;
  mcourage?: number;
  pcourage?: number;
  /** G.monsters.*.immune — blocks hostile skills (not autos) unless pierces_immunity. */
  immune?: boolean;
  /** G.conditions.invincible / target.s.invincible — all damage to target is 0. */
  invincible?: boolean;
  /** G.monsters.*.humanoid — restore_mp skill consume uses ×5 proc rate. */
  humanoid?: boolean;
  /** Monster spawn MP (server ceil(hp×2/100)); finite pool for manasteal. */
  mp?: number;
};

export type SplashSecondaryTarget = Pick<
  CombatEntity,
  "armor" | "resistance" | "avoidance" | "hp" | "mp"
> & {
  "1hp"?: boolean;
};

export type DpsBreakdown = {
  /** Expected damage per auto-attack before frequency. */
  hitDamage: number;
  /** Mitigation multiplier applied to hit damage (0–1.32). */
  mitigationMult: number;
  /** Auto-attack DPS (hit × frequency). */
  autoAttackDps: number;
  /** Ability / DoT contribution (phase 2+). */
  abilityDps: number;
  /** AoE splash to nearby targets per hit × nearby count. */
  splashDps?: number;
  splashLines?: { key: string; label: string; dps: number; detail?: string }[];
  /** Per-ability lines for UI tooltips. */
  abilityLines?: { key: string; label: string; dps: number; detail?: string }[];
  /** Effects present on gear but not counted in single-target DPS. */
  unsimulatedEffects?: { key: string; label: string; reason: string }[];
  /** On-hit debuffs (poison, freeze) — utility, not DPS. */
  debuffLines?: { key: string; label: string; detail: string }[];
  /** Sustain from lifesteal / manasteal (not counted in DPS). */
  sustainLines?: { key: string; label: string; perSecond: number; detail: string }[];
  /** Self-damage risk (reflection, etc.) — not counted in DPS. */
  riskLines?: { key: string; label: string; perSecond: number; detail: string }[];
  totalDps: number;
  hitsToKill: number | null;
  /**
   * Time to kill after monster self-heal HPS (null if heal ≥ DPS or no HP).
   * Hits-to-kill ignores regen; prefer this when self_healing is present.
   */
  secondsToKill?: number | null;
  /**
   * Event Outgoing: measured time until unrecovered player lethal (null if survived the window).
   * Mirrors Incoming secondsToDeath.
   */
  secondsToDeath?: number | null;
  /** Monster self_healing HPS opposing outgoing DPS (for UI). */
  monsterHealPerSecond?: number;
  /** Set when breakdown comes from event simulation. */
  simDurationMs?: number;
  simIterations?: number;
  /**
   * Event-sim Timeline log (casts, aura windows, resources) for one iteration.
   * Absent on formulation breakdowns.
   */
  timelineLog?: CombatTimelineLog;
  /**
   * @deprecated Prefer timelineLog.casts — kept for older callers.
   */
  timelineEvents?: CombatTimelineEvent[];
};

export type CombatSimOptions = {
  /** Include expected crit uplift in hit damage (default true). */
  expectedCrit?: boolean;
  /** Simulation duration for event sim (ms). Phase 3. */
  durationMs?: number;
  /** Extra nearby targets hit by explosion/blast splash (0 = primary only). */
  splashTargetCount?: number;
  /** Per-nearby-target armor/resistance/avoidance when mobs differ (defaults to primary target). */
  splashSecondaryTargets?: SplashSecondaryTarget[];
  /** Include expected evasion (default true). Event sim sets false to roll per hit. */
  expectedEvasion?: boolean;
  /** Model power/xpower glove buff as always active (charge ability). */
  assumeChargeBuffs?: boolean;
  /** Include class skill rotation DPS (quickstab, supershot, etc.). */
  useSkillRotation?: boolean;
  /** Assume hunter's mark on target (+10% damage taken). */
  assumeMarked?: boolean;
  /** Assume fieldgen0 within 300 range — suppresses escapist port and warpstomp stomp. */
  assumeFieldgenDampening?: boolean;
  /** Server E.schedule.night — monster speed ×0.7 (longer warp/escapist chase). */
  assumeNightSchedule?: boolean;
  /** Monster instance level for charge speed += mlevel * speed_mult. */
  monsterLevel?: number;
  /** Soft grow-pack level speed_mult (server map_def.grow). */
  monsterGrow?: boolean;
  /** Mobbing combo stack (2+ applies server combo_m to attack damage). */
  comboStacks?: number;
  /** Total targets in pack for mobbing combo (defaults to splashTargetCount + 1). */
  mobPackSize?: number;
  /** Player MP pool for burst / MP-gated skills. */
  playerMp?: number;
  /** Player attack MP cost (for cleave etc.). */
  playerAttackMpCost?: number;
  /** MP reduction % for skill cast costs. */
  mpReduction?: number;
  /** Player level for skill unlock checks. */
  playerLevel?: number;
  /** Mainhand weapon type for skill wtype gating. */
  mainhandWtype?: string;
  /** RNG for event sim (testing). */
  rng?: () => number;
  /** Assume consumable items (shadowstone, poison) are available for skills. */
  assumeConsumables?: boolean;
  /** Inventory item names for consume-gated skills when assumeConsumables is false. */
  inventory?: string[];
  /** Merchant throw: item name to throw (must have attack or armor). */
  throwItem?: string;
  /** Purify: extra buffs/debuffs stripped beyond modeled target debuffs (+400 pure each). */
  targetStripConditionCount?: number;
  /** Merchant gold pool for dartgun / attack gold cap (omit = unlimited). */
  playerGold?: number;
  /** Assume MP potions (+100 every 4s) for burst/channel sustain. @deprecated use potionSim */
  assumeMpPotions?: boolean;
  /** HP/MP potion chucking during combat. */
  potionSim?: import("./potionsAndElixirs").PotionSimConfig;
  /** Model elixir withdrawal debuff on player stats (post-elixir crash). */
  assumeWithdrawal?: boolean;
  /**
   * Mana shield toggle (paladin mshield). When omitted, event Timeline enables it for
   * paladin + skill rotation (same default as Incoming).
   */
  assumeMshield?: boolean;
  /**
   * Model player.s.invincible: attack ×0.45 (server calculate_player_stats) and
   * incoming hits deal 0. Default off — spawn window / skills clear the condition.
   */
  assumePlayerInvincible?: boolean;
  /** Konami tskin: only plain auto-attacks; damage only vs target lock monster type. */
  konamiSkin?: boolean;
  /** G.monsters key for konami target_lock (defaults to current target in UI). */
  konamiTargetLock?: MonsterKey;
  /** G.maps key for freeze/poison/burn proc multipliers (winterland, desertland). */
  mapKey?: string;
  /** G.monsters key for spawn conditions and monster-specific overrides. */
  targetMonsterKey?: MonsterKey;
};
