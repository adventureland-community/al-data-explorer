import type { CustomGData } from "../../GDataContext";
import {
  conditionActiveFrequencyFactor,
  conditionBlocksAttacks,
  conditionDebuffLine,
  conditionOutputFactor,
} from "./gConditions";
import type { HitDamageTarget } from "./estimateHitDamage";
import {
  collectMonsterAbilityPlayerDebuffSchedules,
  type MonsterAbilityDef,
} from "./monsterAbilityIncoming";
import { gSkill } from "./gIndexTypes";
import type { CombatEntity } from "./types";

export type PlayerOutgoingDebuffMultipliers = {
  frequencyMultiplier: number;
  attackMultiplier: number;
  skillBlockMultiplier: number;
};

export type MonsterAbilityOutgoingCast = {
  key: string;
  label: string;
  conditionKey: string;
  conditionLabel: string;
  endMs: number;
};

/** Combine fully-active player outgoing debuffs at time t. */
export function activePlayerOutgoingMultipliersAt(
  G: CustomGData,
  activeUntilByKey: Record<string, number>,
  t: number,
): PlayerOutgoingDebuffMultipliers {
  let frequencyMultiplier = 1;
  let attackMultiplier = 1;
  let skillBlockMultiplier = 1;

  for (const [key, until] of Object.entries(activeUntilByKey)) {
    if (t >= until) continue;
    const freqFactor = conditionActiveFrequencyFactor(G, key);
    frequencyMultiplier *= freqFactor;
    attackMultiplier *= conditionOutputFactor(G, key);
    if (conditionBlocksAttacks(G, key)) {
      skillBlockMultiplier = 0;
    }
  }

  return { frequencyMultiplier, attackMultiplier, skillBlockMultiplier };
}

export type MonsterAbilityOutgoingEventSim = {
  /** Apply due casts; returns newly applied Timeline cast markers. */
  tick: (t: number) => MonsterAbilityOutgoingCast[];
  multipliersAt: (t: number) => PlayerOutgoingDebuffMultipliers;
  /** Active player debuff aura windows at t (for Incoming Timeline). */
  playerDebuffAurasAt: (t: number) => { key: string; label: string; endMs: number }[];
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/**
 * Event-sim cooldown casts that debuff the player (warpstomp → stunned, etc.).
 * Formulation uses uptime-weighted schedules; event sim applies discrete cast windows.
 */
export function createMonsterAbilityOutgoingEventSim(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  context?: {
    monster?: CombatEntity;
    player?: HitDamageTarget & { hp?: number };
  },
): MonsterAbilityOutgoingEventSim | null {
  const schedules = collectMonsterAbilityPlayerDebuffSchedules(G, abilities, {
    ...context,
    includeVisualOnlyDebuffs: true,
  });
  if (schedules.length === 0) return null;

  const activeUntil: Record<string, number> = {};
  const nextCastAt = new Map(schedules.map((schedule) => [schedule.key, 0]));
  const castCounts: Record<string, number> = {};
  const labels = new Map(
    schedules.map((schedule) => [
      schedule.key,
      G.conditions?.[schedule.key as keyof typeof G.conditions]?.name ?? schedule.key,
    ]),
  );

  return {
    tick(t) {
      const applied: MonsterAbilityOutgoingCast[] = [];
      for (const schedule of schedules) {
        const next = nextCastAt.get(schedule.key) ?? 0;
        if (t < next) continue;
        const endMs = t + schedule.durationMs;
        activeUntil[schedule.key] = Math.max(activeUntil[schedule.key] ?? 0, endMs);
        nextCastAt.set(schedule.key, t + schedule.cooldownMs);
        castCounts[schedule.key] = (castCounts[schedule.key] ?? 0) + 1;
        const abilityKey = schedule.sourceAbilityKey ?? schedule.key;
        const skillName = schedule.sourceAbilityKey
          ? gSkill(G, schedule.sourceAbilityKey)?.name
          : undefined;
        applied.push({
          key: schedule.sourceAbilityKey
            ? `mability:${schedule.sourceAbilityKey}`
            : `mdebuff:${schedule.key}`,
          label: skillName ?? labels.get(schedule.key) ?? abilityKey,
          conditionKey: schedule.key,
          conditionLabel: labels.get(schedule.key) ?? schedule.key,
          endMs,
        });
      }
      return applied;
    },
    multipliersAt(t) {
      return activePlayerOutgoingMultipliersAt(G, activeUntil, t);
    },
    playerDebuffAurasAt(t) {
      const auras: { key: string; label: string; endMs: number }[] = [];
      for (const [key, until] of Object.entries(activeUntil)) {
        if (t >= until) continue;
        auras.push({ key, label: labels.get(key) ?? key, endMs: until });
      }
      return auras;
    },
    debuffLines(simG) {
      const lines: { key: string; label: string; detail: string }[] = [];
      for (const schedule of schedules) {
        const count = castCounts[schedule.key];
        if (!count) continue;
        const cdSec = (schedule.cooldownMs / 1000).toFixed(1);
        lines.push(
          conditionDebuffLine(
            simG,
            schedule.key,
            `monster ability · ${count} casts · ${cdSec}s cd (event sim)`,
          ),
        );
      }
      return lines;
    },
  };
}
