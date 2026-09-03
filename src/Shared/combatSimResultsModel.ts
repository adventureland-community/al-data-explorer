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

function castMetricsByKey(breakdown: DpsBreakdown): Map<string, TimelineCastMetrics> {
  const map = new Map<string, TimelineCastMetrics>();
  const log = breakdown.timelineLog;
  if (!log || log.casts.length === 0) return map;
  for (const row of aggregateTimelineCastMetrics(log)) {
    map.set(row.key, row);
  }
  return map;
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
  const rows: AuraRow[] = [];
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
    rows.push({
      key: line.key,
      label: line.label,
      detail: line.detail ?? "",
      uptimePct: parseUptimePercent(line.detail),
      dps: line.dps > 0 ? line.dps : null,
    });
  }
  return rows;
}

export function buildDebuffRows(breakdown: DpsBreakdown): AuraRow[] {
  return (breakdown.debuffLines ?? []).map((line) => ({
    key: line.key,
    label: line.label,
    detail: line.detail,
    uptimePct: parseUptimePercent(line.detail),
    dps: null,
  }));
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
  kind: "gain" | "drain" | "other";
};

export function buildResourceRows(breakdown: DpsBreakdown): ResourceRow[] {
  const rows: ResourceRow[] = [];
  for (const line of breakdown.sustainLines ?? []) {
    rows.push({
      key: line.key,
      label: line.label,
      perSecond: line.perSecond,
      detail: line.detail,
      kind: line.perSecond >= 0 ? "gain" : "drain",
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
