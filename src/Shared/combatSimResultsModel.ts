import type { CombatTimelineLog } from "../gameData/combat/combatTimelineEvents";
import type { DpsBreakdown } from "../gameData/combat/types";

export type ResultsTabId =
  | "damage"
  | "buffs"
  | "debuffs"
  | "casts"
  | "resources"
  | "timeline"
  | "replay"
  | "log";

export const RESULTS_TABS: { id: ResultsTabId; label: string }[] = [
  { id: "damage", label: "Damage" },
  { id: "buffs", label: "Buffs" },
  { id: "debuffs", label: "Debuffs" },
  { id: "casts", label: "Casts" },
  { id: "resources", label: "Resources" },
  { id: "timeline", label: "Timeline" },
  { id: "replay", label: "Replay" },
  { id: "log", label: "Log" },
];

export type DamageRow = {
  key: string;
  label: string;
  dps: number;
  pct: number;
  detail?: string;
  casts?: number | null;
  avgHit?: number | null;
  missPct?: number | null;
};

/** Buff / aura-style ability lines (not direct skill damage). */
const BUFF_KEYS = new Set([
  "combo",
  "stack",
  "fear",
  "skill:invis",
  "charge",
  "power",
  "xpower",
  "marked",
  "attack_share",
  "poisonous",
  "heal_weapon",
  "healed",
]);

function isBuffKey(key: string): boolean {
  if (BUFF_KEYS.has(key)) return true;
  if (key.startsWith("buff:") || key.startsWith("aura:")) return true;
  return false;
}

function isSkillKey(key: string): boolean {
  return key.startsWith("skill:") || key.startsWith("ability-");
}

/** Parse "~13% uptime" / "82.4% uptime" from detail strings. */
export function parseUptimePercent(detail: string | undefined): number | null {
  if (!detail) return null;
  const m = detail.match(/([\d.]+)\s*%\s*uptime/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** Normalize timeline cast keys to Results row keys (`auto`, `skill:cleave`). */
export function normalizeTimelineCastKey(kind: string, key: string): string {
  if (kind === "miss" || kind === "auto" || key === "auto") return "auto";
  if (key.startsWith("skill:")) return key;
  return `skill:${key}`;
}

export type TimelineCastMetrics = {
  key: string;
  label: string;
  /** Attempts including misses. */
  casts: number;
  landed: number;
  misses: number;
  totalDamage: number;
  cpm: number;
  avgHit: number | null;
  missPct: number | null;
};

/**
 * Aggregate one event-sim timeline into per-source cast metrics (WowSims Casts tab).
 */
export function aggregateTimelineCastMetrics(log: CombatTimelineLog): TimelineCastMetrics[] {
  const durationMin = Math.max(log.durationMs, 1) / 60_000;
  const byKey = new Map<
    string,
    { label: string; casts: number; landed: number; misses: number; totalDamage: number }
  >();

  for (const ev of log.casts) {
    const key = normalizeTimelineCastKey(ev.kind, ev.key);
    let row = byKey.get(key);
    if (!row) {
      row = {
        label: key === "auto" ? "Auto attack" : ev.label,
        casts: 0,
        landed: 0,
        misses: 0,
        totalDamage: 0,
      };
      byKey.set(key, row);
    }
    row.casts += 1;
    if (ev.kind === "miss") {
      row.misses += 1;
    } else {
      row.landed += 1;
      row.totalDamage += ev.damage;
      if (ev.label) row.label = key === "auto" ? "Auto attack" : ev.label;
    }
  }

  const rows: TimelineCastMetrics[] = [];
  for (const [key, row] of byKey) {
    rows.push({
      key,
      label: row.label,
      casts: row.casts,
      landed: row.landed,
      misses: row.misses,
      totalDamage: row.totalDamage,
      cpm: row.casts / durationMin,
      avgHit: row.landed > 0 ? row.totalDamage / row.landed : null,
      missPct: row.casts > 0 ? (row.misses / row.casts) * 100 : null,
    });
  }
  rows.sort((a, b) => b.casts - a.casts || a.label.localeCompare(b.label));
  return rows;
}

export type TimelineAuraUptime = {
  key: string;
  label: string;
  side: "player" | "target";
  uptimePct: number;
  activeMs: number;
};

/** Union duration of [start,end) windows clamped to [0, durationMs]. */
export function unionWindowDurationMs(
  windows: { startMs: number; endMs: number }[],
  durationMs: number,
): number {
  if (durationMs <= 0 || windows.length === 0) return 0;
  const clamped = windows
    .map((w) => ({
      startMs: Math.max(0, Math.min(durationMs, w.startMs)),
      endMs: Math.max(0, Math.min(durationMs, w.endMs)),
    }))
    .filter((w) => w.endMs > w.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  if (clamped.length === 0) return 0;

  let active = 0;
  let curStart = clamped[0].startMs;
  let curEnd = clamped[0].endMs;
  for (let i = 1; i < clamped.length; i += 1) {
    const w = clamped[i];
    if (w.startMs <= curEnd) {
      curEnd = Math.max(curEnd, w.endMs);
    } else {
      active += curEnd - curStart;
      curStart = w.startMs;
      curEnd = w.endMs;
    }
  }
  active += curEnd - curStart;
  return active;
}

/**
 * Aggregate timeline aura windows into WowSims-style uptime % (player = buffs, target = debuffs).
 */
export function aggregateTimelineAuraUptime(log: CombatTimelineLog): TimelineAuraUptime[] {
  const durationMs = Math.max(log.durationMs, 1);
  const rows: TimelineAuraUptime[] = [];
  for (const series of log.auras) {
    const activeMs = unionWindowDurationMs(series.windows, durationMs);
    if (activeMs <= 0) continue;
    rows.push({
      key: series.key,
      label: series.label,
      side: series.side,
      activeMs,
      uptimePct: (activeMs / durationMs) * 100,
    });
  }
  rows.sort((a, b) => b.uptimePct - a.uptimePct || a.label.localeCompare(b.label));
  return rows;
}

function castMetricsByKey(breakdown: DpsBreakdown): Map<string, TimelineCastMetrics> {
  const map = new Map<string, TimelineCastMetrics>();
  const log = breakdown.timelineLog;
  if (!log || log.casts.length === 0) return map;
  for (const row of aggregateTimelineCastMetrics(log)) {
    map.set(row.key, row);
  }
  return map;
}

function auraUptimeByKey(
  breakdown: DpsBreakdown,
  side: "player" | "target",
): Map<string, TimelineAuraUptime> {
  const map = new Map<string, TimelineAuraUptime>();
  const log = breakdown.timelineLog;
  if (!log || log.auras.length === 0) return map;
  for (const row of aggregateTimelineAuraUptime(log)) {
    if (row.side !== side) continue;
    map.set(row.key, row);
  }
  return map;
}

/** Prefer timeline-measured uptime when present; else parse detail strings. */
function resolveAuraUptimePct(
  key: string,
  detail: string | undefined,
  timeline: Map<string, TimelineAuraUptime>,
): number | null {
  const fromLog = timeline.get(key);
  if (fromLog) return fromLog.uptimePct;
  return parseUptimePercent(detail);
}

/** Build WowSims-style damage rows sorted by DPS descending. */
export function buildDamageRows(breakdown: DpsBreakdown): DamageRow[] {
  const total = breakdown.totalDps > 0 ? breakdown.totalDps : 1;
  const castMetrics = castMetricsByKey(breakdown);
  const rows: DamageRow[] = [];

  if (breakdown.autoAttackDps > 0) {
    const metrics = castMetrics.get("auto");
    rows.push({
      key: "auto",
      label: "Auto attack",
      dps: breakdown.autoAttackDps,
      pct: (breakdown.autoAttackDps / total) * 100,
      detail: `Hit ${breakdown.hitDamage.toFixed(1)} · mitigation ${(
        breakdown.mitigationMult * 100
      ).toFixed(1)}%`,
      casts: metrics?.casts ?? null,
      avgHit: metrics?.avgHit ?? null,
      missPct: metrics?.missPct ?? null,
    });
  }

  for (const line of breakdown.splashLines ?? []) {
    if (line.dps <= 0) continue;
    rows.push({
      key: line.key,
      label: line.label,
      dps: line.dps,
      pct: (line.dps / total) * 100,
      detail: line.detail,
      casts: null,
      avgHit: null,
      missPct: null,
    });
  }

  for (const line of breakdown.abilityLines ?? []) {
    const isFightModifier = line.key.startsWith("mability:") || line.key.startsWith("monster:");
    if (line.dps <= 0 && !isFightModifier) continue;
    const metrics = castMetrics.get(line.key);
    rows.push({
      key: line.key,
      label: line.label,
      dps: line.dps,
      pct: line.dps > 0 ? (line.dps / total) * 100 : 0,
      detail: line.detail,
      casts: metrics?.casts ?? null,
      avgHit: metrics?.avgHit ?? null,
      missPct: metrics?.missPct ?? null,
    });
  }

  rows.sort((a, b) => b.dps - a.dps);
  return rows;
}

export type AuraRow = {
  key: string;
  label: string;
  detail: string;
  uptimePct: number | null;
  /** DPS attributed when the aura also deals damage (e.g. DoT listed as buff elsewhere). */
  dps: number | null;
};

export function buildBuffRows(breakdown: DpsBreakdown): AuraRow[] {
  const timeline = auraUptimeByKey(breakdown, "player");
  const rows: AuraRow[] = [];
  const seen = new Set<string>();
  for (const line of breakdown.abilityLines ?? []) {
    if (!isBuffKey(line.key) && line.dps > 0) continue;
    if (!isBuffKey(line.key) && line.dps <= 0 && isSkillKey(line.key)) continue;
    if (!isBuffKey(line.key) && line.dps <= 0) {
      // Zero-DPS non-skill lines often are aura / utility notes.
      if (
        !/buff|aura|uptime|active|charge|stack|combo|fear|invis/i.test(
          `${line.key} ${line.label} ${line.detail ?? ""}`,
        )
      ) {
        continue;
      }
    }
    seen.add(line.key);
    rows.push({
      key: line.key,
      label: line.label,
      detail: line.detail ?? "",
      uptimePct: resolveAuraUptimePct(line.key, line.detail, timeline),
      dps: line.dps > 0 ? line.dps : null,
    });
  }
  for (const aura of timeline.values()) {
    if (seen.has(aura.key)) continue;
    rows.push({
      key: aura.key,
      label: aura.label,
      detail: `~${aura.uptimePct.toFixed(1)}% uptime (timeline)`,
      uptimePct: aura.uptimePct,
      dps: null,
    });
  }
  rows.sort((a, b) => (b.uptimePct ?? -1) - (a.uptimePct ?? -1) || a.label.localeCompare(b.label));
  return rows;
}

export function buildDebuffRows(breakdown: DpsBreakdown): AuraRow[] {
  const timeline = auraUptimeByKey(breakdown, "target");
  const rows: AuraRow[] = [];
  const seen = new Set<string>();
  for (const line of breakdown.debuffLines ?? []) {
    seen.add(line.key);
    rows.push({
      key: line.key,
      label: line.label,
      detail: line.detail,
      uptimePct: resolveAuraUptimePct(line.key, line.detail, timeline),
      dps: null,
    });
  }
  for (const aura of timeline.values()) {
    if (seen.has(aura.key)) continue;
    rows.push({
      key: aura.key,
      label: aura.label,
      detail: `~${aura.uptimePct.toFixed(1)}% uptime (timeline)`,
      uptimePct: aura.uptimePct,
      dps: null,
    });
  }
  rows.sort((a, b) => (b.uptimePct ?? -1) - (a.uptimePct ?? -1) || a.label.localeCompare(b.label));
  return rows;
}

export type CastRow = {
  key: string;
  label: string;
  detail: string;
  dps: number | null;
  casts: number | null;
  cpm: number | null;
  avgHit: number | null;
  missPct: number | null;
};

export function buildCastRows(breakdown: DpsBreakdown): CastRow[] {
  const castMetrics = castMetricsByKey(breakdown);
  const dpsByKey = new Map<string, number>();
  if (breakdown.autoAttackDps > 0) dpsByKey.set("auto", breakdown.autoAttackDps);
  for (const line of breakdown.abilityLines ?? []) {
    if (line.dps > 0) dpsByKey.set(line.key, line.dps);
  }

  if (castMetrics.size > 0) {
    const rows: CastRow[] = [];
    for (const metrics of castMetrics.values()) {
      rows.push({
        key: metrics.key,
        label: metrics.label,
        detail:
          metrics.misses > 0
            ? `${metrics.landed} landed · ${metrics.misses} miss`
            : `${metrics.landed} landed`,
        dps: dpsByKey.get(metrics.key) ?? null,
        casts: metrics.casts,
        cpm: metrics.cpm,
        avgHit: metrics.avgHit,
        missPct: metrics.missPct,
      });
    }
    rows.sort((a, b) => (b.casts ?? 0) - (a.casts ?? 0));
    return rows;
  }

  // Formulation / no timeline: list sources without inventing cast counts.
  const rows: CastRow[] = [
    {
      key: "auto",
      label: "Auto attack",
      detail: "Weapon swing / projectile cadence",
      dps: breakdown.autoAttackDps > 0 ? breakdown.autoAttackDps : null,
      casts: null,
      cpm: null,
      avgHit: null,
      missPct: null,
    },
  ];
  for (const line of breakdown.abilityLines ?? []) {
    if (!isSkillKey(line.key) && !line.key.startsWith("throw")) continue;
    rows.push({
      key: line.key,
      label: line.label,
      detail: line.detail ?? "",
      dps: line.dps > 0 ? line.dps : null,
      casts: null,
      cpm: null,
      avgHit: null,
      missPct: null,
    });
  }
  return rows;
}

export type ResourceRow = {
  key: string;
  label: string;
  perSecond: number;
  detail: string;
  kind: "gain" | "drain" | "other" | "pool";
  /** Timeline pool summary (event sim). */
  avg?: number | null;
  min?: number | null;
  max?: number | null;
};

export type TimelineResourceMetrics = {
  key: string;
  label: string;
  max: number;
  avg: number;
  min: number;
  maxSeen: number;
  start: number;
  end: number;
  netChange: number;
};

/**
 * Time-weighted average / min / max for one timeline resource series (WowSims Resources).
 */
export function aggregateTimelineResourceMetrics(
  series: { key: string; label: string; max: number; samples: { tMs: number; value: number }[] },
  durationMs: number,
): TimelineResourceMetrics | null {
  if (series.samples.length === 0) return null;
  const duration = Math.max(durationMs, 1);
  const samples = [...series.samples].sort((a, b) => a.tMs - b.tMs);
  const start = samples[0].value;
  const end = samples[samples.length - 1].value;
  let min = samples[0].value;
  let maxSeen = samples[0].value;
  let area = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const cur = samples[i];
    min = Math.min(min, cur.value);
    maxSeen = Math.max(maxSeen, cur.value);
    const nextT = i + 1 < samples.length ? samples[i + 1].tMs : duration;
    const dt = Math.max(0, Math.min(duration, nextT) - Math.max(0, cur.tMs));
    area += cur.value * dt;
  }
  return {
    key: series.key,
    label: series.label,
    max: series.max,
    avg: area / duration,
    min,
    maxSeen,
    start,
    end,
    netChange: end - start,
  };
}

export function buildResourceRows(breakdown: DpsBreakdown): ResourceRow[] {
  const rows: ResourceRow[] = [];
  const log = breakdown.timelineLog;
  if (log && log.resources.length > 0) {
    for (const series of log.resources) {
      const metrics = aggregateTimelineResourceMetrics(series, log.durationMs);
      if (!metrics) continue;
      const netPerSec = metrics.netChange / Math.max(log.durationMs / 1000, 0.001);
      rows.push({
        key: `pool:${metrics.key}`,
        label: metrics.label,
        perSecond: netPerSec,
        detail: `avg ${metrics.avg.toFixed(0)} · ${metrics.min.toFixed(
          0,
        )}–${metrics.maxSeen.toFixed(0)} / ${metrics.max || "?"} · net ${
          metrics.netChange >= 0 ? "+" : ""
        }${metrics.netChange.toFixed(0)}`,
        kind: "pool",
        avg: metrics.avg,
        min: metrics.min,
        max: metrics.maxSeen,
      });
    }
  }

  for (const line of breakdown.sustainLines ?? []) {
    rows.push({
      key: line.key,
      label: line.label,
      perSecond: line.perSecond,
      detail: line.detail,
      kind: line.perSecond >= 0 ? "gain" : "drain",
      avg: null,
      min: null,
      max: null,
    });
  }
  for (const line of breakdown.riskLines ?? []) {
    const isGold = line.key === "goldsteal" || line.key === "gold";
    rows.push({
      key: line.key,
      label: line.label,
      perSecond: line.perSecond,
      detail: line.detail,
      kind: isGold ? "other" : line.perSecond >= 0 ? "gain" : "drain",
      avg: null,
      min: null,
      max: null,
    });
  }
  return rows;
}

export type LogRow = {
  key: string;
  section: string;
  label: string;
  value: string;
  detail: string;
};

export function buildLogRows(breakdown: DpsBreakdown): LogRow[] {
  const rows: LogRow[] = [];
  rows.push({
    key: "total",
    section: "Summary",
    label: "Total DPS",
    value: breakdown.totalDps.toFixed(1),
    detail: "",
  });
  for (const row of buildDamageRows(breakdown)) {
    rows.push({
      key: `dmg:${row.key}`,
      section: "Damage",
      label: row.label,
      value: row.dps.toFixed(1),
      detail: row.detail ?? "",
    });
  }
  for (const row of buildBuffRows(breakdown)) {
    rows.push({
      key: `buff:${row.key}`,
      section: "Buffs",
      label: row.label,
      value: row.uptimePct != null ? `${row.uptimePct.toFixed(1)}%` : "—",
      detail: row.detail,
    });
  }
  for (const row of buildDebuffRows(breakdown)) {
    rows.push({
      key: `debuff:${row.key}`,
      section: "Debuffs",
      label: row.label,
      value: row.uptimePct != null ? `${row.uptimePct.toFixed(1)}%` : "—",
      detail: row.detail,
    });
  }
  for (const row of buildResourceRows(breakdown)) {
    rows.push({
      key: `res:${row.key}`,
      section: "Resources",
      label: row.label,
      value: `${row.perSecond.toFixed(1)}/s`,
      detail: row.detail,
    });
  }
  for (const fx of breakdown.unsimulatedEffects ?? []) {
    rows.push({
      key: `unsim:${fx.key}`,
      section: "Unsimulated",
      label: fx.label,
      value: "—",
      detail: fx.reason,
    });
  }
  for (const line of breakdown.abilityLines ?? []) {
    if (line.dps > 0) continue;
    if (isBuffKey(line.key)) continue;
    if (isSkillKey(line.key)) continue;
    rows.push({
      key: `note:${line.key}`,
      section: "Notes",
      label: line.label,
      value: "—",
      detail: line.detail ?? "",
    });
  }
  return rows;
}
