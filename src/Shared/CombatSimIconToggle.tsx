import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";

export function CombatSimIconToggle({
  selected,
  onToggle,
  label,
  disabled,
  children,
}: {
  selected: boolean;
  onToggle: () => void;
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Box
      component="button"
      type="button"
      aria-pressed={selected}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onToggle}
      sx={{
        width: 52,
        height: 52,
        p: 0.5,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 1,
        border: "2px solid",
        borderColor: selected ? "warning.main" : "divider",
        bgcolor: selected ? "action.selected" : "background.paper",
        opacity: disabled ? 0.4 : selected ? 1 : 0.5,
        cursor: disabled ? "default" : "pointer",
        boxShadow: selected ? "0 0 0 1px rgba(255, 167, 38, 0.35)" : "none",
        "&:hover": disabled
          ? undefined
          : { opacity: 1, borderColor: selected ? "warning.light" : "text.secondary" },
      }}
    >
      {children}
    </Box>
  );
}

export function CombatSimLetterGlyph({ text }: { text: string }) {
  return (
    <Typography
      variant="caption"
      fontWeight={700}
      sx={{ letterSpacing: 0.4, lineHeight: 1, color: "text.primary" }}
    >
      {text}
    </Typography>
  );
}

export function CombatSimSettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Box
      sx={{
        p: 1.5,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        bgcolor: "background.paper",
        minHeight: 120,
      }}
    >
      <Typography
        variant="overline"
        color="text.secondary"
        sx={{ display: "block", letterSpacing: 1.4, mb: 1, lineHeight: 1.2 }}
      >
        {title}
      </Typography>
      {children}
    </Box>
  );
}
