import type { CustomGData } from "../../GDataContext";
import { estimateHealHitAmount } from "./healAttack";
import type { CombatEntity } from "./types";

type LevelTier = [number, number];

/**
 * Base heal "attack" from G.skills.selfheal.levels (server commence_attack selfheal tiers).
 */
export function resolveSelfhealBaseAttack(G: CustomGData, playerLevel: number): number {
  const skill = G.skills?.selfheal;
  const levels = skill?.levels as LevelTier[] | undefined;
  if (levels?.length) {
    let amount = levels[0][1];
    for (const [minLevel, value] of levels) {
      if (playerLevel >= minLevel) amount = value;
    }
    return amount;
  }
  // Server hardcode fallback when G omits levels.
  if (playerLevel >= 80) return 800;
  if (playerLevel >= 72) return 720;
  if (playerLevel >= 60) return 600;
  return 400;
}

/** One selfheal cast after heal_multiplier + armor mitigation (and poison healm). */
export function estimateSelfhealPerCast(
  G: CustomGData,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean },
): number {
  const base = resolveSelfhealBaseAttack(G, playerLevel);
  const healm =
    options?.targetPoisoned && G.conditions?.poisoned?.healm != null
      ? G.conditions.poisoned.healm
      : undefined;
  return estimateHealHitAmount(
    { attack: base, apiercing: player.apiercing },
    { armor: player.armor },
    { targetPoisoned: options?.targetPoisoned, healm },
  );
}

/** Sustained HPS from paladin selfheal on cooldown. */
export function estimateSelfhealHpPerSecond(
  G: CustomGData,
  playerLevel: number,
  player: Pick<CombatEntity, "armor" | "apiercing">,
  options?: { targetPoisoned?: boolean },
): { perSecond: number; perCast: number; detail: string } | null {
  const skill = G.skills?.selfheal;
  if (!skill?.heal || !skill.cooldown || skill.cooldown <= 0) return null;

  const perCast = estimateSelfhealPerCast(G, playerLevel, player, options);
  if (perCast <= 0) return null;

  const perSecond = (perCast * 1000) / skill.cooldown;
  const poisonNote = options?.targetPoisoned ? " · poisoned" : "";
  return {
    perSecond,
    perCast,
    detail: `+${perCast} HP / ${(skill.cooldown / 1000).toFixed(1)}s cd${poisonNote}`,
  };
}
