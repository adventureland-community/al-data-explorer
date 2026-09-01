import type { CombatSimOptions, DpsBreakdown } from "./types";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import type { PlayerAuraResolveContext } from "./incomingPlayerModifiers";

export type TotalDpsMode = "formulation" | "event";

export type TotalDpsOptions = CombatSimOptions & {
  mode?: TotalDpsMode;
  /** Event sim applies monster cooldown debuffs dynamically — skip static uptime bake. */
  skipMonsterAbilityDebuffs?: boolean;
  /** Event sim applies poisonous monster attacks dynamically — skip static uptime bake. */
  skipPoisonousAttackDebuffs?: boolean;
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

/** Player combat stats passed as the outgoing attack source (includes MP fields). */
export type OutgoingCombatSource = {
  mp_cost?: number;
  mp_reduction?: number;
};
