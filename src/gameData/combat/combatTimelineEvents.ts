/** Max events kept per event-sim run (30s fights stay well under this). */
export const TIMELINE_EVENT_CAP = 2500;

export type CombatTimelineEventKind = "auto" | "skill" | "miss";

export type CombatTimelineEvent = {
  id: number;
  tMs: number;
  kind: CombatTimelineEventKind;
  key: string;
  label: string;
  damage: number;
};

/** Append a timeline marker; no-ops once the cap is reached. */
export function pushTimelineEvent(
  events: CombatTimelineEvent[] | undefined,
  event: Omit<CombatTimelineEvent, "id">,
): void {
  if (!events) return;
  if (events.length >= TIMELINE_EVENT_CAP) return;
  events.push({ ...event, id: events.length });
}

export type TimelineLane = {
  key: string;
  label: string;
  events: CombatTimelineEvent[];
};

/** Group events into Gantt rows (auto / miss share a lane; skills by key). */
export function buildTimelineLanes(events: CombatTimelineEvent[]): TimelineLane[] {
  const byKey = new Map<string, TimelineLane>();
  for (const ev of events) {
    const laneKey = ev.kind === "miss" ? "auto" : ev.key;
    const laneLabel = ev.kind === "miss" ? "Auto attack" : ev.label;
    let lane = byKey.get(laneKey);
    if (!lane) {
      lane = { key: laneKey, label: laneLabel, events: [] };
      byKey.set(laneKey, lane);
    }
    lane.events.push(ev);
  }
  const lanes = [...byKey.values()];
  lanes.sort((a, b) => {
    if (a.key === "auto") return -1;
    if (b.key === "auto") return 1;
    return a.label.localeCompare(b.label);
  });
  return lanes;
}
