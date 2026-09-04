import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { playerDreturnReturnDps } from "./fearAndSneak";
import { playerReflectionReturnDps } from "./outgoingPlayerReflection";
import type { CombatEntity } from "./types";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import { pushTimelineEvent } from "./combatTimelineEvents";
import type { TimelineTickState } from "./combatTimelineTickState";

export type TimelineIncomingReturnKey = "reflection_return" | "dreturn_return";

export type TimelineIncomingAutoSwing = {
  /** Expected HP damage to the player per monster auto. */
  playerDamage: number;
  /**
   * Expected return to the monster per auto:
   * reflection (magical) and/or dreturn (melee physical).
   */
  returnDamage: number;
  /** Ability-line key when returnDamage > 0. */
  returnKey?: TimelineIncomingReturnKey;
  returnLabel?: string;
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
 * Expected per-swing player damage + reflection/dreturn return to the monster.
 * `player.reflection` should already be server-capped when provided from setup.
 */
export function timelineIncomingAutoSwing(
  monster: CombatEntity,
  player: HitDamageTarget & Pick<CombatEntity, "reflection" | "rpiercing" | "dreturn">,
): TimelineIncomingAutoSwing {
  const playerDamage = timelineIncomingAutoHitDamage(monster, player);
  const reflection = player.reflection ?? 0;
  const ret = playerReflectionReturnDps({ reflection, rpiercing: player.rpiercing }, monster);
  const chance = Math.min(100, reflection) / 100;
  const reflectionReturn = ret && chance > 0 ? ret.hitDamage * chance : 0;
  const dreturn = playerDreturnReturnDps({ dreturn: player.dreturn }, monster);
  const dreturnReturn = dreturn?.perHit ?? 0;

  if (reflectionReturn > 0) {
    return {
      playerDamage,
      returnDamage: reflectionReturn,
      returnKey: "reflection_return",
      returnLabel: "Reflection return",
    };
  }
  if (dreturnReturn > 0) {
    return {
      playerDamage,
      returnDamage: dreturnReturn,
      returnKey: "dreturn_return",
      returnLabel: "Damage return",
    };
  }
  return { playerDamage, returnDamage: 0 };
}

/**
 * Apply due monster auto-attacks to live player HP and return damage to target HP.
 * Credits return hits into abilityTotals + cast log so Replay DPS matches Target HP.
 */
export function processDueTimelineIncomingAutos(
  tMs: number,
  tickState: TimelineTickState,
  sched: {
    monsterAutoFreq: number;
    monsterAutoHitDamage: number;
    monsterAutoReturnDamage: number;
    monsterAutoReturnKey?: TimelineIncomingReturnKey;
    monsterAutoReturnLabel?: string;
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
      const key = sched.monsterAutoReturnKey ?? "reflection_return";
      const label = sched.monsterAutoReturnLabel ?? "Return";
      tickState.abilityTotals[key] =
        (tickState.abilityTotals[key] ?? 0) + sched.monsterAutoReturnDamage;
      pushTimelineEvent(tickState.timelineEvents, {
        tMs: nextAt,
        kind: "skill",
        key,
        label,
        damage: sched.monsterAutoReturnDamage,
      });
    }
    nextAt += intervalMs;
  }
  return nextAt;
}
