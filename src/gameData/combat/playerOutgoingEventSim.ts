import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import {
  createMonsterAbilityOutgoingEventSim,
  type MonsterAbilityOutgoingEventSim,
  type PlayerOutgoingDebuffMultipliers,
} from "./monsterAbilityOutgoingEventSim";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import { createPoisonousAttackEventSim } from "./poisonousAttackEventSim";
import { createPutridEventSim } from "./putridEventSim";
import type { CombatEntity } from "./types";

export type PlayerOutgoingEventSim = {
  tick: (t: number) => void;
  multipliersAt: (t: number) => PlayerOutgoingDebuffMultipliers;
  /** Server: info.procs hits vs target.a.putrid. */
  onProcHit: (t: number, procs: boolean) => void;
  /** Player incdmgamp while putrid cursed is up (monster→player hits). */
  incDmgAmpMultiplierAt: (t: number) => number;
  isCursedAt: (t: number) => boolean;
  /** Player poisoned from putrid and/or poisonous monster attacks. */
  isPoisonedAt: (t: number) => boolean;
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

type PlayerOutgoingEventSimContext = {
  targetMonsterKey?: string;
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  monsterAttackFrequency: number;
  monster?: CombatEntity;
  player?: HitDamageTarget & { hp?: number };
  /** Event fight RNG — putrid/poisonous defense land rolls. */
  rng?: () => number;
  /** Suppress warpstomp stun schedules (server fieldgen0 dampening). */
  assumeFieldgenDampening?: boolean;
};

/**
 * Composes putrid, poisonous, and monster-ability player outgoing debuff event sims.
 * Keeps simulateCombatTimeline from growing a manual fan-in per debuff source.
 */
export function createPlayerOutgoingEventSim(
  G: CustomGData,
  context: PlayerOutgoingEventSimContext,
): PlayerOutgoingEventSim | null {
  const putrid = createPutridEventSim(
    G,
    context.targetMonsterKey,
    context.monsterAbilities,
    context.player,
    context.rng,
  );
  const poisonous = createPoisonousAttackEventSim(
    G,
    context.targetMonsterKey,
    context.monsterAttackFrequency,
    context.player,
    context.rng,
  );
  const monsterAbility: MonsterAbilityOutgoingEventSim | null =
    createMonsterAbilityOutgoingEventSim(G, context.monsterAbilities, {
      monster: context.monster,
      player: context.player,
      assumeFieldgenDampening: context.assumeFieldgenDampening,
    });

  if (!putrid && !poisonous && !monsterAbility) return null;

  const defaultMultipliers: PlayerOutgoingDebuffMultipliers = {
    frequencyMultiplier: 1,
    attackMultiplier: 1,
    skillBlockMultiplier: 1,
  };

  return {
    tick(t) {
      monsterAbility?.tick(t);
      poisonous?.tick(t);
    },
    onProcHit(t, procs) {
      putrid?.onProcHit(t, procs);
    },
    incDmgAmpMultiplierAt(t) {
      return putrid?.incDmgAmpMultiplierAt(t) ?? 1;
    },
    isCursedAt(t) {
      return putrid?.isCursedAt(t) ?? false;
    },
    isPoisonedAt(t) {
      return Boolean(putrid?.isPoisonedAt(t) || poisonous?.isPoisonedAt(t));
    },
    multipliersAt(t) {
      const putridFreq = putrid?.frequencyMultiplier(t) ?? 1;
      const putridAttack = putrid?.attackMultiplier(t) ?? 1;
      const poisonousFreq = poisonous?.frequencyMultiplier(t) ?? 1;
      const poisonousAttack = poisonous?.attackMultiplier(t) ?? 1;
      const monster = monsterAbility?.multipliersAt(t) ?? defaultMultipliers;

      // Putrid and poisonous both slow via poisoned — apply frequencym once when both active.
      const poisonedFreq =
        putridFreq < 1 && poisonousFreq < 1
          ? Math.min(putridFreq, poisonousFreq)
          : putridFreq * poisonousFreq;

      return {
        frequencyMultiplier: poisonedFreq * monster.frequencyMultiplier,
        attackMultiplier: putridAttack * poisonousAttack * monster.attackMultiplier,
        skillBlockMultiplier: monster.skillBlockMultiplier,
      };
    },
    debuffLines(simG) {
      return [
        ...(putrid?.debuffLines(simG) ?? []),
        ...(poisonous?.debuffLines(simG) ?? []),
        ...(monsterAbility?.debuffLines(simG) ?? []),
      ];
    },
  };
}
