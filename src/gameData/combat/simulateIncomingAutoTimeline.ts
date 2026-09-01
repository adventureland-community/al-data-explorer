import type { MonsterAbilityOutgoingEventSim } from "./monsterAbilityOutgoingEventSim";
import type { MonsterIncomingDebuffEventSim } from "./monsterIncomingDebuffEventSim";
import type { PoisonousPlayerIncomingEventSim } from "./poisonousPlayerIncomingEventSim";
import type { PutridPlayerIncomingEventSim } from "./putridPlayerIncomingEventSim";

/** Event-sim monster auto-attack DPS with dynamic incoming debuff windows. */
export function simulateIncomingAutoAttackTimeline(options: {
  durationMs: number;
  hitDamage: number;
  baseFrequency: number;
  playerHitFrequency: number;
  debuffSim: MonsterIncomingDebuffEventSim;
  poisonousPlayerSim?: PoisonousPlayerIncomingEventSim | null;
  putridPlayerSim?: PutridPlayerIncomingEventSim | null;
  monsterAbilityPlayerSim?: MonsterAbilityOutgoingEventSim | null;
  /** Expected player hit damage for lethal proc guard (gear freeze/stun). */
  playerHitDamage?: number;
  targetHp?: number;
  rng?: () => number;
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
    poisonousPlayerSim,
    putridPlayerSim,
    monsterAbilityPlayerSim,
    playerHitDamage = hitDamage,
    targetHp,
  } = options;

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
    poisonousPlayerSim?.accumulatePoisonedMs(prevT, toMs);
    putridPlayerSim?.accumulatePoisonedMs(prevT, toMs);
    prevT = toMs;
  };

  while (t < durationMs) {
    debuffSim.tick(t);
    monsterAbilityPlayerSim?.tick(t);

    if (t >= nextPlayerAt) {
      const playerMult = monsterAbilityPlayerSim?.multipliersAt(t);
      const canHit =
        !playerMult || (playerMult.frequencyMultiplier > 0 && playerMult.skillBlockMultiplier > 0);
      if (canHit) {
        debuffSim.onPlayerHit(t, playerHitDamage, targetHp);
        putridPlayerSim?.onPlayerProcHit(t);
        nextPlayerAt += 1000 / playerHitFrequency;
      } else {
        nextPlayerAt = t + 50;
      }
    }

    if (t >= nextMonsterAt) {
      const mult = debuffSim.multipliersAt(t);
      const incDmgAmp = putridPlayerSim?.incDmgAmpMultiplierAt(t) ?? 1;
      if (mult.blocksAttacks) {
        blockedCount += 1;
      } else {
        totalDamage += hitDamage * mult.outputMultiplier * incDmgAmp;
        attackCount += 1;
        poisonousPlayerSim?.onMonsterAttack(t);
      }
      const effFreq = baseFrequency * mult.frequencyMultiplier;
      nextMonsterAt += effFreq > 0 ? 1000 / effFreq : 50;
    }

    const nextEvent = Math.min(nextMonsterAt, nextPlayerAt, durationMs);
    samplePoisoned(nextEvent);
    t = nextEvent;
  }

  const poisonedUptimeFraction = Math.max(
    poisonousPlayerSim?.poisonedUptimeFraction(durationMs) ?? 0,
    putridPlayerSim?.poisonedUptimeFraction(durationMs) ?? 0,
  );

  return { totalDamage, attackCount, blockedCount, poisonedUptimeFraction };
}
