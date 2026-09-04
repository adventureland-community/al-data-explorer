/** Max cast markers kept per event-sim run. */
export const TIMELINE_EVENT_CAP = 2500;
/** Max MP samples (dense fights stay well under this). */
export const TIMELINE_RESOURCE_SAMPLE_CAP = 1200;

export type CombatTimelineEventKind = "auto" | "skill" | "miss";

export type CombatTimelineEvent = {
  id: number;
  tMs: number;
  kind: CombatTimelineEventKind;
  key: string;
  label: string;
  damage: number;
};

export type TimelineAuraSide = "player" | "target";

export type TimelineAuraWindow = {
  startMs: number;
  endMs: number;
  /** DoT / periodic tick times within the window (optional). */
  ticks: number[];
};

export type TimelineAuraSeries = {
  key: string;
  label: string;
  side: TimelineAuraSide;
  windows: TimelineAuraWindow[];
};

export type TimelineResourceSample = {
  tMs: number;
  value: number;
};

export type TimelineResourceSeries = {
  key: string;
  label: string;
  max: number;
  samples: TimelineResourceSample[];
};

/** Full WowSims-shaped log for one event-sim iteration. */
export type CombatTimelineLog = {
  durationMs: number;
  casts: CombatTimelineEvent[];
  auras: TimelineAuraSeries[];
  resources: TimelineResourceSeries[];
};

type OpenAura = {
  label: string;
  side: TimelineAuraSide;
  startMs: number;
  endMs: number;
  ticks: number[];
};

/** Mutable aura bookkeeping during the event loop. */
export type TimelineAuraBook = {
  open: Record<string, OpenAura>;
  closed: TimelineAuraSeries[];
};

export function createTimelineAuraBook(): TimelineAuraBook {
  return { open: {}, closed: [] };
}

/** Whether an aura key is open at tMs (optional side filter). */
export function timelineAuraActiveAt(
  book: TimelineAuraBook,
  key: string,
  tMs: number,
  side?: TimelineAuraSide,
): boolean {
  const open = book.open[key];
  if (!open) return false;
  if (side != null && open.side !== side) return false;
  return tMs >= open.startMs && tMs < open.endMs;
}

function pushClosedAura(book: TimelineAuraBook, key: string, open: OpenAura): void {
  book.closed.push({
    key,
    label: open.label,
    side: open.side,
    windows: [{ startMs: open.startMs, endMs: open.endMs, ticks: open.ticks }],
  });
}

/**
 * Apply or refresh an aura window. Overlapping/adjacent refreshes merge into one bar
 * (WowSims aura uptime style).
 */
export function applyTimelineAura(
  book: TimelineAuraBook,
  key: string,
  label: string,
  side: TimelineAuraSide,
  tMs: number,
  endMs: number,
): void {
  if (endMs <= tMs) return;
  const existing = book.open[key];
  if (existing && existing.side === side && tMs <= existing.endMs + 1) {
    existing.endMs = Math.max(existing.endMs, endMs);
    existing.label = label;
    return;
  }
  if (existing) {
    pushClosedAura(book, key, existing);
  }
  book.open[key] = { label, side, startMs: tMs, endMs, ticks: [] };
}

/** Close an open aura at tMs (e.g. purify strip). No-op if missing or already ended. */
export function endTimelineAuraAt(
  book: TimelineAuraBook,
  key: string,
  tMs: number,
  side?: TimelineAuraSide,
): void {
  const existing = book.open[key];
  if (!existing) return;
  if (side && existing.side !== side) return;
  if (tMs <= existing.startMs) {
    delete book.open[key];
    return;
  }
  existing.endMs = Math.min(existing.endMs, tMs);
  if (existing.endMs > existing.startMs) {
    pushClosedAura(book, key, existing);
  }
  delete book.open[key];
}

/** Record a periodic tick on an active aura (e.g. burn). */
export function noteTimelineAuraTick(book: TimelineAuraBook, key: string, tMs: number): void {
  const existing = book.open[key];
  if (!existing) return;
  if (existing.ticks.length === 0 || existing.ticks[existing.ticks.length - 1] !== tMs) {
    existing.ticks.push(tMs);
  }
}

export function finalizeTimelineAuras(
  book: TimelineAuraBook,
  durationMs: number,
): TimelineAuraSeries[] {
  for (const [key, open] of Object.entries(book.open)) {
    open.endMs = Math.min(open.endMs, durationMs);
    if (open.endMs > open.startMs) {
      pushClosedAura(book, key, open);
    }
  }
  book.open = {};
  const byKey = new Map<string, TimelineAuraSeries>();
  for (const series of book.closed) {
    const prev = byKey.get(series.key);
    if (!prev) {
      byKey.set(series.key, {
        key: series.key,
        label: series.label,
        side: series.side,
        windows: [...series.windows],
      });
      continue;
    }
    for (const w of series.windows) {
      prev.windows.push(w);
    }
  }
  const out = [...byKey.values()];
  out.sort((a, b) => {
    if (a.side !== b.side) return a.side === "player" ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
  return out;
}

/** Append a cast/miss marker; no-ops once the cap is reached. */
export function pushTimelineEvent(
  events: CombatTimelineEvent[] | undefined,
  event: Omit<CombatTimelineEvent, "id">,
): void {
  if (!events) return;
  if (events.length >= TIMELINE_EVENT_CAP) return;
  events.push({ ...event, id: events.length });
}

/** Sample MP (or other pool) when value changes or enough time has passed. */
export function pushTimelineResourceSample(
  samples: TimelineResourceSample[],
  tMs: number,
  value: number,
  minGapMs = 100,
): void {
  if (samples.length >= TIMELINE_RESOURCE_SAMPLE_CAP) return;
  const last = samples[samples.length - 1];
  if (last && last.value === value && tMs - last.tMs < minGapMs) return;
  samples.push({ tMs, value });
}

export type TimelineCastLane = {
  key: string;
  label: string;
  kind: "cast";
  events: CombatTimelineEvent[];
};

export type TimelineAuraLane = {
  key: string;
  label: string;
  kind: "aura";
  side: TimelineAuraSide;
  windows: TimelineAuraWindow[];
};

export type TimelineResourceLane = {
  key: string;
  label: string;
  kind: "resource";
  max: number;
  samples: TimelineResourceSample[];
};

export type TimelineLane = TimelineCastLane | TimelineAuraLane | TimelineResourceLane;

/** Build ordered lanes for the rotation chart (resources → casts → buffs → debuffs). */
export function buildTimelineLanes(log: CombatTimelineLog): TimelineLane[] {
  const lanes: TimelineLane[] = [];

  for (const res of log.resources) {
    if (res.samples.length === 0) continue;
    lanes.push({
      key: `res:${res.key}`,
      label: res.label,
      kind: "resource",
      max: res.max,
      samples: res.samples,
    });
  }

  const castByKey = new Map<string, TimelineCastLane>();
  for (const ev of log.casts) {
    const laneKey = ev.kind === "miss" ? "auto" : ev.key;
    const laneLabel = ev.kind === "miss" || ev.kind === "auto" ? "Auto attack" : ev.label;
    let lane = castByKey.get(laneKey);
    if (!lane) {
      lane = { key: laneKey, label: laneLabel, kind: "cast", events: [] };
      castByKey.set(laneKey, lane);
    }
    lane.events.push(ev);
  }
  const castLanes = [...castByKey.values()];
  castLanes.sort((a, b) => {
    if (a.key === "auto") return -1;
    if (b.key === "auto") return 1;
    return a.label.localeCompare(b.label);
  });
  for (const lane of castLanes) {
    lanes.push(lane);
  }

  for (const aura of log.auras) {
    if (aura.windows.length === 0) continue;
    lanes.push({
      key: `aura:${aura.side}:${aura.key}`,
      label: aura.label,
      kind: "aura",
      side: aura.side,
      windows: aura.windows,
    });
  }

  return lanes;
}

/** @deprecated Prefer buildTimelineLanes(CombatTimelineLog). */
export function buildTimelineLanesFromCasts(events: CombatTimelineEvent[]): TimelineCastLane[] {
  return buildTimelineLanes({
    durationMs: 0,
    casts: events,
    auras: [],
    resources: [],
  }).filter((l): l is TimelineCastLane => l.kind === "cast");
}

/** Step-hold a resource series at fight time (Replay HUD / playhead). */
export function sampleResourceAt(series: TimelineResourceSeries | undefined, tMs: number): number {
  if (!series || series.samples.length === 0) return 0;
  const { samples } = series;
  if (tMs <= samples[0].tMs) return samples[0].value;
  let prev = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    const next = samples[i];
    if (tMs < next.tMs) {
      // Step hold (server MP only changes on consume/restore events).
      return prev.value;
    }
    prev = next;
  }
  return prev.value;
}

/**
 * Build SVG paths for a WowSims-style resource lane: filled area under a
 * step-held sample polyline. Y grows downward (SVG coords).
 */
export function buildResourceCurvePaths(args: {
  samples: TimelineResourceSample[];
  durationMs: number;
  widthPx: number;
  heightPx: number;
  max: number;
  padBottom?: number;
  padTop?: number;
}): { area: string; line: string } | null {
  const { samples, durationMs, widthPx, heightPx, max } = args;
  if (samples.length === 0 || !(durationMs > 0) || !(widthPx > 0) || !(heightPx > 0)) {
    return null;
  }
  const padBottom = args.padBottom ?? 4;
  const padTop = args.padTop ?? 4;
  const usable = Math.max(1, heightPx - padBottom - padTop);
  const yAt = (value: number) => {
    const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    return padTop + usable * (1 - ratio);
  };
  const xAt = (tMs: number) => (Math.min(durationMs, Math.max(0, tMs)) / durationMs) * widthPx;

  const linePts: string[] = [];
  const first = samples[0];
  linePts.push(`${xAt(0).toFixed(2)},${yAt(first.value).toFixed(2)}`);
  if (first.tMs > 0) {
    linePts.push(`${xAt(first.tMs).toFixed(2)},${yAt(first.value).toFixed(2)}`);
  }
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    const next = samples[i + 1];
    linePts.push(`${xAt(sample.tMs).toFixed(2)},${yAt(sample.value).toFixed(2)}`);
    if (next) {
      linePts.push(`${xAt(next.tMs).toFixed(2)},${yAt(sample.value).toFixed(2)}`);
    } else {
      linePts.push(`${xAt(durationMs).toFixed(2)},${yAt(sample.value).toFixed(2)}`);
    }
  }
  const baseline = heightPx - padBottom;
  const line = `M ${linePts.join(" L ")}`;
  const area = `${line} L ${widthPx.toFixed(2)} ${baseline.toFixed(2)} L 0 ${baseline.toFixed(
    2,
  )} Z`;
  return { area, line };
}

export function aurasActiveAt(log: CombatTimelineLog, tMs: number): TimelineAuraSeries[] {
  const out: TimelineAuraSeries[] = [];
  for (const aura of log.auras) {
    let active = false;
    for (const w of aura.windows) {
      if (tMs >= w.startMs && tMs < w.endMs) {
        active = true;
        break;
      }
    }
    if (active) out.push(aura);
  }
  return out;
}

export function lastCastAtOrBefore(
  log: CombatTimelineLog,
  tMs: number,
): CombatTimelineEvent | null {
  let last: CombatTimelineEvent | null = null;
  for (const cast of log.casts) {
    if (cast.tMs > tMs) break;
    last = cast;
  }
  return last;
}

export function recentCastsAt(
  log: CombatTimelineLog,
  tMs: number,
  lookbackMs: number,
): CombatTimelineEvent[] {
  const start = tMs - lookbackMs;
  const out: CombatTimelineEvent[] = [];
  for (const cast of log.casts) {
    if (cast.tMs > tMs) break;
    if (cast.tMs >= start) out.push(cast);
  }
  return out;
}

/**
 * Casts that store a non-HP-damage amount in `damage` (heals, potions, goldsteal).
 * Excluded from damageDealtUpTo so Replay DPS stays honest.
 */
export function isTimelineNonDamageCast(key: string): boolean {
  if (key === "goldsteal" || key === "lifesteal" || key === "manasteal") return true;
  if (key === "secondchance" || key === "sugarrush") return true;
  if (key === "selfheal" || key === "partyheal") return true;
  if (key.startsWith("potion:")) return true;
  if (key === "hp" || key.startsWith("skill:selfheal") || key.startsWith("skill:partyheal")) {
    return true;
  }
  return false;
}

export function damageDealtUpTo(log: CombatTimelineLog, tMs: number): number {
  let sum = 0;
  for (const cast of log.casts) {
    if (cast.tMs > tMs) break;
    if (isTimelineNonDamageCast(cast.key)) continue;
    sum += cast.damage;
  }
  return sum;
}

/**
 * Map a click on the timeline track (excluding the label column) to fight time.
 * `trackLeft`/`trackWidth` are the track element's bounding rect in the same
 * coordinate space as `clientX`.
 */
export function timelineSeekMsFromClick(
  clientX: number,
  trackLeft: number,
  trackWidth: number,
  durationMs: number,
): number {
  if (!(durationMs > 0) || !(trackWidth > 0)) return 0;
  const ratio = Math.min(1, Math.max(0, (clientX - trackLeft) / trackWidth));
  return ratio * durationMs;
}
