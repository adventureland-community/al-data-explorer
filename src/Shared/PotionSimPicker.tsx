import { Box, Stack, Typography } from "@mui/material";
import type { ItemKey } from "typed-adventureland";

import type { CustomGData } from "../GDataContext";
import {
  listCombatPotions,
  type PotionSimConfig,
  SHORTCUT_HP_POTION_KEY,
  SHORTCUT_MP_POTION_KEY,
} from "../gameData/combat/potionsAndElixirs";
import { ItemImage } from "../ItemImage";
import {
  CombatSimIconToggle,
  CombatSimLetterGlyph,
  CombatSimSkinOrGlyph,
} from "./CombatSimIconToggle";
import { gConditionSkin } from "../gameData/combat/combatSimSettingsSkins";

export type PotionSimPickerProps = {
  G: CustomGData;
  value: PotionSimConfig;
  onChange: (next: PotionSimConfig) => void;
  compact?: boolean;
};

function selectPotion(value: PotionSimConfig, key: string, resource: "hp" | "mp"): PotionSimConfig {
  const field = resource === "mp" ? "mpPotion" : "hpPotion";
  const current = value[field];
  const nextKey = current === key ? null : key;
  const next: PotionSimConfig = { ...value, [field]: nextKey };
  next.enabled = Boolean(next.mpPotion || next.hpPotion);
  return next;
}

export function PotionSimPicker({ G, value, onChange, compact }: PotionSimPickerProps) {
  const potions = listCombatPotions(G);
  const iconPotions = potions.filter(
    (p) => p.key !== SHORTCUT_MP_POTION_KEY && p.key !== SHORTCUT_HP_POTION_KEY,
  );
  const poisonSkin = gConditionSkin(G, "poisoned");
  const iconSize = compact ? 32 : 40;

  return (
    <Stack spacing={0.75} sx={{ mt: 0.5 }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        <CombatSimIconToggle
          selected={value.mpPotion === SHORTCUT_MP_POTION_KEY}
          label="MP hotkey"
          caption="MP key"
          onToggle={() => onChange(selectPotion(value, SHORTCUT_MP_POTION_KEY, "mp"))}
        >
          <CombatSimLetterGlyph text="MP" />
        </CombatSimIconToggle>
        <CombatSimIconToggle
          selected={value.hpPotion === SHORTCUT_HP_POTION_KEY}
          label="HP hotkey"
          caption="HP key"
          onToggle={() => onChange(selectPotion(value, SHORTCUT_HP_POTION_KEY, "hp"))}
        >
          <CombatSimLetterGlyph text="HP" />
        </CombatSimIconToggle>
        {iconPotions.map((p) => (
          <CombatSimIconToggle
            key={p.key}
            selected={p.resource === "mp" ? value.mpPotion === p.key : value.hpPotion === p.key}
            label={`${p.label} (+${p.restore} ${p.resource.toUpperCase()})`}
            caption={p.resource.toUpperCase()}
            onToggle={() => onChange(selectPotion(value, p.key, p.resource))}
          >
            <ItemImage itemName={p.key as ItemKey} size={compact ? 32 : 40} />
          </CombatSimIconToggle>
        ))}
        <CombatSimIconToggle
          selected={Boolean(value.poisoned)}
          disabled={!value.enabled}
          label="Poisoned (−10% attack speed, potions 50% effective)"
          caption="Poison"
          onToggle={() => onChange({ ...value, poisoned: !value.poisoned })}
        >
          <CombatSimSkinOrGlyph skin={poisonSkin} fallback="PS" size={iconSize} />
        </CombatSimIconToggle>
      </Box>
      {value.enabled && !value.mpPotion && !value.hpPotion && (
        <Typography variant="caption" color="warning.main">
          Select at least one potion type to model sustain.
        </Typography>
      )}
    </Stack>
  );
}
