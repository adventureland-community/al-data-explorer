import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useMemo, useState } from "react";

import type { IncomingDpsBreakdown } from "../gameData/combat/estimateIncomingDps";
import { gConditionSkin, resolveResultsRowSkin } from "../gameData/combat/combatSimSettingsSkins";
import type { CustomGData } from "../GDataContext";
import { SkinImage } from "../ItemImage";
import { CombatSimIconToggle, CombatSimSkinOrGlyph } from "./CombatSimIconToggle";
import { CombatSimMetricsTable } from "./CombatSimMetricsTable";

type IncomingTabId = "damage" | "defense" | "debuffs" | "sustain" | "risk" | "skipped";

const INCOMING_TABS: { id: IncomingTabId; label: string }[] = [
  { id: "damage", label: "Damage" },
  { id: "defense", label: "Defense" },
  { id: "debuffs", label: "Debuffs" },
  { id: "sustain", label: "Sustain" },
  { id: "risk", label: "Risk" },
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

/**
 * Incoming fight readout — WowSims-shaped tabs matching Results density:
 * Damage share, Defense, Debuffs, Sustain, Risk (plus Not modeled when needed).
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
                            width: `${Math.max(2, widthPct)}%`,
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
