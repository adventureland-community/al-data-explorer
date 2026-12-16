import type { CustomGData } from "../../GDataContext";
import { applyPlayerHpDelta, markTimelinePlayerDeathIfRipped } from "./combatTimelineHp";
import { applyTimelineAura, pushTimelineEvent } from "./combatTimelineEvents";
import type { TimelineTickState } from "./combatTimelineTickState";
import { mshieldAbsorbHit, paladinMshieldEligible } from "./mshieldModel";
import { trySecondChanceRevive } from "./secondChance";
import type { TotalDpsOptions } from "./totalDpsTypes";

/** Resolve whether Timeline should run mana shield absorbs. */
export function resolveTimelineMshieldActive(G: CustomGData, options?: TotalDpsOptions): boolean {
  if (options?.assumeMshield != null) return options.assumeMshield;
  return Boolean(options?.useSkillRotation && paladinMshieldEligible(G, options?.classKey));
}

export type TimelineIncomingPlayerHitOpts = {
  mshieldActive?: boolean;
  playerLevel?: number;
  G?: CustomGData;
  mpState?: { current: number; max: number };
  /** Gear a.secondchance.attr0 — lethal monster→player revive (server complete_attack). */
  secondChanceAttr0?: number;
  secondChanceLabel?: string;
  rng?: () => number;
  assumePlayerInvincible?: boolean;
};

/**
 * Apply incoming hit damage to player HP, optionally through mana shield (MP drain).
 * On lethal HP, rolls gear secondchance revive (same as Incoming Event).
 * Returns HP damage actually applied (after absorb; before revive restore).
 */
export function applyTimelineIncomingPlayerHit(
  tickState: TimelineTickState,
  rawDamage: number,
  tMs: number,
  opts?: TimelineIncomingPlayerHitOpts,
): number {
  if (tickState.deathAtMs != null) return 0;
  if (opts?.assumePlayerInvincible) return 0;
  if (!(rawDamage > 0)) return 0;
  let hpDamage = rawDamage;
  if (opts?.mshieldActive && opts.mpState && opts.G) {
    const absorbed = mshieldAbsorbHit(rawDamage, opts.mpState.current, opts.playerLevel ?? 80);
    opts.mpState.current = absorbed.mpAfter;
    hpDamage = absorbed.hpDamage;
    if (absorbed.hpAbsorbed > 0) {
      const label = opts.G.conditions?.mshield?.name ?? "Mana Shield";
      applyTimelineAura(tickState.timelineAuras, "mshield", label, "player", tMs, tMs + 400);
    }
  }
  if (hpDamage > 0) {
    applyPlayerHpDelta(tickState, -hpDamage);
  }
  if (
    (tickState.playerHpRemaining ?? 0) <= 0 &&
    (opts?.secondChanceAttr0 ?? 0) > 0 &&
    opts?.rng &&
    trySecondChanceRevive(opts.secondChanceAttr0!, opts.rng)
  ) {
    const maxHp = tickState.playerHpMax || tickState.timelinePlayerHpMax || 0;
    if (maxHp > 0) {
      tickState.playerHpRemaining = maxHp;
      const label = opts.secondChanceLabel ?? "Second Chance";
      pushTimelineEvent(tickState.timelineEvents, {
        tMs,
        kind: "skill",
        key: "secondchance",
        label,
        damage: maxHp,
      });
      applyTimelineAura(tickState.timelineAuras, "secondchance", label, "player", tMs, tMs + 400);
    }
  }
  markTimelinePlayerDeathIfRipped(tickState, tMs);
  return hpDamage;
}
