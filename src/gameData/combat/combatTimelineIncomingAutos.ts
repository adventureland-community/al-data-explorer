import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { playerReflectionReturnDps } from "./outgoingPlayerReflection";
import type { CombatEntity } from "./types";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import type { TimelineTickState } from "./combatTimelineTickState";

export type TimelineIncomingAutoSwing = {
  /** Expected HP damage to the player per monster auto. */
  playerDamage: number;
  /** Expected reflection return to the monster per monster auto (magical only). */
  returnDamage: number;
};

/** Expected monster→player auto damage for Timeline/Replay HP drains. */
export function timelineIncomingAutoHitDamage(
  monster: CombatEntity,
  player: HitDamageTarget,
): number {
  if ((monster.attack ?? 0) <= 0 || (monster.frequency ?? 0) <= 0) return 0;
  return estimateHitDamage(monster, player, { attackerIsPlayer: false }).damage;
}

/**
 * Expected per-swing player damage + reflection return (complete_attack reflect rewrite).
 * `player.reflection` should already be server-capped when provided from setup.
 */
export function timelineIncomingAutoSwing(
  monster: CombatEntity,
  player: HitDamageTarget & Pick<CombatEntity, "reflection" | "rpiercing">,
): TimelineIncomingAutoSwing {
  const playerDamage = timelineIncomingAutoHitDamage(monster, player);
  const reflection = player.reflection ?? 0;
  const ret = playerReflectionReturnDps({ reflection, rpiercing: player.rpiercing }, monster);
  const chance = Math.min(100, reflection) / 100;
  const returnDamage = ret && chance > 0 ? ret.hitDamage * chance : 0;
  return { playerDamage, returnDamage };
}

/**
 * Apply due monster auto-attacks to live player HP and reflection return to target HP.
 * Uses expected hit damage (formulation land factors) so Replay tracks Incoming honestly.
 */
export function processDueTimelineIncomingAutos(
  tMs: number,
  tickState: TimelineTickState,
  sched: {
    monsterAutoFreq: number;
    monsterAutoHitDamage: number;
    monsterAutoReturnDamage: number;
    nextMonsterAutoAt: number;
  },
): number {
  const hasSwing = sched.monsterAutoHitDamage > 0 || sched.monsterAutoReturnDamage > 0;
  if (!(sched.monsterAutoFreq > 0) || !hasSwing) {
    return sched.nextMonsterAutoAt;
  }
  let nextAt = sched.nextMonsterAutoAt;
  const intervalMs = 1000 / sched.monsterAutoFreq;
  while (tMs >= nextAt) {
    if (sched.monsterAutoHitDamage > 0) {
      applyPlayerHpDelta(tickState, -sched.monsterAutoHitDamage);
    }
    if (sched.monsterAutoReturnDamage > 0 && Number.isFinite(tickState.remainingHp)) {
      tickState.remainingHp = Math.max(0, tickState.remainingHp - sched.monsterAutoReturnDamage);
    }
    nextAt += intervalMs;
  }
  return nextAt;
}
