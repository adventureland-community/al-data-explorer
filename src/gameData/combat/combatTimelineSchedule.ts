/** Time step for event timelines — shrinks below 50ms when the next event is sooner. */
export function timelineStepMs(t: number, durationMs: number, nextEventAt: number): number {
  const remaining = durationMs - t;
  if (remaining <= 0) return 0;
  if (nextEventAt <= t) return Math.min(50, remaining);
  return Math.min(50, remaining, nextEventAt - t);
}

/** Schedule the next auto-attack after a hit at attackT. */
export function nextAutoAttackAt(attackT: number, freq: number): number {
  if (freq <= 0) return attackT + 50;
  return attackT + 1000 / freq;
}
