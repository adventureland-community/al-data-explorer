import { useMemo, useState } from "react";
import {
  Box,
  Chip,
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
  FIGHT_LOG_ROW_CAP,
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
  const [logSection, setLogSection] = useState<"all" | "Cast" | "Miss" | "Aura">("all");

  const damageRows = useMemo(() => buildDamageRows(breakdown), [breakdown]);
  const buffRows = useMemo(() => buildBuffRows(breakdown), [breakdown]);
  const debuffRows = useMemo(() => buildDebuffRows(breakdown), [breakdown]);
  const castRows = useMemo(() => buildCastRows(breakdown), [breakdown]);
  const resourceRows = useMemo(() => buildResourceRows(breakdown), [breakdown]);
  const logRows = useMemo(() => buildLogRows(breakdown), [breakdown]);
  const fightLogMode = logRows.some((row) => row.tMs != null);

  const filteredLog = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    return logRows.filter((row) => {
      if (fightLogMode && logSection !== "all" && row.section !== logSection) return false;
      if (!q) return true;
      return `${row.time} ${row.section} ${row.label} ${row.value} ${row.detail}`
        .toLowerCase()
        .includes(q);
    });
  }, [logRows, logFilter, logSection, fightLogMode]);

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
        {(breakdown.secondsToKill != null ||
          breakdown.hitsToKill != null ||
          breakdown.secondsToDeath != null) && (
          <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.25 }}>
            {breakdown.secondsToKill != null
              ? `${
                  breakdown.simDurationMs != null ? "Est. " : ""
                }TTK ${breakdown.secondsToKill.toFixed(1)}s`
              : null}
            {breakdown.secondsToKill != null && breakdown.hitsToKill != null ? " · " : null}
            {breakdown.hitsToKill != null ? `${breakdown.hitsToKill} hits` : null}
            {breakdown.secondsToDeath != null
              ? `${
                  breakdown.secondsToKill != null || breakdown.hitsToKill != null ? " · " : ""
                }TTD ${breakdown.secondsToDeath.toFixed(1)}s`
              : null}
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
                Relative contribution by source (bar length = DPS share of the top line).
              </Typography>
              <Stack spacing={0.75}>
                {damageRows.map((row) => {
                  const widthPct = maxDps > 0 ? (row.dps / maxDps) * 100 : 0;
                  return (
                    <Box
                      key={row.key}
                      sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}
                    >
                      <Box sx={{ width: 140, flexShrink: 0, minWidth: 0 }}>
                        <ResultsRowLabel G={G} rowKey={row.key} label={row.label} />
                      </Box>
                      <Box
                        sx={{
                          flex: 1,
                          minWidth: 0,
                          height: 10,
                          borderRadius: 1,
                          bgcolor: "action.hover",
                          overflow: "hidden",
                        }}
                      >
                        <Box
                          sx={{
                            width: `${Math.max(2, widthPct)}%`,
                            height: "100%",
                            bgcolor: "primary.main",
                            opacity: 0.85,
                          }}
                        />
                      </Box>
                      <Typography
                        variant="caption"
                        sx={{
                          width: 72,
                          textAlign: "right",
                          fontVariantNumeric: "tabular-nums",
                          flexShrink: 0,
                        }}
                      >
                        {row.pct.toFixed(1)}%
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          width: 64,
                          textAlign: "right",
                          fontVariantNumeric: "tabular-nums",
                          flexShrink: 0,
                        }}
                      >
                        {row.dps.toFixed(1)}
                      </Typography>
                    </Box>
                  );
                })}
              </Stack>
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
              body="Event sim is the default Mode — open Results after the fight finishes computing. This tab shows MP over time, cast markers, and buff/debuff duration bars."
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
              body="Event sim is the default Mode — open Results after the fight finishes computing. Replay is a fight HUD: playhead, Hero/Target HP, live buffs/debuffs, and the cast stream."
            />
          ))}

        {tab === "log" && (
          <Stack spacing={1}>
            {!fightLogMode ? (
              <Typography variant="caption" color="text.secondary">
                Formulation mode shows a sectioned summary. Set Mode to Event sim for a
                chronological fight log (casts, misses, aura apply/expire/ticks).
              </Typography>
            ) : (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", gap: 0.75 }}>
                {(
                  [
                    ["all", "All"],
                    ["Cast", "Casts"],
                    ["Miss", "Misses"],
                    ["Aura", "Auras"],
                  ] as const
                ).map(([id, label]) => (
                  <Chip
                    key={id}
                    size="small"
                    label={label}
                    color={logSection === id ? "primary" : "default"}
                    variant={logSection === id ? "filled" : "outlined"}
                    onClick={() => setLogSection(id)}
                  />
                ))}
                {logRows.length >= FIGHT_LOG_ROW_CAP ? (
                  <Typography variant="caption" color="text.secondary" sx={{ alignSelf: "center" }}>
                    Showing first {FIGHT_LOG_ROW_CAP.toLocaleString()} events
                  </Typography>
                ) : null}
              </Stack>
            )}
            <TextField
              size="small"
              label="Filter"
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              fullWidth
            />
            <CombatSimMetricsTable
              headers={
                fightLogMode
                  ? ["Time", "Type", "Name", "Value", "Detail"]
                  : ["Section", "Name", "Value", "Detail"]
              }
              empty={
                fightLogMode ? "No fight events match the filter." : "No log rows match the filter."
              }
              rowCount={filteredLog.length}
            >
              {filteredLog.map((row) => (
                <tr key={row.key}>
                  {fightLogMode ? (
                    <td>
                      <Typography
                        variant="caption"
                        sx={{ fontVariantNumeric: "tabular-nums" }}
                        color="text.secondary"
                      >
                        {row.time}
                      </Typography>
                    </td>
                  ) : null}
                  <td>
                    <Typography variant="caption" color="text.secondary">
                      {row.section}
                    </Typography>
                  </td>
                  <td>
                    <ResultsRowLabel G={G} rowKey={row.sourceKey} label={row.label} />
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
