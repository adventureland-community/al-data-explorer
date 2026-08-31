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

/**
 * Average pre-mitigation attack over a fight window when gold depletes.
 * Server caps attack before mitigation; cost uses uncapped attack.
 */
export function averageMerchantPreCapAttack(
  preCapAttack: number,
  frequency: number,
  initialGold: number,
  durationMs: number,
): { avgPreCapAttack: number; goldSpentTotal: number } {
  if (frequency <= 0 || durationMs <= 0 || preCapAttack <= 0) {
    return { avgPreCapAttack: preCapAttack, goldSpentTotal: 0 };
  }

  let gold = initialGold;
  let totalDamage = 0;
  let hits = 0;
  const intervalMs = 1000 / frequency;

  for (let t = 0; t < durationMs; t += intervalMs) {
    const { damage, goldRemaining } = merchantHitWithGold(preCapAttack, gold);
    totalDamage += damage;
    gold = goldRemaining;
    hits += 1;
  }

  return {
    avgPreCapAttack: hits > 0 ? totalDamage / hits : 0,
    goldSpentTotal: Math.max(0, initialGold - gold),
  };
}
