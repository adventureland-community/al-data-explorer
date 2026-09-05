import type { CustomGData } from "../../GDataContext";
import { applyBurnProc } from "./conditionModel";
import { applyTimelineAura, pushTimelineEvent } from "./combatTimelineEvents";
import {
  applyTimelineIncomingPlayerHit,
  type TimelineIncomingPlayerHitOpts,
} from "./combatTimelineMshield";
import type { CombatTimelineLoopSched } from "./combatTimelineSimResult";
import type { TimelineTickState } from "./combatTimelineTickState";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { conditionDurationMs } from "./gConditions";
import {
  estimateMonsterAbilityIncoming,
  resolveAbilityHit,
  resolveMonsterAbilityConditionKey,
  type MonsterAbilityDef,
} from "./monsterAbilityIncoming";
import type { CombatEntity } from "./types";
import type { HitTarget } from "./hitModifiers";
import { monsterAbilityFirstProcAtMs } from "./combatTimelineMonsterHeal";

export type TimelineMonsterAbilityHitSchedule = {
  key: string;
  label: string;
  damage: number;
  cooldownMs: number;
  nextAt: number;
  conditionKey?: string;
  conditionDurationMs?: number;
  /** Pre-mitigation attacker for Event Incoming remittigation. */
  remittigateAttacker?: {
    attack: number;
    damage_type: CombatEntity["damage_type"];
    crit?: number;
    critdamage?: number;
  };
};

/** Build cooldown hit schedules from monster abilities (same hits as formulation Incoming). */
export function buildTimelineMonsterAbilityHitSchedules(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  monster: CombatEntity,
  player: HitDamageTarget & Pick<CombatEntity, "hp">,
  rng: () => number = () => 0,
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
    const resolved =
      def != null ? resolveAbilityHit(abilityKey, def, G, monster.damage_type ?? "physical") : null;
    rows.push({
      key: hit.key,
      label: line?.label ?? abilityKey,
      damage: hit.damage,
      cooldownMs: hit.intervalMs,
      nextAt: monsterAbilityFirstProcAtMs(hit.intervalMs, rng),
      conditionKey: conditionKey && condDuration > 0 ? conditionKey : undefined,
      conditionDurationMs: condDuration > 0 ? condDuration : undefined,
      remittigateAttacker:
        resolved != null
          ? {
              attack: resolved.rawDamage,
              damage_type: resolved.damageType,
              crit: monster.crit,
              critdamage: monster.critdamage,
            }
          : undefined,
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
 * Applies burned DoT stacks when the ability condition is burned.
 */
export function processDueTimelineMonsterAbilityHits(
  tMs: number,
  tickState: TimelineTickState,
  sched: Pick<CombatTimelineLoopSched, "monsterAbilityHitSchedules">,
  G: CustomGData,
  opts?: {
    rng?: () => number;
    playerTarget?: HitTarget & { hp?: number };
    /** Event: remittigate ability damage with live armor/res/eva/reflection. */
    livePlayerAt?: (tMs: number) => HitDamageTarget;
    /** Event Outgoing: cursed output / stunned block on ability hits. */
    monsterAttackMultAt?: (tMs: number) => {
      outputMultiplier: number;
      blocksAttacks: boolean;
    };
    mshield?: TimelineIncomingPlayerHitOpts;
  },
): void {
  const schedules = sched.monsterAbilityHitSchedules;
  if (!schedules || schedules.length === 0) return;
  const rng = opts?.rng ?? (() => 0);

  for (const row of schedules) {
    while (tMs >= row.nextAt) {
      const mult = opts?.monsterAttackMultAt?.(row.nextAt);
      let dmg = 0;
      if (!mult?.blocksAttacks) {
        dmg = row.damage;
        if (opts?.livePlayerAt && row.remittigateAttacker) {
          const livePlayer = opts.livePlayerAt(row.nextAt);
          const attacker: CombatEntity = {
            attack: row.remittigateAttacker.attack,
            frequency: 0,
            damage_type: row.remittigateAttacker.damage_type,
            crit: row.remittigateAttacker.crit,
            critdamage: row.remittigateAttacker.critdamage,
          };
          dmg = estimateHitDamage(attacker, livePlayer, { attackerIsPlayer: false }).damage;
        }
        if (mult) dmg *= mult.outputMultiplier;
      }
      if (dmg > 0) {
        applyTimelineIncomingPlayerHit(tickState, dmg, row.nextAt, opts?.mshield);
        pushTimelineEvent(tickState.timelineEvents, {
          tMs: row.nextAt,
          kind: "skill",
          key: row.key,
          label: row.label,
          damage: dmg,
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
      if (row.conditionKey === "burned" && dmg > 0) {
        const playerTarget = opts?.playerTarget ?? {
          hp: tickState.playerHpRemaining,
        };
        tickState.playerBurns = applyBurnProc(
          tickState.playerBurns,
          dmg,
          false,
          { ...playerTarget, hp: tickState.playerHpRemaining },
          G,
          rng,
        );
      }
      row.nextAt += row.cooldownMs;
    }
  }
}
