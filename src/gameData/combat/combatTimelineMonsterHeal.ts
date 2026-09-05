import { applyTimelineAura } from "./combatTimelineEvents";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import { SERVER_DEGEN_DAMAGE } from "./serverCombatOverrides";
import type { CombatTimelineLoopSched } from "./combatTimelineSimResult";
import type { TimelineTickState } from "./combatTimelineTickState";

const MONSTER_SELF_HEAL_KEYS = ["self_healing", "heal", "healing"] as const;

/** Server spawn: `ms = parseInt(cooldown * Math.random())` before first proc. */
export function monsterAbilityFirstProcAtMs(cooldownMs: number, rng: () => number): number {
  if (!(cooldownMs > 0)) return 0;
  return Math.floor(cooldownMs * rng());
}

export type TimelineMonsterHealSchedule = {
  key: string;
  label: string;
  heal: number;
  cooldownMs: number;
  nextAt: number;
};

/** Build cooldown schedules for monster self-heal abilities (server ability loop). */
export function buildTimelineMonsterHealSchedules(
  abilities: Record<string, MonsterAbilityDef> | undefined,
  rng: () => number = () => 0,
): TimelineMonsterHealSchedule[] {
  if (!abilities) return [];
  const rows: TimelineMonsterHealSchedule[] = [];
  for (const key of MONSTER_SELF_HEAL_KEYS) {
    const def = abilities[key];
    if (!def?.heal || !def.cooldown || def.cooldown <= 0) continue;
    const label = key === "self_healing" ? "Self-healing" : key === "heal" ? "Heal" : "Healing";
    rows.push({
      key: `monster:${key}`,
      label,
      heal: def.heal,
      cooldownMs: def.cooldown,
      nextAt: monsterAbilityFirstProcAtMs(def.cooldown, rng),
    });
  }
  return rows;
}

function targetPoisonedAt(tickState: TimelineTickState, tMs: number): boolean {
  const open = tickState.timelineAuras.open.poisoned;
  return Boolean(open && open.side === "target" && tMs >= open.startMs && tMs < open.endMs);
}

/** Earliest due monster heal time for timeline wake steps. */
export function nextTimelineMonsterHealAt(
  schedules: TimelineMonsterHealSchedule[] | undefined,
): number {
  if (!schedules || schedules.length === 0) return Number.POSITIVE_INFINITY;
  let next = Number.POSITIVE_INFINITY;
  for (const row of schedules) {
    if (row.nextAt < next) next = row.nextAt;
  }
  return next;
}

/**
 * Apply due monster self-heals to remainingHp (capped), matching formulation HPS.
 * Poisoned targets take half heal (server conditions loop).
 * Does not emit cast damage (heals are not player DPS).
 */
export function processDueTimelineMonsterHeals(
  tMs: number,
  tickState: TimelineTickState,
  sched: Pick<CombatTimelineLoopSched, "monsterHealSchedules">,
  totals: { monsterHealTotal: number },
  maxHp: number,
): void {
  const schedules = sched.monsterHealSchedules;
  if (!schedules || schedules.length === 0) return;
  if (!(maxHp > 0) || !Number.isFinite(tickState.remainingHp)) return;

  const poisoned = targetPoisonedAt(tickState, tMs);
  for (const row of schedules) {
    while (tMs >= row.nextAt) {
      let { heal } = row;
      if (poisoned) heal /= 2;
      if (heal > 0) {
        const before = tickState.remainingHp;
        tickState.remainingHp = Math.min(maxHp, tickState.remainingHp + heal);
        const applied = tickState.remainingHp - before;
        if (applied > 0) {
          totals.monsterHealTotal += applied;
          tickState.abilityTotals[row.key] = (tickState.abilityTotals[row.key] ?? 0) + applied;
          applyTimelineAura(
            tickState.timelineAuras,
            row.key,
            row.label,
            "target",
            row.nextAt,
            row.nextAt + Math.min(row.cooldownMs, 500),
          );
        }
      }
      row.nextAt += row.cooldownMs;
    }
  }
}

export type TimelineMonsterDegenSchedule = {
  key: string;
  label: string;
  damage: number;
  cooldownMs: number;
  nextAt: number;
};

/** Build cooldown schedule for monster degen (server fixed 60 self-damage). */
export function buildTimelineMonsterDegenSchedules(
  abilities: Record<string, MonsterAbilityDef> | undefined,
  rng: () => number = () => 0,
): TimelineMonsterDegenSchedule[] {
  if (!abilities?.degen) return [];
  const def = abilities.degen;
  if (!def.cooldown || def.cooldown <= 0) return [];
  return [
    {
      key: "monster:degen",
      label: "Degen",
      damage: SERVER_DEGEN_DAMAGE,
      cooldownMs: def.cooldown,
      nextAt: monsterAbilityFirstProcAtMs(def.cooldown, rng),
    },
  ];
}

/** Earliest due monster degen time for timeline wake steps. */
export function nextTimelineMonsterDegenAt(
  schedules: TimelineMonsterDegenSchedule[] | undefined,
): number {
  if (!schedules || schedules.length === 0) return Number.POSITIVE_INFINITY;
  let next = Number.POSITIVE_INFINITY;
  for (const row of schedules) {
    if (row.nextAt < next) next = row.nextAt;
  }
  return next;
}

/**
 * Apply due monster degen self-damage to remainingHp (helps outgoing TTK).
 * Credits monsterDegenTotal + sustain-facing abilityTotals; does not emit cast DPS.
 */
export function processDueTimelineMonsterDegens(
  tMs: number,
  tickState: TimelineTickState,
  sched: Pick<CombatTimelineLoopSched, "monsterDegenSchedules">,
  totals: { monsterDegenTotal: number },
): void {
  const schedules = sched.monsterDegenSchedules;
  if (!schedules || schedules.length === 0) return;
  if (!Number.isFinite(tickState.remainingHp)) return;

  for (const row of schedules) {
    while (tMs >= row.nextAt) {
      if (row.damage > 0 && tickState.remainingHp > 0) {
        const before = tickState.remainingHp;
        tickState.remainingHp = Math.max(0, tickState.remainingHp - row.damage);
        const applied = before - tickState.remainingHp;
        if (applied > 0) {
          totals.monsterDegenTotal += applied;
          applyTimelineAura(
            tickState.timelineAuras,
            row.key,
            row.label,
            "target",
            row.nextAt,
            row.nextAt + Math.min(row.cooldownMs, 500),
          );
        }
      }
      row.nextAt += row.cooldownMs;
    }
  }
}
