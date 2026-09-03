import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { applyMonsterGoldstealHit } from "./monsterGoldsteal";

/**
 * Server commence_attack: merchants may only auto-attack with a dartgun
 * (or cast skills marked merchant_use).
 */
export function merchantCanAutoAttack(
  G: CustomGData,
  gear?: { [slot in SlotType]?: ItemInfo },
): boolean {
  const main = gear?.mainhand?.name;
  if (!main) return false;
  const item = G.items[main as keyof typeof G.items] as { wtype?: string } | undefined;
  return item?.wtype === "dartgun";
}

/** Zero auto-attack damage when merchant lacks a dartgun; returns true when blocked. */
export function applyMerchantAutoAttackGate(
  G: CustomGData,
  classKey: string | undefined,
  gear: { [slot in SlotType]?: ItemInfo } | undefined,
  hits: { hit: number; beforeReflection: number; beforeCombo?: number },
): { blocked: boolean; hit: number; beforeReflection: number; beforeCombo: number } {
  if (classKey === "merchant" && !merchantCanAutoAttack(G, gear)) {
    return { blocked: true, hit: 0, beforeReflection: 0, beforeCombo: 0 };
  }
  return {
    blocked: false,
    hit: hits.hit,
    beforeReflection: hits.beforeReflection,
    beforeCombo: hits.beforeCombo ?? hits.hit,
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
  const intendedCost = merchantGoldCostPerHit(preCapAttack);
  const goldSpent = Math.min(gold, intendedCost);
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

function averageMerchantPreCapAttackNoSteal(
  preCapAttack: number,
  frequency: number,
  initialGold: number,
  durationMs: number,
): { avgPreCapAttack: number; merchantGoldSpent: number; goldStolenTotal: number } {
  let gold = initialGold;
  let totalDamage = 0;
  let hits = 0;
  let merchantGoldSpent = 0;
  const intervalMs = 1000 / frequency;

  for (let t = 0; t < durationMs; t += intervalMs) {
    const { damage, goldRemaining, goldSpent } = merchantHitWithGold(preCapAttack, gold);
    totalDamage += damage;
    merchantGoldSpent += goldSpent;
    gold = goldRemaining;
    hits += 1;
  }

  return {
    avgPreCapAttack: hits > 0 ? totalDamage / hits : 0,
    merchantGoldSpent,
    goldStolenTotal: 0,
  };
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
): { avgPreCapAttack: number; merchantGoldSpent: number; goldStolenTotal: number } {
  if (frequency <= 0 || durationMs <= 0 || preCapAttack <= 0) {
    return { avgPreCapAttack: preCapAttack, merchantGoldSpent: 0, goldStolenTotal: 0 };
  }

  const monsterGoldsteal = incoming?.monsterGoldsteal && (incoming.monsterAttackFrequency ?? 0) > 0;
  if (!monsterGoldsteal) {
    return averageMerchantPreCapAttackNoSteal(preCapAttack, frequency, initialGold, durationMs);
  }

  let gold = initialGold;
  let totalDamage = 0;
  let hits = 0;
  let merchantGoldSpent = 0;
  let goldStolenTotal = 0;
  const merchantIntervalMs = 1000 / frequency;
  const monsterIntervalMs = 1000 / incoming!.monsterAttackFrequency;
  let nextMerchantAt = 0;
  let nextMonsterAt = 0;

  while (nextMerchantAt < durationMs || nextMonsterAt < durationMs) {
    const nextEventAt = Math.min(
      nextMerchantAt < durationMs ? nextMerchantAt : Number.POSITIVE_INFINITY,
      nextMonsterAt < durationMs ? nextMonsterAt : Number.POSITIVE_INFINITY,
    );
    if (!Number.isFinite(nextEventAt)) {
      break;
    }

    if (nextMonsterAt === nextEventAt) {
      const stolen = applyMonsterGoldstealHit(gold, incoming?.rng);
      gold = stolen.gold;
      goldStolenTotal += stolen.stolen;
      nextMonsterAt += monsterIntervalMs;
    }

    if (nextMerchantAt === nextEventAt) {
      const { damage, goldRemaining, goldSpent } = merchantHitWithGold(preCapAttack, gold);
      totalDamage += damage;
      merchantGoldSpent += goldSpent;
      gold = goldRemaining;
      hits += 1;
      nextMerchantAt += merchantIntervalMs;
    }
  }

  return {
    avgPreCapAttack: hits > 0 ? totalDamage / hits : 0,
    merchantGoldSpent,
    goldStolenTotal,
  };
}
