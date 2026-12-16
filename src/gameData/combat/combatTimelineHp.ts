import type { TimelineTickState } from "./combatTimelineTickState";
import { pushTimelineResourceSample } from "./combatTimelineEvents";

/** Apply heal (+) or damage (−) to the live player HP pool (capped). */
export function applyPlayerHpDelta(tickState: TimelineTickState, delta: number): void {
  if (!(tickState.playerHpMax > 0) || !Number.isFinite(delta) || delta === 0) return;
  tickState.playerHpRemaining = Math.max(
    0,
    Math.min(tickState.playerHpMax, tickState.playerHpRemaining + delta),
  );
}

/**
 * Server player_rip_logic: first unrecovered lethal stamps deathAtMs.
 * No-op if already ripped, no HP pool, or still alive.
 */
export function markTimelinePlayerDeathIfRipped(
  tickState: TimelineTickState,
  tMs: number,
  assumePlayerInvincible?: boolean,
): void {
  if (assumePlayerInvincible) return;
  if (tickState.deathAtMs != null) return;
  if (!(tickState.playerHpMax > 0)) return;
  if (tickState.playerHpRemaining > 0) return;
  tickState.deathAtMs = tMs;
}

/** Sample target + player HP for Timeline/Replay resource lanes. */
export function sampleTimelineHpPools(
  tickState: TimelineTickState,
  tMs: number,
  minGapMs?: number,
): void {
  if (tickState.timelineTargetHpMax > 0 && Number.isFinite(tickState.remainingHp)) {
    pushTimelineResourceSample(
      tickState.timelineTargetHpSamples,
      tMs,
      tickState.remainingHp,
      minGapMs,
    );
  }
  if (tickState.timelinePlayerHpMax > 0) {
    pushTimelineResourceSample(
      tickState.timelinePlayerHpSamples,
      tMs,
      tickState.playerHpRemaining,
      minGapMs,
    );
  }
}
