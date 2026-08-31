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
  interval?: number;
  heal?: number;
  heal_type?: string;
  range?: number;
  duration?: number;
};

/**
 * Server skill defs when G export omits dungeon / event skills.
 * Source: adventureland_mongodb/design/skills.js
 */
export const SERVER_SKILL_DEFS: Record<string, ServerSkillDef> = {
  bee_sting: {
    name: "Bee Sting",
    damage: 150,
    damage_type: "physical",
    explanation:
      "Honey bees sting when the hive is threatened. Applies Poison (server add_condition poisoned).",
  },
  bee_pheromones_queen_signal: {
    name: "Queen Signal",
    explanation:
      "The queen produces pheromones that help maintain colony cohesion and regulate the behavior of other bees.",
  },
};

/** Server-only G.conditions entries (bee hive, etc.). Source: design/conditions.js */
export const SERVER_CONDITION_DEFS: Record<string, ServerConditionDef> = {
  bee_pheromones_attack: {
    name: "Pheromone: Attack",
    buff: true,
    interval: 5000,
    range: 100,
    duration: 10000,
    explanation: "A spawned minion without a target will aggro you if you get too close",
  },
  bee_pheromones_heal: {
    name: "Pheromone: Heal",
    buff: true,
    interval: 3000,
    heal: 350,
    heal_type: "bee_queen",
    range: 100,
    duration: 10000,
    explanation: "Will aid & tend to the queen, healing the queen",
  },
};

/**
 * Steady-state heal-role minions near bee_queen (spawn rates × ~50% assign × role duration).
 * workers ~1.5/8.5s · drones ~1/20s · roles last 10s → ≈1.1 healers; round up for mid-fight pack.
 */
export const BEE_QUEEN_EXPECTED_HEALER_MINIONS = 2;

/** Monster ability overrides when G export omits dungeon abilities. */
export const SERVER_MONSTER_ABILITIES: Record<
  string,
  Record<string, MonsterAbilityDef & { assign_conditions?: string[] }>
> = {
  bee_queen: {
    bee_pheromones_queen_signal: {
      cooldown: 5000,
      range: 40,
      assign_conditions: ["bee_pheromones_attack", "bee_pheromones_heal"],
    },
  },
};

export function serverSkillDef(skillKey: string): ServerSkillDef | undefined {
  return SERVER_SKILL_DEFS[skillKey];
}

export function serverConditionDef(conditionKey: string): ServerConditionDef | undefined {
  return SERVER_CONDITION_DEFS[conditionKey];
}

/** Merge G monster abilities with server-only overrides (bee_queen assign_conditions, etc.). */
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
 * Server spawn: `monster.mp = ceil((monster.hp * 2) / 100)`.
 * No MP regen in the conditions loop — manasteal drains a finite pool.
 */
export const SERVER_MONSTER_MP_HP_RATIO = 2 / 100;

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
