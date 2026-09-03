import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";

import { SkinImage } from "../ItemImage";

export function CombatSimIconToggle({
  selected,
  onToggle,
  label,
  caption,
  disabled,
  children,
}: {
  selected: boolean;
  onToggle: () => void;
  label: string;
  caption?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Box
      sx={{ display: "flex", flexDirection: "column", alignItems: "center", width: 64, gap: 0.25 }}
    >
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
      {caption ? (
        <Typography
          variant="caption"
          color={selected ? "text.primary" : "text.secondary"}
          sx={{ fontSize: "0.65rem", lineHeight: 1.15, textAlign: "center", width: "100%" }}
          noWrap
        >
          {caption}
        </Typography>
      ) : null}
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

export function CombatSimSkinOrGlyph({
  skin,
  fallback,
  size,
}: {
  skin?: string;
  fallback: string;
  size: number;
}) {
  if (skin) return <SkinImage skin={skin} size={size} alt="" />;
  return <CombatSimLetterGlyph text={fallback} />;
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
