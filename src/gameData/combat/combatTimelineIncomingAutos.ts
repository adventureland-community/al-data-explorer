import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import type { CombatEntity } from "./types";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import type { TimelineTickState } from "./combatTimelineTickState";

/** Expected monster→player auto damage for Timeline/Replay HP drains. */
export function timelineIncomingAutoHitDamage(
  monster: CombatEntity,
  player: HitDamageTarget,
): number {
  if ((monster.attack ?? 0) <= 0 || (monster.frequency ?? 0) <= 0) return 0;
  return estimateHitDamage(monster, player, { attackerIsPlayer: false }).damage;
}

/**
 * Apply due monster auto-attacks to the live player HP pool.
 * Uses expected hit damage (formulation land factors) so Replay tracks Incoming DPS honestly.
 */
export function processDueTimelineIncomingAutos(
  tMs: number,
  tickState: TimelineTickState,
  sched: {
    monsterAutoFreq: number;
    monsterAutoHitDamage: number;
    nextMonsterAutoAt: number;
  },
): number {
  if (!(sched.monsterAutoFreq > 0) || !(sched.monsterAutoHitDamage > 0)) {
    return sched.nextMonsterAutoAt;
  }
  let nextAt = sched.nextMonsterAutoAt;
  const intervalMs = 1000 / sched.monsterAutoFreq;
  while (tMs >= nextAt) {
    applyPlayerHpDelta(tickState, -sched.monsterAutoHitDamage);
    nextAt += intervalMs;
  }
  return nextAt;
}
