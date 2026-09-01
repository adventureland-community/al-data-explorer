import type { MonsterIncomingDebuffEventSim } from "./monsterIncomingDebuffEventSim";

/** Event-sim monster auto-attack DPS with dynamic incoming debuff windows. */
export function simulateIncomingAutoAttackTimeline(options: {
  durationMs: number;
  hitDamage: number;
  baseFrequency: number;
  playerHitFrequency: number;
  debuffSim: MonsterIncomingDebuffEventSim;
  /** Expected player hit damage for lethal proc guard (gear freeze/stun). */
  playerHitDamage?: number;
  targetHp?: number;
  rng?: () => number;
}): {
  totalDamage: number;
  attackCount: number;
  blockedCount: number;
} {
  const {
    durationMs,
    hitDamage,
    baseFrequency,
    playerHitFrequency,
    debuffSim,
    playerHitDamage = hitDamage,
    targetHp,
  } = options;

  if (baseFrequency <= 0 || durationMs <= 0) {
    return { totalDamage: 0, attackCount: 0, blockedCount: 0 };
  }

  let t = 0;
  let nextMonsterAt = 0;
  let nextPlayerAt = playerHitFrequency > 0 ? 0 : Number.POSITIVE_INFINITY;
  let totalDamage = 0;
  let attackCount = 0;
  let blockedCount = 0;

  while (t < durationMs) {
    debuffSim.tick(t);

    if (t >= nextPlayerAt) {
      debuffSim.onPlayerHit(t, playerHitDamage, targetHp);
      nextPlayerAt += 1000 / playerHitFrequency;
    }

    if (t >= nextMonsterAt) {
      const mult = debuffSim.multipliersAt(t);
      if (mult.blocksAttacks) {
        blockedCount += 1;
      } else {
        totalDamage += hitDamage * mult.outputMultiplier;
        attackCount += 1;
      }
      const effFreq = baseFrequency * mult.frequencyMultiplier;
      nextMonsterAt += effFreq > 0 ? 1000 / effFreq : 50;
    }

    const nextEvent = Math.min(nextMonsterAt, nextPlayerAt, durationMs);
    t = nextEvent;
  }

  return { totalDamage, attackCount, blockedCount };
}
