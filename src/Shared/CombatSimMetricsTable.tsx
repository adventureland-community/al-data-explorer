import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";

/** Shared WowSims-style metrics table for Results and Incoming. */
export function CombatSimMetricsTable({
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
