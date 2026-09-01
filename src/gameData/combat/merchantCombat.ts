import type { CustomGData } from "../../GDataContext";

/** Server: parseInt(Math.random() * 12) + 1 per goldsteal hit (complete_attack). */
export const MONSTER_GOLDSTEAL_MIN = 1;
export const MONSTER_GOLDSTEAL_MAX = 12;
export const EXPECTED_MONSTER_GOLDSTEAL_PER_HIT =
  (MONSTER_GOLDSTEAL_MIN + MONSTER_GOLDSTEAL_MAX) / 2;

/** Whether G.monsters[type] steals gold on hit (e.g. grinch). */
export function monsterGoldstealEnabled(G: CustomGData, targetMonsterKey?: string): boolean {
  if (!targetMonsterKey) return false;
  const def = G.monsters?.[targetMonsterKey] as { goldsteal?: number } | undefined;
  return Boolean(def?.goldsteal);
}

/** Roll or expected gold stolen on one monster hit (0 when player has no gold). */
export function monsterGoldstealAmount(rng?: () => number): number {
  if (rng) {
    return Math.floor(rng() * MONSTER_GOLDSTEAL_MAX) + MONSTER_GOLDSTEAL_MIN;
  }
  return EXPECTED_MONSTER_GOLDSTEAL_PER_HIT;
}

/** Incoming gold drain risk vs monsters with G.monsters[type].goldsteal. */
export function monsterGoldstealIncomingRisk(
  G: CustomGData,
  targetMonsterKey: string | undefined,
  monsterAttackFrequency: number,
): { perSecond: number; detail: string } | undefined {
  if (!monsterGoldstealEnabled(G, targetMonsterKey) || monsterAttackFrequency <= 0) {
    return undefined;
  }
  const perSecond = monsterAttackFrequency * EXPECTED_MONSTER_GOLDSTEAL_PER_HIT;
  return {
    perSecond,
    detail: `~${perSecond.toFixed(1)} gold/s (1–12/hit · ${monsterAttackFrequency}/s)`,
  };
}

/** Gold spent per merchant hit (server uses pre-cap attack × 2). */
export function merchantGoldCostPerHit(preCapAttack: number): number {
  return Math.floor(preCapAttack * 2);
}

/** Cap pre-mitigation attack when merchant gold is limited. */
export function merchantCappedAttack(preCapAttack: number, gold: number): number {
  return Math.min(Math.floor(preCapAttack), Math.floor(gold / 2));
}

/** One merchant swing: damage after gold cap and gold deducted. */
export function merchantHitWithGold(
  preCapAttack: number,
  gold: number,
): { damage: number; goldRemaining: number; goldSpent: number } {
  const goldSpent = merchantGoldCostPerHit(preCapAttack);
  const damage = merchantCappedAttack(preCapAttack, gold);
  return {
    damage,
    goldSpent,
    goldRemaining: Math.max(0, gold - goldSpent),
  };
}

export type MerchantGoldPoolIncoming = {
  /** Monster auto-attack frequency (incoming hits that may goldsteal). */
  monsterAttackFrequency: number;
  /** G.monsters[type].goldsteal — drains player gold before merchant cap. */
  monsterGoldsteal: boolean;
  rng?: () => number;
};

function applyMonsterGoldstealInWindow(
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

/**
 * Average pre-mitigation attack over a fight window when gold depletes.
 * Server caps attack before mitigation; cost uses uncapped attack.
 */
export function averageMerchantPreCapAttack(
  preCapAttack: number,
  frequency: number,
  initialGold: number,
  durationMs: number,
  incoming?: MerchantGoldPoolIncoming,
): { avgPreCapAttack: number; goldSpentTotal: number; goldStolenTotal: number } {
  if (frequency <= 0 || durationMs <= 0 || preCapAttack <= 0) {
    return { avgPreCapAttack: preCapAttack, goldSpentTotal: 0, goldStolenTotal: 0 };
  }

  let gold = initialGold;
  let totalDamage = 0;
  let hits = 0;
  let goldStolenTotal = 0;
  const intervalMs = 1000 / frequency;
  const monsterGoldsteal = incoming?.monsterGoldsteal && (incoming.monsterAttackFrequency ?? 0) > 0;

  for (let t = 0; t < durationMs; t += intervalMs) {
    if (monsterGoldsteal) {
      const drained = applyMonsterGoldstealInWindow(
        gold,
        intervalMs,
        incoming!.monsterAttackFrequency,
        incoming?.rng,
      );
      gold = drained.gold;
      goldStolenTotal += drained.stolen;
    }

    const { damage, goldRemaining } = merchantHitWithGold(preCapAttack, gold);
    totalDamage += damage;
    gold = goldRemaining;
    hits += 1;
  }

  return {
    avgPreCapAttack: hits > 0 ? totalDamage / hits : 0,
    goldSpentTotal: Math.max(0, initialGold - gold),
    goldStolenTotal,
  };
}
