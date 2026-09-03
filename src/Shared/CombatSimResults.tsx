import { useMemo, useState, type ReactNode } from "react";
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

import type { DpsBreakdown } from "../gameData/combat/types";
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

function MetricsTable({
  headers,
  children,
  empty,
  rowCount,
}: {
  headers: string[];
  children: ReactNode;
  empty: string;
  rowCount: number;
}) {
  if (rowCount <= 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
        {empty}
      </Typography>
    );
  }

  return (
    <Box
      component="table"
      sx={{
        width: "100%",
        borderCollapse: "collapse",
        "& th": {
          textAlign: "left",
          fontSize: "0.7rem",
          color: "text.secondary",
          fontWeight: 600,
          pb: 0.75,
          borderBottom: 1,
          borderColor: "divider",
        },
        "& td": {
          py: 0.75,
          verticalAlign: "top",
          borderBottom: "1px solid",
          borderColor: "divider",
          fontSize: "0.8125rem",
        },
        "& td.num": {
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
          width: "1%",
          pl: 1,
        },
        "& td.accent": { color: "success.light", fontWeight: 600 },
        "& th:nth-of-type(n+2), & td.num": { textAlign: "right" },
      }}
    >
      <thead>
        <tr>
          {headers.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </Box>
  );
}

function AuraTable({
  rows,
  empty,
}: {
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
    <MetricsTable
      headers={["Name", "Uptime", "DPS", "Detail"]}
      empty={empty}
      rowCount={rows.length}
    >
      {rows.map((row) => (
        <tr key={row.key}>
          <td>
            <Typography variant="body2">{row.label}</Typography>
          </td>
          <td className="num">{row.uptimePct != null ? `${row.uptimePct.toFixed(1)}%` : "—"}</td>
          <td className="num accent">{row.dps != null ? row.dps.toFixed(1) : "—"}</td>
          <td>
            <Typography variant="caption" color="text.secondary" title={row.detail || undefined}>
              {row.detail || "—"}
            </Typography>
          </td>
        </tr>
      ))}
    </MetricsTable>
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
  breakdown,
  targetName,
}: {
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
            <MetricsTable
              headers={["Name", "%", "Damage share", "DPS"]}
              empty="No damage sources yet."
              rowCount={damageRows.length}
            >
              {damageRows.map((row) => (
                <tr key={row.key}>
                  <td>
                    <Typography variant="body2">{row.label}</Typography>
                    {row.detail ? (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        title={row.detail}
                      >
                        {row.detail}
                      </Typography>
                    ) : null}
                  </td>
                  <td className="num">{row.pct.toFixed(1)}%</td>
                  <td>
                    <LinearProgress
                      variant="determinate"
                      value={maxDps > 0 ? Math.min(100, (row.dps / maxDps) * 100) : 0}
                      sx={{
                        height: 8,
                        borderRadius: 1,
                        bgcolor: "action.hover",
                        "& .MuiLinearProgress-bar": { bgcolor: "warning.main" },
                      }}
                    />
                  </td>
                  <td className="num accent">{row.dps.toFixed(1)}</td>
                </tr>
              ))}
            </MetricsTable>

            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Damage share
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                Contribution by source. WowSims iteration histograms need many RNG runs (batch event
                sims) — see{" "}
                <Box component="span" sx={{ fontFamily: "monospace", fontSize: "0.7rem" }}>
                  dps_histogram.ts
                </Box>
                .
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
            rows={buffRows}
            empty="No modeled buffs on this loadout yet (combo, stacks, charge, invis, …)."
          />
        )}

        {tab === "debuffs" && (
          <AuraTable
            rows={debuffRows}
            empty="No on-hit debuffs modeled for this gear / rotation."
          />
        )}

        {tab === "casts" && (
          <MetricsTable
            headers={["Name", "Detail", "DPS"]}
            empty="No cast sources."
            rowCount={castRows.length}
          >
            {castRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <Typography variant="body2">{row.label}</Typography>
                </td>
                <td>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    title={row.detail || undefined}
                  >
                    {row.detail || "—"}
                  </Typography>
                </td>
                <td className="num accent">{row.dps != null ? row.dps.toFixed(1) : "—"}</td>
              </tr>
            ))}
          </MetricsTable>
        )}

        {tab === "resources" && (
          <MetricsTable
            headers={["Name", "Per second", "Detail"]}
            empty="No sustain / resource lines (lifesteal, manasteal, potions, …)."
            rowCount={resourceRows.length}
          >
            {resourceRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <Typography variant="body2">{row.label}</Typography>
                </td>
                <td className="num">
                  {row.key === "gold" || row.key === "goldsteal"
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
          </MetricsTable>
        )}

        {tab === "timeline" &&
          (breakdown.timelineLog &&
          (breakdown.timelineLog.casts.length > 0 ||
            breakdown.timelineLog.auras.length > 0 ||
            breakdown.timelineLog.resources.length > 0) ? (
            <CombatSimTimeline log={breakdown.timelineLog} />
          ) : (
            <Placeholder
              title="Timeline"
              body="Switch Mode to Event sim (30s), click Simulate, then open Timeline. You’ll get MP over time, cast markers, and buff/debuff duration bars for that one fight — same shape as WowSims’ rotation chart."
            />
          ))}

        {tab === "replay" &&
          (breakdown.timelineLog &&
          (breakdown.timelineLog.casts.length > 0 ||
            breakdown.timelineLog.auras.length > 0 ||
            breakdown.timelineLog.resources.length > 0) ? (
            <CombatSimReplay log={breakdown.timelineLog} />
          ) : (
            <Placeholder
              title="Replay"
              body="Switch Mode to Event sim (30s), click Simulate, then open Replay. You’ll get a fight HUD: playhead, MP, live buffs/debuffs, and the cast stream from that iteration."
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
            <MetricsTable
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
                    <Typography variant="body2">{row.label}</Typography>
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
            </MetricsTable>
          </Stack>
        )}
      </Box>
    </Box>
  );
}
