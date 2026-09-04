import { Box, Chip, Stack, Tab, Tabs, TextField, Typography } from "@mui/material";
import { useMemo, useState } from "react";

import type { IncomingDpsBreakdown } from "../gameData/combat/estimateIncomingDps";
import { gConditionSkin, resolveResultsRowSkin } from "../gameData/combat/combatSimSettingsSkins";
import type { CustomGData } from "../GDataContext";
import { SkinImage } from "../ItemImage";
import { CombatSimIconToggle, CombatSimSkinOrGlyph } from "./CombatSimIconToggle";
import { CombatSimMetricsTable } from "./CombatSimMetricsTable";
import { CombatSimReplay } from "./CombatSimReplay";
import { CombatSimTimeline } from "./CombatSimTimeline";
import { buildFightLogFromTimeline, FIGHT_LOG_ROW_CAP, type LogRow } from "./combatSimResultsModel";

type IncomingTabId =
  | "damage"
  | "defense"
  | "debuffs"
  | "sustain"
  | "risk"
  | "timeline"
  | "replay"
  | "log"
  | "skipped";

const INCOMING_TABS: { id: IncomingTabId; label: string }[] = [
  { id: "damage", label: "Damage" },
  { id: "defense", label: "Defense" },
  { id: "debuffs", label: "Debuffs" },
  { id: "sustain", label: "Sustain" },
  { id: "risk", label: "Risk" },
  { id: "timeline", label: "Timeline" },
  { id: "replay", label: "Replay" },
  { id: "log", label: "Log" },
];

type DamageRow = {
  key: string;
  label: string;
  dps: number;
  detail?: string;
};

function IncomingRowLabel({
  G,
  rowKey,
  label,
}: {
  G?: CustomGData;
  rowKey: string;
  label: string;
}) {
  const skin = G ? resolveResultsRowSkin(G, rowKey) : undefined;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
      {skin ? (
        <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
          <SkinImage skin={skin} size={28} alt="" />
        </Box>
      ) : null}
      <Typography variant="body2" noWrap title={label}>
        {label}
      </Typography>
    </Box>
  );
}

function Placeholder({ title, body }: { title: string; body: string }) {
  return (
    <Box sx={{ py: 2, px: 0.5 }}>
      <Typography variant="subtitle2" gutterBottom>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {body}
      </Typography>
    </Box>
  );
}

function hasTimelineContent(log: IncomingDpsBreakdown["timelineLog"]): boolean {
  return Boolean(log && (log.casts.length > 0 || log.auras.length > 0 || log.resources.length > 0));
}

/**
 * Incoming fight readout — WowSims-shaped tabs matching Results density:
 * Damage, Defense, Debuffs, Sustain, Risk, Timeline, Replay, Log.
 */
export function CombatSimIncoming({
  G,
  incoming,
  playerHp,
  monsterName,
  manaShield,
}: {
  G?: CustomGData;
  incoming: IncomingDpsBreakdown;
  playerHp: number;
  monsterName: string;
  manaShield: {
    checked: boolean;
    auto: boolean;
    onChange: (value: boolean) => void;
  };
}) {
  const skipped = incoming.unsimulatedEffects ?? [];
  const tabs = useMemo(() => {
    const base = [...INCOMING_TABS];
    if (skipped.length > 0) base.push({ id: "skipped", label: "Not modeled" });
    return base;
  }, [skipped.length]);

  const [tab, setTab] = useState<IncomingTabId>("damage");
  const activeTab = tabs.some((t) => t.id === tab) ? tab : "damage";
  const [logFilter, setLogFilter] = useState("");
  const [logSection, setLogSection] = useState<"all" | "Cast" | "Miss" | "Aura">("all");

  const timelineReady = hasTimelineContent(incoming.timelineLog);
  const fightLogRows = useMemo((): LogRow[] => {
    if (!incoming.timelineLog || !timelineReady) return [];
    return buildFightLogFromTimeline(incoming.timelineLog);
  }, [incoming.timelineLog, timelineReady]);

  const filteredLogRows = useMemo(() => {
    const q = logFilter.trim().toLowerCase();
    return fightLogRows.filter((row) => {
      if (logSection !== "all" && row.section !== logSection) return false;
      if (!q) return true;
      return (
        row.label.toLowerCase().includes(q) ||
        row.detail.toLowerCase().includes(q) ||
        row.value.toLowerCase().includes(q) ||
        row.section.toLowerCase().includes(q)
      );
    });
  }, [fightLogRows, logFilter, logSection]);

  const damageRows = useMemo((): DamageRow[] => {
    const rows: DamageRow[] = [];
    if (incoming.autoAttackDps > 0) {
      rows.push({
        key: "auto",
        label: "Auto attack",
        dps: incoming.autoAttackDps,
        detail: `~${incoming.hitDamage.toFixed(1)} hit`,
      });
    }
    for (const line of incoming.abilityLines ?? []) {
      if (line.dps <= 0) continue;
      rows.push({
        key: line.key,
        label: line.label,
        dps: line.dps,
        detail: line.detail,
      });
    }
    rows.sort((a, b) => b.dps - a.dps);
    return rows;
  }, [incoming]);

  const maxDps = damageRows[0]?.dps ?? incoming.totalDps;

  const defenseRows: { key: string; label: string; value: string; detail?: string }[] = [
    { key: "hit", label: "Hit damage", value: incoming.hitDamage.toFixed(1) },
    { key: "hp", label: "Your HP", value: String(Math.round(playerHp)) },
  ];
  if (incoming.evasionFactor < 1) {
    defenseRows.push({
      key: "eva",
      label: "Your evasion",
      value: `${((1 - incoming.evasionFactor) * 100).toFixed(0)}%`,
      detail: "Physical attacks only",
    });
  }
  if (incoming.reflectionFactor < 1) {
    defenseRows.push({
      key: "refl",
      label: "Reflection",
      value: `${((1 - incoming.reflectionFactor) * 100).toFixed(0)}% blocked`,
      detail: "Magical attacks only",
    });
  }
  if (incoming.hitsToKill != null) {
    defenseRows.push({
      key: "htk",
      label: "Hits until defeat",
      value: String(incoming.hitsToKill),
    });
  }
  if (incoming.secondsToDeath != null) {
    const hasRisk = incoming.riskLines?.some((l) => l.key === "reflection" || l.key === "dreturn");
    const hasLifesteal = incoming.sustainLines?.some((l) => l.key === "lifesteal");
    defenseRows.push({
      key: "ttd",
      label: "Time until defeat",
      value: `${incoming.secondsToDeath.toFixed(1)}s`,
      detail: hasRisk
        ? hasLifesteal
          ? "Monster DPS + reflect/dreturn − lifesteal HPS"
          : "Monster DPS + reflect/dreturn self-damage"
        : hasLifesteal
        ? "Monster DPS − lifesteal HPS"
        : "At current monster DPS",
    });
  }

  const debuffs = incoming.debuffLines ?? [];
  const sustains = incoming.sustainLines ?? [];
  const risks = incoming.riskLines ?? [];
  const mshieldSkin = G ? gConditionSkin(G, "mshield") : undefined;

  return (
    <Box sx={{ mt: 0.5 }}>
      <Box sx={{ textAlign: "center", py: 1 }}>
        <Typography
          variant="h4"
          component="div"
          sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}
        >
          {incoming.totalDps.toFixed(1)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          MONSTER DPS from {monsterName}
        </Typography>
        {incoming.secondsToDeath != null && (
          <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.25 }}>
            TTD {incoming.secondsToDeath.toFixed(1)}s
            {incoming.hitsToKill != null ? ` · ${incoming.hitsToKill} hits` : ""}
          </Typography>
        )}
      </Box>

      <Box sx={{ display: "flex", justifyContent: "center", mb: 1 }}>
        <CombatSimIconToggle
          selected={manaShield.checked}
          onToggle={() => manaShield.onChange(!manaShield.checked)}
          label={
            manaShield.auto
              ? "Mana shield (auto from paladin rotation)"
              : "Mana shield absorbs incoming with MP"
          }
          caption={manaShield.auto ? "Mshield auto" : "Mshield"}
        >
          <CombatSimSkinOrGlyph skin={mshieldSkin} fallback="MS" size={36} />
        </CombatSimIconToggle>
      </Box>

      <Tabs
        value={activeTab}
        onChange={(_, v: IncomingTabId) => setTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        sx={{
          minHeight: 34,
          borderBottom: 1,
          borderColor: "divider",
          "& .MuiTab-root": { minHeight: 34, py: 0.5, px: 1.25, fontSize: "0.75rem" },
        }}
      >
        {tabs.map((t) => (
          <Tab key={t.id} value={t.id} label={t.label} />
        ))}
      </Tabs>

      <Box sx={{ pt: 1.25 }}>
        {activeTab === "damage" && (
          <Stack spacing={1.5}>
            <CombatSimMetricsTable
              headers={["Name", "%", "DPS", "Detail"]}
              empty="No incoming damage sources."
              rowCount={damageRows.length}
            >
              {damageRows.map((row) => {
                const pct = incoming.totalDps > 0 ? (row.dps / incoming.totalDps) * 100 : 0;
                return (
                  <tr key={row.key}>
                    <td>
                      <IncomingRowLabel G={G} rowKey={row.key} label={row.label} />
                    </td>
                    <td className="num">{pct.toFixed(1)}%</td>
                    <td className="num accent">{row.dps.toFixed(1)}</td>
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
                );
              })}
            </CombatSimMetricsTable>

            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Damage share
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                Relative contribution by source (bar length = share of the top line).
              </Typography>
              <Stack spacing={0.75}>
                {damageRows.map((row) => {
                  const widthPct = maxDps > 0 ? (row.dps / maxDps) * 100 : 0;
                  const pct = incoming.totalDps > 0 ? (row.dps / incoming.totalDps) * 100 : 0;
                  return (
                    <Box
                      key={row.key}
                      sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ width: 140, flexShrink: 0, minWidth: 0 }}
                        component="div"
                      >
                        <IncomingRowLabel G={G} rowKey={row.key} label={row.label} />
                      </Typography>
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
                            width: `${widthPct}%`,
                            height: "100%",
                            bgcolor: "error.main",
                            opacity: 0.85,
                          }}
                        />
                      </Box>
                      <Typography
                        variant="caption"
                        sx={{
                          width: 56,
                          textAlign: "right",
                          fontVariantNumeric: "tabular-nums",
                          flexShrink: 0,
                        }}
                      >
                        {pct.toFixed(1)}%
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          width: 56,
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
          </Stack>
        )}

        {activeTab === "defense" && (
          <CombatSimMetricsTable
            headers={["Name", "Value", "Detail"]}
            empty="No defense lines."
            rowCount={defenseRows.length}
          >
            {defenseRows.map((row) => (
              <tr key={row.key}>
                <td>
                  <Typography variant="body2">{row.label}</Typography>
                </td>
                <td className="num">{row.value}</td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={row.detail}>
                    {row.detail || "—"}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {activeTab === "debuffs" && (
          <CombatSimMetricsTable
            headers={["Name", "Detail"]}
            empty="No incoming debuffs on you this fight."
            rowCount={debuffs.length}
          >
            {debuffs.map((line) => (
              <tr key={line.key}>
                <td>
                  <IncomingRowLabel G={G} rowKey={line.key} label={line.label} />
                </td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={line.detail}>
                    {line.detail || "—"}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {activeTab === "sustain" && (
          <CombatSimMetricsTable
            headers={["Name", "Per second", "Detail"]}
            empty="No sustain lines (lifesteal, mana shield absorb, potions…)."
            rowCount={sustains.length}
          >
            {sustains.map((line) => (
              <tr key={line.key}>
                <td>
                  <IncomingRowLabel G={G} rowKey={line.key} label={line.label} />
                </td>
                <td className="num">
                  {`${line.perSecond >= 0 ? "+" : ""}${line.perSecond.toFixed(1)}/s`}
                </td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={line.detail}>
                    {line.detail}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {activeTab === "risk" && (
          <CombatSimMetricsTable
            headers={["Name", "Per second", "Detail"]}
            empty="No self-damage or gold-steal risk."
            rowCount={risks.length}
          >
            {risks.map((line) => (
              <tr key={line.key}>
                <td>
                  <IncomingRowLabel G={G} rowKey={line.key} label={line.label} />
                </td>
                <td className="num">
                  {line.key === "goldsteal"
                    ? `${line.perSecond.toFixed(1)} gold/s`
                    : `${line.perSecond.toFixed(1)}/s`}
                </td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={line.detail}>
                    {line.detail}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}

        {activeTab === "timeline" &&
          (G && timelineReady && incoming.timelineLog ? (
            <CombatSimTimeline G={G} log={incoming.timelineLog} />
          ) : (
            <Placeholder
              title="Timeline needs an event Incoming sim"
              body="Incoming already runs in Event sim when you Simulate. This tab shows Hero HP, monster auto/ability casts, and debuff duration bars from that fight."
            />
          ))}

        {activeTab === "replay" &&
          (G && timelineReady && incoming.timelineLog ? (
            <CombatSimReplay G={G} log={incoming.timelineLog} />
          ) : (
            <Placeholder
              title="Replay needs an event Incoming sim"
              body="Replay is a fight HUD: playhead, Hero HP, live buffs/debuffs, and the cast stream of monster hits from that iteration."
            />
          ))}

        {activeTab === "log" && (
          <Stack spacing={1}>
            {!timelineReady ? (
              <Typography variant="caption" color="text.secondary">
                Chronological Incoming fight log appears after an event sim (casts, misses, aura
                apply/expire).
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
                {filteredLogRows.length >= FIGHT_LOG_ROW_CAP ? (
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
              headers={["Time", "Type", "Name", "Value", "Detail"]}
              empty={
                timelineReady
                  ? "No fight events match the filter."
                  : "No Incoming fight log for this run."
              }
              rowCount={filteredLogRows.length}
            >
              {filteredLogRows.map((row) => (
                <tr key={row.key}>
                  <td className="num">{row.time}</td>
                  <td>
                    <Typography variant="caption">{row.section}</Typography>
                  </td>
                  <td>
                    <IncomingRowLabel G={G} rowKey={row.sourceKey} label={row.label} />
                  </td>
                  <td className="num">{row.value}</td>
                  <td>
                    <Typography variant="caption" color="text.secondary" title={row.detail}>
                      {row.detail}
                    </Typography>
                  </td>
                </tr>
              ))}
            </CombatSimMetricsTable>
          </Stack>
        )}

        {activeTab === "skipped" && (
          <CombatSimMetricsTable headers={["Name", "Reason"]} empty="" rowCount={skipped.length}>
            {skipped.map((fx) => (
              <tr key={fx.key}>
                <td>
                  <Typography variant="body2">{fx.label}</Typography>
                </td>
                <td>
                  <Typography variant="caption" color="text.secondary" title={fx.reason}>
                    {fx.reason}
                  </Typography>
                </td>
              </tr>
            ))}
          </CombatSimMetricsTable>
        )}
      </Box>
    </Box>
  );
}
