import type { MonsterIncomingDebuffEventSim } from "./monsterIncomingDebuffEventSim";
import type { PlayerIncomingEventSim } from "./playerIncomingEventSim";

/** Event-sim monster auto-attack DPS with dynamic incoming debuff windows. */
export function simulateIncomingAutoAttackTimeline(options: {
  durationMs: number;
  hitDamage: number;
  baseFrequency: number;
  playerHitFrequency: number;
  debuffSim: MonsterIncomingDebuffEventSim;
  playerIncomingSim?: PlayerIncomingEventSim | null;
  /** Expected player hit damage for lethal proc guard (gear freeze/stun). */
  playerHitDamage: number;
  targetHp?: number;
  rng?: () => number;
  /** Surviving player hits teleport the monster (warp_on_hit) until it charges back. */
  warpOnHitChance?: number;
  warpRepositionMs?: number;
}): {
  totalDamage: number;
  attackCount: number;
  blockedCount: number;
  poisonedUptimeFraction: number;
} {
  const {
    durationMs,
    hitDamage,
    baseFrequency,
    playerHitFrequency,
    debuffSim,
    playerIncomingSim,
    playerHitDamage,
    targetHp,
    warpOnHitChance = 0,
    warpRepositionMs = 2000,
  } = options;
  const rng = options.rng ?? Math.random;

  if (baseFrequency <= 0 || durationMs <= 0) {
    return { totalDamage: 0, attackCount: 0, blockedCount: 0, poisonedUptimeFraction: 0 };
  }

  let t = 0;
  let prevT = 0;
  let nextMonsterAt = 0;
  let nextPlayerAt = playerHitFrequency > 0 ? 0 : Number.POSITIVE_INFINITY;
  let totalDamage = 0;
  let attackCount = 0;
  let blockedCount = 0;

  const samplePoisoned = (toMs: number) => {
    playerIncomingSim?.accumulatePoisonedMs(prevT, toMs);
    prevT = toMs;
  };

  while (t < durationMs) {
    debuffSim.tick(t);
    playerIncomingSim?.tick(t);

    if (t >= nextPlayerAt) {
      if (playerIncomingSim?.canPlayerHit(t) ?? true) {
        debuffSim.onPlayerHit(t, playerHitDamage, targetHp);
        playerIncomingSim?.onPlayerProcHit(t);
        const lethal = targetHp != null && playerHitDamage >= targetHp;
        if (
          !lethal &&
          warpOnHitChance > 0 &&
          !debuffSim.multipliersAt(t).blocksAttacks &&
          rng() < warpOnHitChance
        ) {
          nextMonsterAt = Math.max(nextMonsterAt, t + warpRepositionMs);
        }
        nextPlayerAt += 1000 / playerHitFrequency;
      } else {
        nextPlayerAt = t + 50;
      }
    }

    if (t >= nextMonsterAt) {
      const mult = debuffSim.multipliersAt(t);
      const incDmgAmp = playerIncomingSim?.incDmgAmpMultiplierAt(t) ?? 1;
      if (mult.blocksAttacks) {
        blockedCount += 1;
      } else {
        totalDamage += hitDamage * mult.outputMultiplier * incDmgAmp;
        attackCount += 1;
        playerIncomingSim?.onMonsterAttack(t);
      }
      const effFreq = baseFrequency * mult.frequencyMultiplier;
      nextMonsterAt += effFreq > 0 ? 1000 / effFreq : 50;
    }

    const nextEvent = Math.min(nextMonsterAt, nextPlayerAt, durationMs);
    samplePoisoned(nextEvent);
    t = nextEvent;
  }

  const poisonedUptimeFraction = playerIncomingSim?.poisonedUptimeFraction(durationMs) ?? 0;

  return { totalDamage, attackCount, blockedCount, poisonedUptimeFraction };
}
