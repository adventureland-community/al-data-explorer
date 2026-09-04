import type { DamageType } from "./types";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";

/** Subset of G.skills fields for abilities omitted from public/data.json. */
export type ServerSkillDef = {
  name?: string;
  damage?: number;
  damage_type?: DamageType;
  explanation?: string;
};

/** Subset of G.conditions for dungeon/event content omitted from public/data.json. */
export type ServerConditionDef = {
  name?: string;
  explanation?: string;
  debuff?: boolean;
  buff?: boolean;
};

/**
 * Server skill defs when G export omits dungeon / event skills.
 * Source: adventureland_mongodb/design/skills.js
 */
export const SERVER_SKILL_DEFS: Record<string, ServerSkillDef> = {};

/** Server-only G.conditions entries when public export omits them (main branch only). */
export const SERVER_CONDITION_DEFS: Record<string, ServerConditionDef> = {
  /**
   * complete_attack heal path: first player heal vs monster type ghost
   * sets target.s.healed and drops essenceoflife. Public G.conditions has no `healed`.
   */
  healed: {
    name: "Healed",
    buff: true,
    explanation: "First heal on a ghost drops essenceoflife (complete_attack).",
  },
};

/** Monster ability overrides when G export omits live-server abilities (main branch only). */
export const SERVER_MONSTER_ABILITIES: Record<
  string,
  Record<
    string,
    MonsterAbilityDef & { assign_conditions?: string[]; curse?: boolean; poison?: boolean }
  >
> = {
  /** design/monsters.js comments putrid; live server still applies on proc hits. */
  gpurplepro: { putrid: { curse: true, poison: true } },
};

export function serverSkillDef(skillKey: string): ServerSkillDef | undefined {
  return SERVER_SKILL_DEFS[skillKey];
}

export function serverConditionDef(conditionKey: string): ServerConditionDef | undefined {
  return SERVER_CONDITION_DEFS[conditionKey];
}

/** Merge G monster abilities with server-only overrides from main branch. */
export function mergeMonsterAbilities(
  monsterKey: string | undefined,
  abilities: Record<string, MonsterAbilityDef> | undefined,
): Record<string, MonsterAbilityDef> | undefined {
  if (!monsterKey) return abilities;
  const override = SERVER_MONSTER_ABILITIES[monsterKey];
  if (!override) return abilities;
  return { ...(abilities ?? {}), ...override };
}

/**
 * Server conditions loop hardcodes `monster.hp -= 60` for degen,
 * ignoring G.abilities.degen.amount (zapper0 lists 20).
 */
export const SERVER_DEGEN_DAMAGE = 60;

/**
 * Server B.heal_multiplier for heal / cupid attacks (complete_attack heal path).
 * G has no heal_multiplier field; cupid is also hardcoded by item name on the server.
 */
export const SERVER_HEAL_MULTIPLIER = 0.6;

/**
 * Server calculate_player_stats reflection cap when Reflective Shield is not active:
 * `min(30, player.reflection)`. With `player.s.reflection`, cap is
 * G.conditions.reflection.cap_reflection (50).
 */
export const SERVER_REFLECTION_CAP_DEFAULT = 30;

/** Server calculate_player_stats: `player.evasion = min(50, player.evasion)`. */
export const SERVER_EVASION_CAP = 50;

/**
 * Server calculate_player_stats while `player.s.invincible`:
 * `player.attack = round(player.attack * 0.45)`.
 * G.conditions.invincible has no attack field — hardcoded on the server.
 */
export const SERVER_INVINCIBLE_ATTACK_MULT = 0.45;

/**
 * Server spawn: `monster.mp = ceil((monster.hp * 2) / 100)`.
 * No MP regen in the conditions loop — manasteal drains a finite pool.
 */
export const SERVER_MONSTER_MP_HP_RATIO = 2 / 100;

/**
 * Server fieldgen0 within 300: hardcodes `dampened` ms to 2000 on escapist/warpstomp checks.
 * G.conditions.dampened.duration is 300 (used by dampening_aura on players).
 * @see adventureland_mongodb node/server.js commence_attack escapist + warpstomp loops
 */
export const SERVER_FIELDGEN_DAMPENED_MS = 2000;

/**
 * Server complete_attack rogue stack: `target.s.stack = { ms: 10000, s: … }`.
 * G.conditions.stack has no duration — stacks expire if no hit lands within 10s.
 * @see adventureland_mongodb node/server.js complete_attack rogue branch
 */
export const SERVER_ROGUE_STACK_MS = 10000;

/**
 * Server calculate_player_stats: `if (player.map == "winterland") player.speed *= 0.95`.
 * Not present on G.maps.winterland.
 * @see adventureland_mongodb node/server.js calculate_player_stats
 */
export const SERVER_WINTERLAND_SPEED_MULT = 0.95;

/**
 * Server calculate_player_stats end: `player.speed = round(max(5, player.speed))`.
 * @see adventureland_mongodb node/server.js calculate_player_stats
 */
export const SERVER_PLAYER_SPEED_FLOOR = 5;

/** Finalize player speed like calculate_player_stats (after winterland / fear / stand). */
export function finalizeServerPlayerSpeed(speed: number): number {
  return Math.round(Math.max(SERVER_PLAYER_SPEED_FLOOR, speed));
}

/**
 * Server calculate_player_stats: `player.speed = min(player.speed, player.cruise || 200000)`.
 * Not in G — player sets cruise via socket `cruise` (runner `cruise(speed)`).
 * Applied after stand/hardshell absolute set, before the floor/round.
 * @see adventureland_mongodb node/server.js calculate_player_stats
 */
export const SERVER_CRUISE_DEFAULT = 200000;

/** Cap speed at cruise (server `cruise || 200000`; falsy cruise → default). */
export function applyServerCruiseSpeedCap(speed: number, cruise?: number): number {
  const cap = cruise && cruise > 0 ? cruise : SERVER_CRUISE_DEFAULT;
  return Math.min(speed, cap);
}

/**
 * Server calculate_player_stats: `if (player.p.stand || player.s.hardshell) player.speed = 10`.
 * G.conditions.hardshell.set_speed is 10; stand has no G condition — same literal 10.
 * Prefer G hardshell.set_speed when present (shared absolute clamp).
 * @see adventureland_mongodb node/server.js calculate_player_stats
 */
export const SERVER_HARDSHELL_SPEED_FALLBACK = 10;

/** Absolute speed while Hard Shell or merchant stand is active (server clamp). */
export function serverHardshellSetSpeed(G: {
  conditions?: Record<string, { set_speed?: number } | undefined>;
}): number {
  const setSpeed = G.conditions?.hardshell?.set_speed;
  return typeof setSpeed === "number" ? setSpeed : SERVER_HARDSHELL_SPEED_FALLBACK;
}

/** Same absolute speed as hardshell — server hardcodes `10` for `player.p.stand`. */
export function serverMerchantStandSpeed(G: {
  conditions?: Record<string, { set_speed?: number } | undefined>;
}): number {
  return serverHardshellSetSpeed(G);
}

/**
 * Server calculate_player_stats while s.invis (not on G.conditions.invis):
 * `player.speed = max(player.speed * 0.6, player.speed - 25)`.
 * Attack ×1.25 while invisible is modeled as sneak on reveal (INVIS_SNEAK_MULTIPLIER).
 * @see adventureland_mongodb node/server.js calculate_player_stats
 */
export const SERVER_INVIS_SPEED_MULT = 0.6;
export const SERVER_INVIS_SPEED_FLAT = 25;

/** Stealth speed: max(speed × 0.6, speed − 25). */
export function applyServerInvisSpeed(speed: number): number {
  return Math.max(speed * SERVER_INVIS_SPEED_MULT, speed - SERVER_INVIS_SPEED_FLAT);
}

/**
 * Server calculate_player_stats: `if (player.s.dash) player.speed = 500`.
 * Prefer G.conditions.dash.set_speed / G.skills.dash.set_speed when present.
 */
export const SERVER_DASH_SPEED_FALLBACK = 500;

export function serverDashSetSpeed(G: {
  conditions?: Record<string, { set_speed?: number } | undefined>;
  skills?: Record<string, { set_speed?: number } | undefined>;
}): number {
  const fromCond = G.conditions?.dash?.set_speed;
  if (typeof fromCond === "number") return fromCond;
  const fromSkill = G.skills?.dash?.set_speed;
  if (typeof fromSkill === "number") return fromSkill;
  return SERVER_DASH_SPEED_FALLBACK;
}

/**
 * Server calculate_player_stats fear speed table (not in G):
 * `sredux = [0, 20, 40, 70, 80, 90, 100]; player.speed -= sredux[min(len-1, fear)]`.
 * Applied before winterland ×0.95 and the speed floor/round.
 */
export const SERVER_FEAR_SPEED_REDUX = [0, 20, 40, 70, 80, 90, 100] as const;

/** Flat speed subtracted for a fear stack count (server sredux). */
export function fearSpeedFlatReduction(fear: number): number {
  if (!(fear > 0)) return 0;
  const idx = Math.min(SERVER_FEAR_SPEED_REDUX.length - 1, Math.floor(fear));
  return SERVER_FEAR_SPEED_REDUX[idx] ?? 0;
}

/** Apply fear speed penalty then server floor/round. */
export function applyFearSpeedPenalty(speed: number, fear: number): number {
  return finalizeServerPlayerSpeed(speed - fearSpeedFlatReduction(fear));
}

/**
 * Server `process_game_data`: fill `G.monsters.*.charge` from speed when omitted.
 * Public data.json leaves charge unset on many monsters (e.g. tinyp escapist).
 * @see adventureland_mongodb js/old_common_functions.js process_game_data
 */
export function deriveMonsterChargeFromSpeed(speed: number): number {
  if (!(speed > 0)) return 0;
  if (speed >= 60) return Math.round(speed * 1.2);
  if (speed >= 50) return Math.round(speed * 1.3);
  if (speed >= 32) return Math.round(speed * 1.4);
  if (speed >= 20) return Math.round(speed * 1.6);
  if (speed >= 10) return Math.round(speed * 1.7);
  return Math.round(speed * 2);
}

/** Prefer explicit G.charge; otherwise derive like process_game_data. */
export function serverMonsterChargeSpeed(
  def:
    | {
        speed?: number;
        charge?: number;
      }
    | null
    | undefined,
): number {
  if (!def) return 0;
  if (typeof def.charge === "number" && def.charge > 0) return def.charge;
  return deriveMonsterChargeFromSpeed(def.speed ?? 0);
}

/** Monster spawn MP from HP (server create_monster). */
export function serverMonsterMpFromHp(hp: number | undefined): number {
  if (hp == null || hp <= 0) return 0;
  return Math.ceil(hp * SERVER_MONSTER_MP_HP_RATIO);
}

/**
 * Server calculate_monster_stats level scaling (capped at 12).
 * Grow maps use softer multipliers (monster.map_def.grow / G.maps.*.grow).
 */
export const SERVER_MONSTER_LEVEL_SCALE = {
  levelCap: 12,
  default: { attack: 0.125, frequency: 0.034, speed: 0.24 },
  grow: { attack: 0.05, frequency: 0.008, speed: 0.16 },
} as const;

/** Apply server level multipliers to base G monster attack/frequency. */
export function scaleMonsterStatsByLevel(
  base: { attack: number; frequency: number },
  level: number,
  options?: { grow?: boolean },
): { attack: number; frequency: number } {
  if (!(level > 1)) {
    return { attack: base.attack, frequency: base.frequency };
  }
  const mlevel = Math.min(level, SERVER_MONSTER_LEVEL_SCALE.levelCap);
  const mults = options?.grow
    ? SERVER_MONSTER_LEVEL_SCALE.grow
    : SERVER_MONSTER_LEVEL_SCALE.default;
  return {
    attack: Math.trunc(base.attack * (1 + mlevel * mults.attack)),
    frequency: base.frequency + mlevel * mults.frequency,
  };
}

/**
 * Server calculate_monster_stats: `monster.speed += mlevel * speed_mult` (after charge swap).
 * Additive — not a multiplier on attack/frequency.
 */
export function scaleMonsterSpeedByLevel(
  speed: number,
  level: number,
  options?: { grow?: boolean },
): number {
  if (!(level > 1)) return speed;
  const mlevel = Math.min(level, SERVER_MONSTER_LEVEL_SCALE.levelCap);
  const mults = options?.grow
    ? SERVER_MONSTER_LEVEL_SCALE.grow
    : SERVER_MONSTER_LEVEL_SCALE.default;
  return speed + mlevel * mults.speed;
}

/**
 * Server calculate_monster_stats: `if (E.schedule.night) monster.speed = ceil(speed * 0.7)`.
 * Not in G — schedule flag on the live server.
 * @see adventureland_mongodb node/server.js calculate_monster_stats
 */
export const SERVER_NIGHT_MONSTER_SPEED_MULT = 0.7;

/** Apply night schedule speed multiplier (ceil like the server). */
export function applyServerNightMonsterSpeed(speed: number): number {
  if (!(speed > 0)) return speed;
  return Math.ceil(speed * SERVER_NIGHT_MONSTER_SPEED_MULT);
}
