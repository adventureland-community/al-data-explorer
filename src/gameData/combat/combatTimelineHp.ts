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
