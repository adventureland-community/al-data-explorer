import type { CustomGData } from "../../GDataContext";
import { gSkill, type SkillEntry } from "./gIndexTypes";
import type { DamageType } from "./types";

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

  // Server: max(1, mp_cost) then round() with attack/heal/range/etc.
  return Math.max(1, Math.round(mpCost));
}

function effectiveSkillMp(skillMp: number, mpReduction: number): number {
  return (skillMp * (100 - mpReduction)) / 100;
}

/** Nearby mob count multiplier for cleave/shadowstrike (server hits all enemies in range). */
export function cleaveAoeTargetMultiplier(splashTargetCount: number): number {
  return 1 + Math.max(0, splashTargetCount);
}

/**
 * One consume_mp bill for a skill cast.
 * `useTargetHumanoid`: when true, restore_mp ×5 if the sim target is humanoid.
 * PvE post-loop G.skills.mp passes null reftarget → useTargetHumanoid false.
 */
export type SkillCastMpConsume = {
  rawMp: number;
  useTargetHumanoid: boolean;
};

/**
 * Server-shaped MP bills for one skill cast (before mp_reduction / restore_mp).
 * Cleave: 2% attack MP per AoE commence (with target) + G.mp once (PvE: no humanoid).
 * Shadowstrike: G.mp once (PvE: no humanoid — null reftarget).
 * 3shot / 5shot / fanofknives: G.mp once with costTarget (humanoid applies).
 * Other skills: G.mp once with target (humanoid applies).
 */
export function resolveSkillCastMpConsumes(
  skillKey: string,
  skill: SkillEntry,
  attackMpCost: number,
  options?: { splashTargetCount?: number },
): SkillCastMpConsume[] {
  const skillMp = skill.mp ?? 0;
  if (skillKey === "cleave") {
    const hits = cleaveAoeTargetMultiplier(options?.splashTargetCount ?? 0);
    const perHit = Math.floor(attackMpCost * 0.02);
    const bills: SkillCastMpConsume[] = [];
    for (let i = 0; i < hits; i++) {
      if (perHit > 0) bills.push({ rawMp: perHit, useTargetHumanoid: true });
    }
    if (skillMp > 0) bills.push({ rawMp: skillMp, useTargetHumanoid: false });
    return bills;
  }
  // use_skill post-loop consume_mp(gSkill.mp, reftarget); reftarget null in PvE.
  if (skillKey === "shadowstrike") {
    if (skillMp <= 0) return [];
    return [{ rawMp: skillMp, useTargetHumanoid: false }];
  }
  // use_skill consume_mp(gSkill.mp, costTarget) — first landed target (humanoid applies).
  if (skillKey === "3shot" || skillKey === "5shot" || skillKey === "fanofknives") {
    if (skillMp <= 0) return [];
    return [{ rawMp: skillMp, useTargetHumanoid: true }];
  }
  if (skillMp <= 0) return [];
  return [{ rawMp: skillMp, useTargetHumanoid: true }];
}

/**
 * MP bills for one attack-cooldown swing: plain auto (no humanoid) or an
 * attack-share skill (3shot / piercingshot / …) that replaces the auto.
 */
export function resolveAttackSwingMpConsumes(
  G: CustomGData,
  attackMpCost: number,
  attackShareSkillKey?: string,
): SkillCastMpConsume[] {
  if (!attackShareSkillKey) {
    if (attackMpCost <= 0) return [];
    return [{ rawMp: attackMpCost, useTargetHumanoid: false }];
  }
  const skill = gSkill(G, attackShareSkillKey);
  if (!skill) {
    if (attackMpCost <= 0) return [];
    return [{ rawMp: attackMpCost, useTargetHumanoid: false }];
  }
  return resolveSkillCastMpConsumes(attackShareSkillKey, skill, attackMpCost);
}

/** Expected raw MP cost of one attack swing after mp_reduction (before restore_mp). */
export function resolveAttackSwingMpCost(
  G: CustomGData,
  attackMpCost: number,
  mpReduction = 0,
  attackShareSkillKey?: string,
): number {
  const bills = resolveAttackSwingMpConsumes(G, attackMpCost, attackShareSkillKey);
  let total = 0;
  for (let i = 0; i < bills.length; i++) {
    const raw = bills[i]?.rawMp ?? 0;
    if (raw <= 0) continue;
    total += Math.max(0, Math.floor(effectiveSkillMp(raw, mpReduction)));
  }
  return total;
}

/**
 * MP consumed per cast (after mp_reduction; before restore_mp).
 * Cleave: commence_attack sets first=true each AoE hit and bills 2% attack MP per
 * target, then use_skill consume_mp(gSkill.mp) once.
 * 3shot/5shot/fanofknives/shadowstrike: commence mp_mult is 0; use_skill bills G.mp once
 * (3shot/5shot/fanofknives with costTarget → humanoid; shadowstrike PvE reftarget null).
 * Other skills: G.skills[key].mp in commence_attack only.
 */
export function resolveSkillCastMpCost(
  skillKey: string,
  skill: SkillEntry,
  attackMpCost: number,
  mpReduction = 0,
  options?: { splashTargetCount?: number },
): number {
  const bills = resolveSkillCastMpConsumes(skillKey, skill, attackMpCost, options);
  let total = 0;
  for (let i = 0; i < bills.length; i++) {
    const raw = bills[i]?.rawMp ?? 0;
    if (raw <= 0) continue;
    total += Math.max(0, Math.floor(effectiveSkillMp(raw, mpReduction)));
  }
  return total;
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
  // Match calculate_player_stats: max(1, …) then round.
  return Math.max(1, Math.round(cost));
}

/** Server skill use: cleave and shadowstrike commence_attack every monster in range. */
export function isRangeAoeSkill(skillKey: string): boolean {
  return skillKey === "cleave" || skillKey === "shadowstrike";
}

function attackShareTargetCount(
  skillKey: string,
  skill: SkillEntry,
  splashTargetCount: number,
): number {
  const maxTargets = skill.max_targets ?? (skillKey === "3shot" ? 3 : skillKey === "5shot" ? 5 : 1);
  if (maxTargets <= 1) return 1;
  return 1 + Math.min(maxTargets - 1, Math.max(0, splashTargetCount));
}

/**
 * complete_attack resolutions per skill cast (cleave/cburst/3shot hit each target separately).
 */
export function skillHitsPerCast(G: CustomGData, skillKey: string, splashTargetCount = 0): number {
  if (isRangeAoeSkill(skillKey)) {
    return cleaveAoeTargetMultiplier(splashTargetCount);
  }
  if (skillKey === "cburst") {
    return 1 + Math.min(15, Math.max(0, splashTargetCount));
  }
  const skill = gSkill(G, skillKey);
  if (skill?.share === "attack") {
    return attackShareTargetCount(skillKey, skill, splashTargetCount);
  }
  return 1;
}
