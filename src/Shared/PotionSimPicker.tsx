import {
  Box,
  FormControl,
  FormControlLabel,
  Checkbox,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import type { ItemKey } from "typed-adventureland";

import type { CustomGData } from "../GDataContext";
import {
  listCombatPotions,
  type PotionSimConfig,
  SHORTCUT_HP_POTION_KEY,
  SHORTCUT_MP_POTION_KEY,
} from "../gameData/combat/potionsAndElixirs";
import { ItemImage } from "../ItemImage";
import { CombatSimIconToggle, CombatSimLetterGlyph } from "./CombatSimIconToggle";

export type PotionSimPickerProps = {
  G: CustomGData;
  value: PotionSimConfig;
  onChange: (next: PotionSimConfig) => void;
  compact?: boolean;
};

function formatPotionOption(
  key: string,
  restore: number,
  cooldownMs: number,
  resource: "hp" | "mp",
): string {
  const unit = resource === "hp" ? "HP" : "MP";
  const label = key === SHORTCUT_MP_POTION_KEY || key === SHORTCUT_HP_POTION_KEY ? "Hotkey" : key;
  return `${label} (+${restore} ${unit} / ${(cooldownMs / 1000).toFixed(1)}s)`;
}

function selectPotion(value: PotionSimConfig, key: string, resource: "hp" | "mp"): PotionSimConfig {
  const field = resource === "mp" ? "mpPotion" : "hpPotion";
  const current = value[field];
  const nextKey = current === key ? null : key;
  return { ...value, enabled: true, [field]: nextKey };
}

export function PotionSimPicker({ G, value, onChange, compact }: PotionSimPickerProps) {
  const potions = listCombatPotions(G);
  const hpOptions = potions.filter((p) => p.resource === "hp");
  const mpOptions = potions.filter((p) => p.resource === "mp");
  const iconPotions = potions.filter(
    (p) => p.key !== SHORTCUT_MP_POTION_KEY && p.key !== SHORTCUT_HP_POTION_KEY,
  );

  return (
    <Stack spacing={0.75} sx={{ mt: 0.5 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        <CombatSimIconToggle
          selected={value.mpPotion === SHORTCUT_MP_POTION_KEY}
          label="MP hotkey"
          onToggle={() => onChange(selectPotion(value, SHORTCUT_MP_POTION_KEY, "mp"))}
        >
          <CombatSimLetterGlyph text="MP" />
        </CombatSimIconToggle>
        <CombatSimIconToggle
          selected={value.hpPotion === SHORTCUT_HP_POTION_KEY}
          label="HP hotkey"
          onToggle={() => onChange(selectPotion(value, SHORTCUT_HP_POTION_KEY, "hp"))}
        >
          <CombatSimLetterGlyph text="HP" />
        </CombatSimIconToggle>
        {iconPotions.map((p) => (
          <CombatSimIconToggle
            key={p.key}
            selected={p.resource === "mp" ? value.mpPotion === p.key : value.hpPotion === p.key}
            label={`${p.label} (+${p.restore} ${p.resource.toUpperCase()})`}
            onToggle={() => onChange(selectPotion(value, p.key, p.resource))}
          >
            <ItemImage itemName={p.key as ItemKey} size={compact ? 32 : 40} />
          </CombatSimIconToggle>
        ))}
      </Box>
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={value.enabled}
            onChange={(_, checked) => onChange({ ...value, enabled: checked })}
          />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Chuck potions during combat
          </Typography>
        }
      />
      <Stack direction={compact ? "column" : { xs: "column", sm: "row" }} spacing={1}>
        <FormControl fullWidth size="small" disabled={!value.enabled}>
          <InputLabel id="potion-mp-label">MP potion</InputLabel>
          <Select
            labelId="potion-mp-label"
            label="MP potion"
            value={value.mpPotion ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              onChange({ ...value, mpPotion: raw ? String(raw) : null });
            }}
          >
            <MenuItem value="">
              <em>None</em>
            </MenuItem>
            {mpOptions.map((p) => (
              <MenuItem key={p.key} value={p.key}>
                {formatPotionOption(p.key, p.restore, p.cooldownMs, p.resource)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl fullWidth size="small" disabled={!value.enabled}>
          <InputLabel id="potion-hp-label">HP potion</InputLabel>
          <Select
            labelId="potion-hp-label"
            label="HP potion"
            value={value.hpPotion ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              onChange({ ...value, hpPotion: raw ? String(raw) : null });
            }}
          >
            <MenuItem value="">
              <em>None</em>
            </MenuItem>
            {hpOptions.map((p) => (
              <MenuItem key={p.key} value={p.key}>
                {formatPotionOption(p.key, p.restore, p.cooldownMs, p.resource)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>
      {value.enabled && !value.mpPotion && !value.hpPotion && (
        <Typography variant="caption" color="warning.main">
          Select at least one potion type to model sustain.
        </Typography>
      )}
      {value.enabled && (
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={Boolean(value.poisoned)}
              onChange={(_, checked) => onChange({ ...value, poisoned: checked })}
            />
          }
          label={
            <Typography variant="caption" color="text.secondary">
              Poisoned (−10% attack speed, potions 50% effective)
            </Typography>
          }
        />
      )}
    </Stack>
  );
}
