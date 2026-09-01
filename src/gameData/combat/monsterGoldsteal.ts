import type { CustomGData } from "../../GDataContext";
import { estimateHitDamage } from "./estimateHitDamage";
import { avoidanceHitFactor, missHitFactor } from "./hitModifiers";
import type { CombatEntity } from "./types";
import type { MonsterKey } from "./gIndexTypes";

/** Server: parseInt(Math.random() * 12) + 1 per goldsteal hit (complete_attack). */
export const MONSTER_GOLDSTEAL_MIN = 1;
export const MONSTER_GOLDSTEAL_MAX = 12;
export const EXPECTED_MONSTER_GOLDSTEAL_PER_HIT =
  (MONSTER_GOLDSTEAL_MIN + MONSTER_GOLDSTEAL_MAX) / 2;

/** Whether G.monsters[type] steals gold on hit (e.g. grinch). */
export function monsterGoldstealEnabled(G: CustomGData, targetMonsterKey?: string): boolean {
  if (!targetMonsterKey) return false;
  const def = G.monsters?.[targetMonsterKey as MonsterKey] as { goldsteal?: number } | undefined;
  return Boolean(def?.goldsteal);
}

/** Roll or expected gold stolen on one monster hit (0 when player has no gold). */
export function monsterGoldstealAmount(rng?: () => number): number {
  if (rng) {
    return Math.floor(rng() * MONSTER_GOLDSTEAL_MAX) + MONSTER_GOLDSTEAL_MIN;
  }
  return EXPECTED_MONSTER_GOLDSTEAL_PER_HIT;
}

/** Apply one monster goldsteal hit (capped at remaining gold). */
export function applyMonsterGoldstealHit(
  gold: number,
  rng?: () => number,
): { gold: number; stolen: number } {
  if (gold <= 0) {
    return { gold, stolen: 0 };
  }
  const stolen = Math.min(gold, monsterGoldstealAmount(rng));
  return { gold: gold - stolen, stolen };
}

/** Drain gold from monster hits in a time window (expected value or RNG). */
export function drainGoldFromMonsterHits(
  gold: number,
  windowMs: number,
  monsterAttackFrequency: number,
  rng?: () => number,
): { gold: number; stolen: number } {
  if (gold <= 0 || monsterAttackFrequency <= 0 || windowMs <= 0) {
    return { gold, stolen: 0 };
  }

  let stolen = 0;
  if (rng) {
    const intervalMs = 1000 / monsterAttackFrequency;
    for (let hitT = 0; hitT < windowMs; hitT += intervalMs) {
      if (gold <= 0) break;
      const amount = monsterGoldstealAmount(rng);
      const taken = Math.min(gold, amount);
      gold -= taken;
      stolen += taken;
    }
    return { gold, stolen };
  }

  const expectedHits = (monsterAttackFrequency * windowMs) / 1000;
  const expectedStolen = expectedHits * EXPECTED_MONSTER_GOLDSTEAL_PER_HIT;
  const taken = Math.min(gold, expectedStolen);
  return { gold: gold - taken, stolen: taken };
}

/** Fraction of monster swings that land (evade/miss/avoid/reflect block goldsteal). */
export function monsterGoldstealHitLandFactor(
  monster: Pick<CombatEntity, "attack" | "damage_type" | "miss" | "crit" | "critdamage">,
  player: Pick<CombatEntity, "evasion" | "avoidance" | "armor" | "resistance" | "reflection">,
): number {
  const { evasionFactor, reflectionFactor } = estimateHitDamage(monster as CombatEntity, player, {
    attackerIsPlayer: false,
    expectedCrit: false,
  });
  return evasionFactor * missHitFactor(monster) * avoidanceHitFactor(player) * reflectionFactor;
}

/** Incoming gold drain risk vs monsters with G.monsters[type].goldsteal. */
export function monsterGoldstealIncomingRisk(
  G: CustomGData,
  targetMonsterKey: string | undefined,
  monsterAttackFrequency: number,
  hitLandFactor = 1,
): { perSecond: number; detail: string } | undefined {
  if (!monsterGoldstealEnabled(G, targetMonsterKey) || monsterAttackFrequency <= 0) {
    return undefined;
  }
  const landedFreq = monsterAttackFrequency * hitLandFactor;
  if (landedFreq <= 0) {
    return undefined;
  }
  const perSecond = landedFreq * EXPECTED_MONSTER_GOLDSTEAL_PER_HIT;
  const landNote = hitLandFactor < 0.999 ? ` · ${(hitLandFactor * 100).toFixed(0)}% hits land` : "";
  return {
    perSecond,
    detail: `~${perSecond.toFixed(1)} gold/s (1–12/hit · ${landedFreq.toFixed(
      2,
    )}/s landed${landNote})`,
  };
}
