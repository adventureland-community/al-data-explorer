import { Box, Checkbox, FormControlLabel, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";

import type { IncomingDpsBreakdown } from "../gameData/combat/estimateIncomingDps";

function IncomingTable({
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
      <Typography variant="body2" color="text.secondary" sx={{ py: 1.5 }}>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography
        variant="overline"
        color="text.secondary"
        sx={{ display: "block", letterSpacing: 1.4, mb: 0.75 }}
      >
        {title}
      </Typography>
      {children}
    </Box>
  );
}

/**
 * Incoming fight readout: monster DPS header plus Defense / Debuffs / Risk —
 * same density as outgoing Results, not a checkbox dump.
 */
export function CombatSimIncoming({
  incoming,
  playerHp,
  monsterName,
  manaShield,
}: {
  incoming: IncomingDpsBreakdown;
  playerHp: number;
  monsterName: string;
  manaShield: {
    checked: boolean;
    auto: boolean;
    onChange: (value: boolean) => void;
  };
}) {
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
    defenseRows.push({
      key: "ttd",
      label: "Time until defeat",
      value: `${incoming.secondsToDeath.toFixed(1)}s`,
      detail: incoming.riskLines?.some((l) => l.key === "reflection" || l.key === "dreturn")
        ? "Monster DPS + reflect/dreturn self-damage"
        : "At current monster DPS",
    });
  }

  const debuffs = incoming.debuffLines ?? [];
  const risks = incoming.riskLines ?? [];
  const skipped = incoming.unsimulatedEffects ?? [];

  return (
    <Stack spacing={1.5}>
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
      </Box>

      <FormControlLabel
        sx={{ mb: 0, display: "flex" }}
        control={
          <Checkbox
            size="small"
            checked={manaShield.checked}
            onChange={(_, v) => manaShield.onChange(v)}
          />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Mana shield
            {manaShield.auto ? " (auto)" : ""}
          </Typography>
        }
      />

      <Section title="Defense">
        <IncomingTable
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
        </IncomingTable>
      </Section>

      <Section title="Debuffs">
        <IncomingTable
          headers={["Name", "Detail"]}
          empty="No incoming debuffs on you this fight."
          rowCount={debuffs.length}
        >
          {debuffs.map((line) => (
            <tr key={line.key}>
              <td>
                <Typography variant="body2">{line.label}</Typography>
              </td>
              <td>
                <Typography variant="caption" color="text.secondary" title={line.detail}>
                  {line.detail || "—"}
                </Typography>
              </td>
            </tr>
          ))}
        </IncomingTable>
      </Section>

      <Section title="Risk">
        <IncomingTable
          headers={["Name", "Per second", "Detail"]}
          empty="No self-damage or gold-steal risk."
          rowCount={risks.length}
        >
          {risks.map((line) => (
            <tr key={line.key}>
              <td>
                <Typography variant="body2">{line.label}</Typography>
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
        </IncomingTable>
      </Section>

      {skipped.length > 0 && (
        <Section title="Not modeled">
          <IncomingTable headers={["Name", "Reason"]} empty="" rowCount={skipped.length}>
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
          </IncomingTable>
        </Section>
      )}
    </Stack>
  );
}
