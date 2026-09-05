import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { ConditionResistStats } from "./gConditions";
import {
  createMonsterAbilityOutgoingEventSim,
  type MonsterAbilityOutgoingEventSim,
} from "./monsterAbilityOutgoingEventSim";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import { createPoisonousPlayerIncomingEventSim } from "./poisonousPlayerIncomingEventSim";
import { createPutridPlayerIncomingEventSim } from "./putridPlayerIncomingEventSim";
import type { CombatEntity } from "./types";

export type PlayerIncomingEventSim = {
  /** Advance cooldown casts; returns newly applied monster-ability cast markers. */
  tick: (t: number) => {
    key: string;
    label: string;
    conditionKey: string;
    conditionLabel: string;
    endMs: number;
  }[];
  canPlayerHit: (t: number) => boolean;
  /**
   * Extra player auto frequency scale from monster-ability debuffs (frozen, etc.).
   * Poisoned frequencym is applied separately via poisonous/putrid auras.
   */
  playerHitFrequencyMultiplierAt: (t: number) => number;
  onPlayerProcHit: (t: number) => void;
  onMonsterAttack: (t: number) => void;
  incDmgAmpMultiplierAt: (t: number) => number;
  accumulatePoisonedMs: (fromMs: number, toMs: number) => void;
  poisonedUptimeFraction: (durationMs: number) => number;
  /** Active player debuff aura windows at t (for Incoming Timeline). */
  playerDebuffAurasAt: (t: number) => { key: string; label: string; endMs: number }[];
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

type PlayerIncomingEventSimContext = {
  targetMonsterKey?: string;
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  monster?: CombatEntity;
  player?: HitDamageTarget & ConditionResistStats & { hp?: number };
  rng?: () => number;
  /** Suppress warpstomp casts/stun (server fieldgen0 dampening). */
  assumeFieldgenDampening?: boolean;
};

/**
 * Composes putrid, poisonous, and monster-ability player incoming debuff event sims.
 * Keeps simulateIncomingAutoAttackTimeline from growing a manual fan-in per debuff source.
 */
export function createPlayerIncomingEventSim(
  G: CustomGData,
  context: PlayerIncomingEventSimContext,
): PlayerIncomingEventSim | null {
  const playerResist = context.player;
  const putrid = createPutridPlayerIncomingEventSim(
    G,
    context.targetMonsterKey,
    context.monsterAbilities,
    playerResist,
    context.rng,
  );
  const poisonous = createPoisonousPlayerIncomingEventSim(
    G,
    context.targetMonsterKey,
    playerResist,
    context.rng,
  );
  const monsterAbility: MonsterAbilityOutgoingEventSim | null =
    createMonsterAbilityOutgoingEventSim(G, context.monsterAbilities, {
      monster: context.monster,
      player: context.player,
      rng: context.rng,
      assumeFieldgenDampening: context.assumeFieldgenDampening,
    });

  if (!putrid && !poisonous && !monsterAbility) return null;

  return {
    tick(t) {
      return monsterAbility?.tick(t) ?? [];
    },
    canPlayerHit(t) {
      const mult = monsterAbility?.multipliersAt(t);
      return !mult || (mult.frequencyMultiplier > 0 && mult.skillBlockMultiplier > 0);
    },
    playerHitFrequencyMultiplierAt(t) {
      return monsterAbility?.multipliersAt(t).frequencyMultiplier ?? 1;
    },
    onPlayerProcHit(t) {
      putrid?.onPlayerProcHit(t);
    },
    onMonsterAttack(t) {
      poisonous?.onMonsterAttack(t);
    },
    incDmgAmpMultiplierAt(t) {
      return putrid?.incDmgAmpMultiplierAt(t) ?? 1;
    },
    accumulatePoisonedMs(fromMs, toMs) {
      poisonous?.accumulatePoisonedMs(fromMs, toMs);
      putrid?.accumulatePoisonedMs(fromMs, toMs);
    },
    poisonedUptimeFraction(durationMs) {
      return Math.max(
        poisonous?.poisonedUptimeFraction(durationMs) ?? 0,
        putrid?.poisonedUptimeFraction(durationMs) ?? 0,
      );
    },
    playerDebuffAurasAt(t) {
      const byKey = new Map<string, { key: string; label: string; endMs: number }>();
      for (const aura of [
        ...(monsterAbility?.playerDebuffAurasAt(t) ?? []),
        ...(poisonous?.playerDebuffAurasAt(t) ?? []),
        ...(putrid?.playerDebuffAurasAt(t) ?? []),
      ]) {
        const prev = byKey.get(aura.key);
        if (!prev || aura.endMs > prev.endMs) byKey.set(aura.key, aura);
      }
      return [...byKey.values()];
    },
    debuffLines(simG) {
      return [
        ...(monsterAbility?.debuffLines(simG) ?? []),
        ...(poisonous?.debuffLines(simG) ?? []),
        ...(putrid?.debuffLines(simG) ?? []),
      ];
    },
  };
}
