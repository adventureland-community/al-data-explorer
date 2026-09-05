import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { playerDreturnReturnDps } from "./fearAndSneak";
import { onHitSustain } from "./hitModifiers";
import { playerReflectionReturnDps } from "./outgoingPlayerReflection";
import type { CombatEntity } from "./types";
import { applyTimelineAura, pushTimelineEvent } from "./combatTimelineEvents";
import { applyTimelineIncomingPlayerHit } from "./combatTimelineMshield";
import type { TimelineTickState } from "./combatTimelineTickState";
import type { CustomGData } from "../../GDataContext";
import type { MonsterIncomingDebuffMultipliers } from "./monsterIncomingDebuffEventSim";
import { applyBurnProc } from "./conditionModel";

export type TimelineIncomingReturnKey = "reflection_return" | "dreturn_return";

/** Monster a.burn on landed autos → player burned (server commence/complete_attack). */
export type TimelineIncomingOnHitBurn = {
  G: CustomGData;
  player: HitDamageTarget;
  /** Proc chance % after map burn_multiplier (attr0 × map mult). */
  chancePercent: number;
  unlimited?: boolean;
  rng: () => number;
};

const NO_MONSTER_ATTACK_MULT: MonsterIncomingDebuffMultipliers = {
  frequencyMultiplier: 1,
  outputMultiplier: 1,
  blocksAttacks: false,
};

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
 * Applies monster lifesteal heal to target HP (server complete_attack sustain).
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
    /** Monster lifesteal % (0–100+); heal applied after each hit on the player. */
    monsterLifesteal?: number;
    nextMonsterAutoAt: number;
    /** Event: live Reflective Shield remittigation for player hit + return. */
    liveIncomingSwingAt?: (tMs: number) => TimelineIncomingAutoSwing;
    /**
     * Event Outgoing: live cursed/frozen/stunned multipliers on monster→player autos
     * (matches Incoming `debuffSim.multipliersAt`).
     */
    monsterAttackMultAt?: (tMs: number) => MonsterIncomingDebuffMultipliers;
    /** Monster a.burn proc on landed autos (mirrors Incoming burnContext.onHitBurn). */
    onHitBurn?: TimelineIncomingOnHitBurn;
  },
  totals?: { monsterHealTotal: number },
  maxHp?: number,
  mshield?: {
    mshieldActive: boolean;
    playerLevel: number;
    G: CustomGData;
    mpState?: { current: number; max: number };
  },
): number {
  const hasSwing = sched.monsterAutoHitDamage > 0 || sched.monsterAutoReturnDamage > 0;
  if (!(sched.monsterAutoFreq > 0) || (!hasSwing && !sched.liveIncomingSwingAt)) {
    return sched.nextMonsterAutoAt;
  }
  let nextAt = sched.nextMonsterAutoAt;
  const lifestealPct = sched.monsterLifesteal ?? 0;
  while (tMs >= nextAt) {
    const mult = sched.monsterAttackMultAt?.(nextAt) ?? NO_MONSTER_ATTACK_MULT;
    const baseSwing = sched.liveIncomingSwingAt?.(nextAt) ?? {
      playerDamage: sched.monsterAutoHitDamage,
      returnDamage: sched.monsterAutoReturnDamage,
      returnKey: sched.monsterAutoReturnKey,
      returnLabel: sched.monsterAutoReturnLabel,
    };
    const swing = mult.blocksAttacks
      ? { ...baseSwing, playerDamage: 0, returnDamage: 0 }
      : {
          ...baseSwing,
          playerDamage: baseSwing.playerDamage * mult.outputMultiplier,
          returnDamage: baseSwing.returnDamage * mult.outputMultiplier,
        };
    const playerHpBefore = tickState.playerHpRemaining ?? 0;
    if (swing.playerDamage > 0) {
      applyTimelineIncomingPlayerHit(tickState, swing.playerDamage, nextAt, mshield);
    }
    const { onHitBurn } = sched;
    if (onHitBurn && swing.playerDamage > 0) {
      const chance = Math.min(1, Math.max(0, onHitBurn.chancePercent) / 100);
      if (chance > 0 && onHitBurn.rng() < chance) {
        tickState.playerBurns = applyBurnProc(
          tickState.playerBurns,
          swing.playerDamage,
          onHitBurn.unlimited,
          { ...onHitBurn.player, hp: playerHpBefore },
          onHitBurn.G,
          onHitBurn.rng,
        );
        if (tickState.playerBurns.length > 0) {
          const burnedLabel = onHitBurn.G.conditions?.burned?.name ?? "Burned";
          const burnEnd = nextAt + Math.max(...tickState.playerBurns.map((b) => b.msRemaining), 0);
          applyTimelineAura(
            tickState.timelineAuras,
            "burned",
            burnedLabel,
            "player",
            nextAt,
            burnEnd,
          );
        }
      }
    }
    const effFreq = sched.monsterAutoFreq * mult.frequencyMultiplier;
    const intervalMs = effFreq > 0 ? 1000 / effFreq : 50;
    if (
      lifestealPct > 0 &&
      swing.playerDamage > 0 &&
      totals &&
      maxHp != null &&
      maxHp > 0 &&
      Number.isFinite(tickState.remainingHp)
    ) {
      const { lifestealHp } = onHitSustain(
        { lifesteal: lifestealPct },
        swing.playerDamage,
        playerHpBefore,
      );
      if (lifestealHp > 0) {
        const before = tickState.remainingHp;
        tickState.remainingHp = Math.min(maxHp, tickState.remainingHp + lifestealHp);
        const applied = tickState.remainingHp - before;
        if (applied > 0) {
          totals.monsterHealTotal += applied;
          tickState.abilityTotals["monster:lifesteal"] =
            (tickState.abilityTotals["monster:lifesteal"] ?? 0) + applied;
          applyTimelineAura(
            tickState.timelineAuras,
            "monster:lifesteal",
            "Lifesteal",
            "target",
            nextAt,
            nextAt + Math.min(intervalMs, 500),
          );
        }
      }
    }
    if (swing.returnDamage > 0 && Number.isFinite(tickState.remainingHp)) {
      tickState.remainingHp = Math.max(0, tickState.remainingHp - swing.returnDamage);
      const key = swing.returnKey ?? sched.monsterAutoReturnKey ?? "reflection_return";
      const label = swing.returnLabel ?? sched.monsterAutoReturnLabel ?? "Return";
      tickState.abilityTotals[key] = (tickState.abilityTotals[key] ?? 0) + swing.returnDamage;
      pushTimelineEvent(tickState.timelineEvents, {
        tMs: nextAt,
        kind: "skill",
        key,
        label,
        damage: swing.returnDamage,
      });
    }
    nextAt += intervalMs;
  }
  return nextAt;
}
