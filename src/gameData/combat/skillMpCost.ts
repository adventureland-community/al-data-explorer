import type { CustomGData } from "../../GDataContext";
import type { DamageType } from "./types";

type SkillEntry = CustomGData["skills"][string];

/** Mirrors server calculate_player_stats mp_cost block. */
export function calculateAttackMpCost(args: {
  level: number;
  baseMpCost?: number;
  aMpCost?: number;
  crit?: number;
  lifesteal?: number;
  manasteal?: number;
  apiercing?: number;
  rpiercing?: number;
  damageType: DamageType;
}): number {
  let mpCost = args.baseMpCost ?? 0;
  mpCost +=
    Math.min(args.level, 80) * (mpCost / 10.0) +
    (args.aMpCost ?? 0) +
    (args.crit ?? 0) * 1.25 +
    (args.lifesteal ?? 0) * 1.5 +
    (args.manasteal ?? 0) / 5.0;

  if (args.damageType === "physical") {
    mpCost += (args.apiercing ?? 0) / 15.0;
  } else {
    mpCost += (args.rpiercing ?? 0) / 15.0;
  }

  return Math.max(1, Math.floor(mpCost));
}

function effectiveSkillMp(skillMp: number, mpReduction: number): number {
  return (skillMp * (100 - mpReduction)) / 100;
}

/**
 * MP consumed per cast (complete_attack SKILL MP + attack-share overrides).
 * @param attackMpCost Player attack MP cost after calculateAttackMpCost.
 */
export function resolveSkillCastMpCost(
  skillKey: string,
  skill: SkillEntry,
  attackMpCost: number,
  mpReduction = 0,
): number {
  if (skillKey === "cleave") {
    return Math.floor(attackMpCost * 0.02);
  }
  if (
    skillKey === "shadowstrike" ||
    skillKey === "3shot" ||
    skillKey === "5shot" ||
    skillKey === "fanofknives"
  ) {
    return 0;
  }

  const skillMp = skill.mp ?? 0;
  if (skillMp <= 0) return 0;
  return Math.max(0, Math.floor(effectiveSkillMp(skillMp, mpReduction)));
}

/**
 * Effective attack MP cost after buff condition mp_cost deltas (server a_mp_cost).
 * Floors at 1 like calculate_player_stats.
 */
export function resolveSimAttackMpCost(baseAttackMpCost: number, ...deltas: number[]): number {
  let cost = baseAttackMpCost;
  for (const delta of deltas) {
    cost += delta;
  }
  return Math.max(1, Math.floor(cost));
}

/** Nearby mob count multiplier for cleave/shadowstrike (server hits all enemies in range). */
export function cleaveAoeTargetMultiplier(splashTargetCount: number): number {
  return 1 + Math.max(0, splashTargetCount);
}

/** Server skill use: cleave and shadowstrike commence_attack every monster in range. */
export function isRangeAoeSkill(skillKey: string): boolean {
  return skillKey === "cleave" || skillKey === "shadowstrike";
}
