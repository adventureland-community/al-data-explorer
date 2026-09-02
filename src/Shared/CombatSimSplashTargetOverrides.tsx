import {
  Box,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export type SplashDefenseRow = {
  armor: number;
  resistance: number;
  avoidance: number;
};

type CombatSimSplashTargetOverridesProps = {
  splashTargetCount: number;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  rows: SplashDefenseRow[];
  onRowChange: (index: number, field: keyof SplashDefenseRow, value: number) => void;
  primaryArmor: number;
  primaryResistance: number;
  primaryAvoidance: number;
};

export function CombatSimSplashTargetOverrides({
  splashTargetCount,
  enabled,
  onEnabledChange,
  rows,
  onRowChange,
  primaryArmor,
  primaryResistance,
  primaryAvoidance,
}: CombatSimSplashTargetOverridesProps) {
  if (splashTargetCount <= 0) return null;

  return (
    <Box sx={{ mb: 1 }}>
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={enabled}
            onChange={(_, checked) => onEnabledChange(checked)}
          />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Per-target splash stats (server rolls avoidance per nearby mob)
          </Typography>
        }
      />
      {enabled && (
        <Stack spacing={1} sx={{ mt: 0.5, pl: 0.5 }}>
          {Array.from({ length: splashTargetCount }, (_, index) => {
            const row = rows[index] ?? {
              armor: primaryArmor,
              resistance: primaryResistance,
              avoidance: primaryAvoidance,
            };
            return (
              <Stack
                key={index}
                direction="row"
                spacing={1}
                alignItems="center"
                sx={{ flexWrap: "wrap" }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ minWidth: 72 }}>
                  Nearby {index + 1}
                </Typography>
                <TextField
                  size="small"
                  type="number"
                  label="Armor"
                  value={row.armor}
                  onChange={(e) =>
                    onRowChange(index, "armor", Math.max(0, Number(e.target.value) || 0))
                  }
                  sx={{ width: 88 }}
                />
                <TextField
                  size="small"
                  type="number"
                  label="Res"
                  value={row.resistance}
                  onChange={(e) =>
                    onRowChange(index, "resistance", Math.max(0, Number(e.target.value) || 0))
                  }
                  sx={{ width: 88 }}
                />
                <TextField
                  size="small"
                  type="number"
                  label="Avoid %"
                  value={row.avoidance}
                  onChange={(e) =>
                    onRowChange(
                      index,
                      "avoidance",
                      Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    )
                  }
                  sx={{ width: 88 }}
                />
              </Stack>
            );
          })}
        </Stack>
      )}
    </Box>
  );
}
