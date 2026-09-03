import type { CustomGData } from "../../GDataContext";
import { estimateHealHitAmount } from "./healAttack";
import type { CombatEntity } from "./types";
import { gSkill } from "./gIndexTypes";

type LevelTier = [number, number];

/**
 * Base heal "attack" from G.skills.*.levels (server commence_attack partyheal/selfheal tiers).
 */
export function resolveLevelTierHealBase(
  G: CustomGData,
  skillKey: string,
  playerLevel: number,
): number {
  const skill = gSkill(G, skillKey);
  const levels = skill?.levels as LevelTier[] | undefined;
  if (levels?.length) {
    let amount = levels[0][1];
    for (const [minLevel, value] of levels) {
      if (playerLevel >= minLevel) amount = value;
    }
    return amount;
  }
  // Server hardcode fallback when G omits levels (selfheal / partyheal).
  if (playerLevel >= 80) return 800;
  if (playerLevel >= 72) return 720;
  if (playerLevel >= 60) return 600;
  return 400;
}

/** @deprecated Prefer resolveLevelTierHealBase(G, "selfheal", level). */
export function resolveSelfhealBaseAttack(G: CustomGData, playerLevel: number): number {
  return resolveLevelTierHealBase(G, "selfheal", playerLevel);
}

/** One heal cast after heal_multiplier (+ armor mitigation only when not self-target). */
export function estimateLevelTierHealPerCast(
  G: CustomGData,
  skillKey: string,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean },
): number {
  const base = resolveLevelTierHealBase(G, skillKey, playerLevel);
  const healm =
    options?.targetPoisoned && G.conditions?.poisoned?.healm != null
      ? G.conditions.poisoned.healm
      : undefined;
  // Solo selfheal / partyheal always target self → server nulls defense/pierce.
  return estimateHealHitAmount(
    { attack: base, apiercing: player.apiercing },
    { armor: player.armor },
    { targetPoisoned: options?.targetPoisoned, healm, selfTarget: true },
  );
}

export function estimateSelfhealPerCast(
  G: CustomGData,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean },
): number {
  return estimateLevelTierHealPerCast(G, "selfheal", playerLevel, player, options);
}

/**
 * Cooldown-limited cast rate, optionally capped by MP regen (partyheal is MP-hungry).
 */
export function levelTierHealCastsPerSecond(
  skill: { cooldown?: number; mp?: number },
  options?: { mpRegenPerSec?: number },
): number {
  if (!skill.cooldown || skill.cooldown <= 0) return 0;
  const cdRate = 1000 / skill.cooldown;
  const mpCost = skill.mp ?? 0;
  if (mpCost <= 0) return cdRate;
  const mpRegen = options?.mpRegenPerSec ?? 0;
  if (mpRegen <= 0) return cdRate;
  return Math.min(cdRate, mpRegen / mpCost);
}

export type LevelTierHealSustain = {
  perSecond: number;
  perCast: number;
  castsPerSecond: number;
  detail: string;
};

/** Sustained HPS from a level-tier heal skill (selfheal / partyheal). */
export function estimateLevelTierHealHpPerSecond(
  G: CustomGData,
  skillKey: string,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean; mpRegenPerSec?: number },
): LevelTierHealSustain | null {
  const skill = gSkill(G, skillKey);
  if (!skill?.heal || !skill.cooldown || skill.cooldown <= 0) return null;

  const perCast = estimateLevelTierHealPerCast(G, skillKey, playerLevel, player, options);
  if (perCast <= 0) return null;

  const mpCost = skill.mp ?? 0;
  const mpRegen = options?.mpRegenPerSec ?? 0;
  // High-MP heals (partyheal) need regen to sustain; low-MP (selfheal) uses cooldown rate.
  if (mpCost > 50 && mpRegen <= 0) return null;

  const castsPerSecond = levelTierHealCastsPerSecond(skill, { mpRegenPerSec: mpRegen });
  if (castsPerSecond <= 0) return null;

  const perSecond = perCast * castsPerSecond;
  const poisonNote = options?.targetPoisoned ? " · poisoned" : "";
  const mpNote =
    mpCost > 50 && mpRegen > 0
      ? ` · MP-limited ~${castsPerSecond.toFixed(2)}/s`
      : ` / ${(skill.cooldown / 1000).toFixed(1)}s cd`;
  return {
    perSecond,
    perCast,
    castsPerSecond,
    detail: `+${perCast} HP${mpNote}${poisonNote}`,
  };
}

/** Sustained HPS from paladin selfheal on cooldown. */
export function estimateSelfhealHpPerSecond(
  G: CustomGData,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean; mpRegenPerSec?: number },
): LevelTierHealSustain | null {
  return estimateLevelTierHealHpPerSecond(G, "selfheal", playerLevel, player, options);
}

/** Sustained HPS from priest partyheal (solo targets self; MP-gated). */
export function estimatePartyhealHpPerSecond(
  G: CustomGData,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean; mpRegenPerSec?: number },
): LevelTierHealSustain | null {
  return estimateLevelTierHealHpPerSecond(G, "partyheal", playerLevel, player, options);
}
