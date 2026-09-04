import type { CustomGData } from "../../GDataContext";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import { applyTimelineAura, pushTimelineEvent } from "./combatTimelineEvents";
import type { CombatTimelineLoopSched } from "./combatTimelineSimResult";
import type { TimelineTickState } from "./combatTimelineTickState";
import { conditionDurationMs } from "./gConditions";
import {
  estimateMonsterAbilityIncoming,
  resolveMonsterAbilityConditionKey,
  type MonsterAbilityDef,
} from "./monsterAbilityIncoming";
import type { CombatEntity } from "./types";
import type { HitDamageTarget } from "./estimateHitDamage";

export type TimelineMonsterAbilityHitSchedule = {
  key: string;
  label: string;
  damage: number;
  cooldownMs: number;
  nextAt: number;
  conditionKey?: string;
  conditionDurationMs?: number;
};

/** Build cooldown hit schedules from monster abilities (same hits as formulation Incoming). */
export function buildTimelineMonsterAbilityHitSchedules(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  monster: CombatEntity,
  player: HitDamageTarget & Pick<CombatEntity, "hp">,
): TimelineMonsterAbilityHitSchedule[] {
  const { hitSchedules, abilityLines } = estimateMonsterAbilityIncoming(
    abilities,
    G,
    monster,
    player as CombatEntity,
  );
  if (hitSchedules.length === 0) return [];

  const rows: TimelineMonsterAbilityHitSchedule[] = [];
  for (const hit of hitSchedules) {
    if (!hit.key || !(hit.damage > 0) || !(hit.intervalMs > 0)) continue;
    const abilityKey = hit.key.startsWith("mability:")
      ? hit.key.slice("mability:".length)
      : hit.key;
    const line = abilityLines.find((l) => l.key === hit.key);
    const def = abilities?.[abilityKey];
    const conditionKey = def
      ? resolveMonsterAbilityConditionKey(G, abilityKey, def) ?? undefined
      : undefined;
    const condDuration =
      conditionKey != null && def
        ? conditionDurationMs(G, conditionKey) ||
          (typeof def.stun === "number" && def.stun > 0 ? def.stun : 0)
        : 0;
    rows.push({
      key: hit.key,
      label: line?.label ?? abilityKey,
      damage: hit.damage,
      cooldownMs: hit.intervalMs,
      nextAt: 0,
      conditionKey: conditionKey && condDuration > 0 ? conditionKey : undefined,
      conditionDurationMs: condDuration > 0 ? condDuration : undefined,
    });
  }
  return rows;
}

/** Earliest due monster ability hit for timeline wake steps. */
export function nextTimelineMonsterAbilityHitAt(
  schedules: TimelineMonsterAbilityHitSchedule[] | undefined,
): number {
  if (!schedules || schedules.length === 0) return Number.POSITIVE_INFINITY;
  let next = Number.POSITIVE_INFINITY;
  for (const row of schedules) {
    if (row.nextAt < next) next = row.nextAt;
  }
  return next;
}

/**
 * Apply due monster ability hits to player HP and Timeline cast/aura log.
 * Matches formulation Incoming ability DPS cadence (expected damage per cast).
 */
export function processDueTimelineMonsterAbilityHits(
  tMs: number,
  tickState: TimelineTickState,
  sched: Pick<CombatTimelineLoopSched, "monsterAbilityHitSchedules">,
  G: CustomGData,
): void {
  const schedules = sched.monsterAbilityHitSchedules;
  if (!schedules || schedules.length === 0) return;

  for (const row of schedules) {
    while (tMs >= row.nextAt) {
      if (row.damage > 0) {
        applyPlayerHpDelta(tickState, -row.damage);
        pushTimelineEvent(tickState.timelineEvents, {
          tMs: row.nextAt,
          kind: "skill",
          key: row.key,
          label: row.label,
          damage: row.damage,
        });
      }
      if (row.conditionKey && row.conditionDurationMs && row.conditionDurationMs > 0) {
        const label =
          G.conditions?.[row.conditionKey as keyof typeof G.conditions]?.name ?? row.conditionKey;
        applyTimelineAura(
          tickState.timelineAuras,
          row.conditionKey,
          label,
          "player",
          row.nextAt,
          row.nextAt + row.conditionDurationMs,
        );
      }
      row.nextAt += row.cooldownMs;
    }
  }
}
