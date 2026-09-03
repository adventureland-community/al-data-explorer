import { useMemo, useState } from "react";
import {
  Box,
  LinearProgress,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
  Divider,
} from "@mui/material";

import type { CustomGData } from "../GDataContext";
import type { DpsBreakdown } from "../gameData/combat/types";
import { resolveResultsRowSkin } from "../gameData/combat/combatSimSettingsSkins";
import { SkinImage } from "../ItemImage";
import { CombatSimMetricsTable } from "./CombatSimMetricsTable";
import { CombatSimReplay } from "./CombatSimReplay";
import { CombatSimTimeline } from "./CombatSimTimeline";
import {
  RESULTS_TABS,
  type ResultsTabId,
  buildBuffRows,
  buildCastRows,
  buildDamageRows,
  buildDebuffRows,
  buildLogRows,
  buildResourceRows,
} from "./combatSimResultsModel";

function ResultsRowLabel({
  G,
  rowKey,
  label,
  detail,
}: {
  G: CustomGData;
  rowKey: string;
  label: string;
  detail?: string;
}) {
  const skin = resolveResultsRowSkin(G, rowKey);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
      {skin ? (
        <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
          <SkinImage skin={skin} size={28} alt="" />
        </Box>
      ) : null}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2">{label}</Typography>
        {detail ? (
          <Typography
            variant="caption"
            color="text.secondary"
            display="block"
            title={detail}
            noWrap
          >
            {detail}
          </Typography>
        ) : null}
      </Box>
    </Box>
  );
}

function AuraTable({
  G,
  rows,
  empty,
}: {
  G: CustomGData;
  rows: {
    key: string;
    label: string;
    detail: string;
    uptimePct: number | null;
    dps: number | null;
  }[];
  empty: string;
}) {
  return (
    <CombatSimMetricsTable
      headers={["Name", "Uptime", "", "DPS", "Detail"]}
      empty={empty}
      rowCount={rows.length}
    >
      {rows.map((row) => (
        <tr key={row.key}>
          <td>
            <ResultsRowLabel G={G} rowKey={row.key} label={row.label} />
          </td>
          <td className="num">{row.uptimePct != null ? `${row.uptimePct.toFixed(1)}%` : "—"}</td>
          <td style={{ minWidth: 72, width: "18%" }}>
            {row.uptimePct != null ? (
              <LinearProgress
                variant="determinate"
                value={Math.max(0, Math.min(100, row.uptimePct))}
                sx={{
                  height: 8,
                  borderRadius: 1,
                  bgcolor: "action.hover",
                  "& .MuiLinearProgress-bar": { bgcolor: "info.main" },
                }}
              />
            ) : (
              <Typography variant="caption" color="text.disabled">
                —
              </Typography>
            )}
          </td>
          <td className="num accent">{row.dps != null ? row.dps.toFixed(1) : "—"}</td>
          <td>
            <Typography variant="caption" color="text.secondary" title={row.detail || undefined}>
              {row.detail || "—"}
            </Typography>
          </td>
        </tr>
      ))}
    </CombatSimMetricsTable>
  );
}

function Placeholder({ title, body }: { title: string; body: string }) {
  return (
    <Box
      sx={{
        py: 3,
        px: 2,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        bgcolor: "action.hover",
      }}
    >
      <Typography variant="subtitle2" gutterBottom>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {body}
      </Typography>
    </Box>
  );
}

/**
 * WowSims-style Results sub-tabs for the combat sim.
 * Layout inspired by mop detailed_results:
 * https://github.com/wowsims/mop/tree/master/ui/core/components/detailed_results
 */
export function CombatSimResults({
  G,
  breakdown,
  targetName,
}: {
  G: CustomGData;
  breakdown: DpsBreakdown;
  targetName: string;
}) {
  const [tab, setTab] = useState<ResultsTabId>("damage");
  const [logFilter, setLogFilter] = useState("");

  const damageRows = useMemo(() => buildDamageRows(breakdown), [breakdown]);
  const buffRows = useMemo(() => buildBuffRows(breakdown), [breakdown]);
  const debuffRows = useMemo(() => buildDebuffRows(breakdown), [breakdown]);
  const castRows = useMemo(() => buildCastRows(breakdown), [breakdown]);
  const resourceRows = useMemo(() => buildResourceRows(breakdown), [breakdown]);
  const logRows = useMemo(() => buildLogRows(breakdown), [breakdown]);

  const filteredLog = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    if (!q) return logRows;
    return logRows.filter((row) =>
      `${row.section} ${row.label} ${row.value} ${row.detail}`.toLowerCase().includes(q),
    );
  }, [logRows, logFilter]);

  const maxDps = damageRows[0]?.dps ?? breakdown.totalDps;

  return (
    <Box sx={{ mt: 1 }}>
      <Box sx={{ textAlign: "center", py: 1 }}>
        <Typography
          variant="h4"
          component="div"
          sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}
        >
          {breakdown.totalDps.toFixed(1)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          TOTAL DPS vs {targetName}
        </Typography>
        {(breakdown.secondsToKill != null || breakdown.hitsToKill != null) && (
          <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.25 }}>
            {breakdown.secondsToKill != null ? `TTK ${breakdown.secondsToKill.toFixed(1)}s` : null}
            {breakdown.secondsToKill != null && breakdown.hitsToKill != null ? " · " : null}
            {breakdown.hitsToKill != null ? `${breakdown.hitsToKill} hits` : null}
          </Typography>
        )}
      </Box>

      <Tabs
        value={tab}
        onChange={(_, v: ResultsTabId) => setTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        sx={{
          minHeight: 34,
          borderBottom: 1,
          borderColor: "divider",
          "& .MuiTab-root": { minHeight: 34, py: 0.5, px: 1.25, fontSize: "0.75rem" },
        }}
      >
        {RESULTS_TABS.map((t) => (
          <Tab key={t.id} value={t.id} label={t.label} />
        ))}
      </Tabs>

      <Box sx={{ pt: 1.25 }}>
        {tab === "damage" && (
          <Stack spacing={1.5}>
            <CombatSimMetricsTable
              headers={["Name", "%", "Casts", "Avg Hit", "Miss%", "DPS"]}
              empty="No damage sources yet."
              rowCount={damageRows.length}
            >
              {damageRows.map((row) => (
                <tr key={row.key}>
                  <td>
                    <ResultsRowLabel G={G} rowKey={row.key} label={row.label} detail={row.detail} />
                  </td>
                  <td className="num">{row.pct.toFixed(1)}%</td>
                  <td className="num">{row.casts != null ? String(row.casts) : "—"}</td>
                  <td className="num">{row.avgHit != null ? row.avgHit.toFixed(1) : "—"}</td>
                  <td className="num">
                    {row.missPct != null && row.missPct > 0 ? `${row.missPct.toFixed(1)}%` : "—"}
                  </td>
                  <td className="num accent">{row.dps.toFixed(1)}</td>
                </tr>
              ))}
            </CombatSimMetricsTable>

            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Damage share
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                Relative contribution by source for this estimate (tallest bar = highest DPS).
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: 0.5,
                  height: 96,
                  px: 0.5,
                  border: 1,
                  borderColor: "divider",
                  borderRadius: 1,
                  bgcolor: "background.paper",
                }}
              >
                {damageRows.map((row, i) => {
                  const h = maxDps > 0 ? (row.dps / maxDps) * 100 : 0;
                  const inBand = row.pct >= 5 && row.pct <= 60;
                  return (
                    <Box
                      key={row.key}
                      title={`${row.label}: ${row.dps.toFixed(1)} (${row.pct.toFixed(1)}%)`}
                      sx={{
                        flex: 1,
                        minWidth: 6,
                        height: `${Math.max(4, h)}%`,
                        bgcolor: inBand ? "primary.main" : "error.light",
                        opacity: 0.85 - (i % 3) * 0.08,
                        borderRadius: "2px 2px 0 0",
                      }}
                    />
                  );
                })}
              </Box>
            </Box>

            <Divider />
            <Typography variant="caption" color="text.secondary">
              Hit {breakdown.hitDamage.toFixed(1)} · Mitigation{" "}
              {(breakdown.mitigationMult * 100).toFixed(1)}%
              {breakdown.simDurationMs != null
                ? ` · Event ${breakdown.simIterations ?? 0} hits / ${(
                    breakdown.simDurationMs / 1000
                  ).toFixed(0)}s`
                : ""}
            </Typography>
          </Stack>
        )}

        {tab === "buffs" && (
          <AuraTable
            G={G}
            rows={buffRows}
            empty="No modeled buffs on this loadout yet (combo, stacks, charge, invis, …)."
          />
        )}

        {tab === "debuffs" && (
          <AuraTable
            G={G}
            rows={debuffRows}
            empty="No on-hit debuffs modeled for this gear / rotation."
          />
        )}

        {tab === "casts" && (
          <CombatSimMetricsTable
            headers={["Name", "Casts", "CPM", "Avg Hit", "Miss%", "DPS"]}
            empty="No cast sources."
            rowCount={castRows.length}
          >
            {castRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <ResultsRowLabel
                    G={G}
                    rowKey={row.key}
                    label={row.label}
                    detail={row.detail || undefined}
                  />
                </td>
                <td className="num">{row.casts != null ? String(row.casts) : "—"}</td>
                <td className="num">{row.cpm != null ? row.cpm.toFixed(1) : "—"}</td>
                <td className="num">{row.avgHit != null ? row.avgHit.toFixed(1) : "—"}</td>
                <td className="num">
                  {row.missPct != null && row.missPct > 0 ? `${row.missPct.toFixed(1)}%` : "—"}
                </td>
                <td className="num accent">{row.dps != null ? row.dps.toFixed(1) : "—"}</td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {tab === "resources" && (
          <CombatSimMetricsTable
            headers={["Name", "Avg", "Min", "Max", "Per second", "Detail"]}
            empty="No sustain / resource lines (lifesteal, manasteal, potions, …)."
            rowCount={resourceRows.length}
          >
            {resourceRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <ResultsRowLabel G={G} rowKey={row.key} label={row.label} />
                </td>
                <td className="num">{row.avg != null ? row.avg.toFixed(0) : "—"}</td>
                <td className="num">{row.min != null ? row.min.toFixed(0) : "—"}</td>
                <td className="num">{row.max != null ? row.max.toFixed(0) : "—"}</td>
                <td className="num">
                  {row.kind === "pool"
                    ? `${row.perSecond >= 0 ? "+" : ""}${row.perSecond.toFixed(1)}/s`
                    : row.key === "gold" || row.key === "goldsteal"
                    ? `${row.perSecond.toFixed(1)} gold/s`
                    : `${row.perSecond.toFixed(1)}/s`}
                </td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={row.detail}>
                    {row.detail}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {tab === "timeline" &&
          (breakdown.timelineLog &&
          (breakdown.timelineLog.casts.length > 0 ||
            breakdown.timelineLog.auras.length > 0 ||
            breakdown.timelineLog.resources.length > 0) ? (
            <CombatSimTimeline G={G} log={breakdown.timelineLog} />
          ) : (
            <Placeholder
              title="Timeline needs an event sim"
              body="Set Mode to Event sim and click Simulate. This tab shows MP over time, cast markers, and buff/debuff duration bars for that fight."
            />
          ))}

        {tab === "replay" &&
          (breakdown.timelineLog &&
          (breakdown.timelineLog.casts.length > 0 ||
            breakdown.timelineLog.auras.length > 0 ||
            breakdown.timelineLog.resources.length > 0) ? (
            <CombatSimReplay G={G} log={breakdown.timelineLog} />
          ) : (
            <Placeholder
              title="Replay needs an event sim"
              body="Set Mode to Event sim and click Simulate. Replay is a fight HUD: playhead, MP, live buffs/debuffs, and the cast stream from that iteration."
            />
          ))}

        {tab === "log" && (
          <Stack spacing={1}>
            <TextField
              size="small"
              label="Filter"
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              fullWidth
            />
            <CombatSimMetricsTable
              headers={["Section", "Name", "Value", "Detail"]}
              empty="No log rows match the filter."
              rowCount={filteredLog.length}
            >
              {filteredLog.map((row) => (
                <tr key={row.key}>
                  <td>
                    <Typography variant="caption" color="text.secondary">
                      {row.section}
                    </Typography>
                  </td>
                  <td>
                    <ResultsRowLabel G={G} rowKey={row.key} label={row.label} />
                  </td>
                  <td className="num">{row.value}</td>
                  <td>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      title={row.detail || undefined}
                    >
                      {row.detail || "—"}
                    </Typography>
                  </td>
                </tr>
              ))}
            </CombatSimMetricsTable>
          </Stack>
        )}
      </Box>
    </Box>
  );
}
