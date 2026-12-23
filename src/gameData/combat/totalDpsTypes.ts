import type { ItemInfo, MonsterKey, SlotType } from "typed-adventureland";

import type { CombatEntity, CombatSimOptions, DpsBreakdown } from "./types";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import type { PlayerAuraResolveContext } from "./incomingPlayerModifiers";

export type TotalDpsMode = "formulation" | "event";

export type SugarrushWeaponSwapConfig = {
  /** Pre-resolved combat stats when swapped to the DPS weapon set. */
  source: CombatEntity;
  /** Swapped gear (for collecting swap weapon abilities like burn/blast/explosion). */
  gear: { [slot in SlotType]?: ItemInfo };
  /** Label for timeline aura/events (e.g. "Fireblade +7"). */
  label?: string;
  /** Optional swap reaction/ping delay in ms (default 0). */
  swapDelayMs?: number;
};

export type TotalDpsOptions = CombatSimOptions & {
  mode?: TotalDpsMode;
  /** Conditional weapon swap while Sugar Rush is active (event sim). */
  sugarrushWeaponSwap?: SugarrushWeaponSwapConfig;
  /** Event sim applies monster cooldown debuffs dynamically — skip static uptime bake. */
  skipMonsterAbilityDebuffs?: boolean;
  classKey?: string;
  /** Monster abilities that apply aura debuffs on the player (curse_aura, weakness_aura). */
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  /** Monster type key for server overrides (putrid on gpurplepro, etc.). */
  targetMonsterKey?: MonsterKey;
  /** Monster auto-attack frequency — poisonous attack → player poisoned uptime. */
  monsterAttackFrequency?: number;
  /** Precomputed aura debuff lines (event sim — attack already adjusted). */
  playerAuraDebuffLines?: DpsBreakdown["debuffLines"];
  /** Loadout context for G-driven aura stat debuffs (weakness str/dex, cursed output). */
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
