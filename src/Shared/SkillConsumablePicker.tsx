import { Chip, Stack, Typography } from "@mui/material";

import { SKILL_CONSUMABLE_ITEMS, toggleSkillConsumable } from "../gameData/combat/skillConsumables";

export function SkillConsumablePicker({
  inventory,
  onChange,
  compact,
}: {
  inventory: string[];
  onChange: (next: string[]) => void;
  compact?: boolean;
}) {
  return (
    <Stack spacing={0.5} sx={{ mt: 0.5 }}>
      <Typography variant="caption" color="text.secondary">
        Skill consumables in inventory
      </Typography>
      <Stack direction="row" spacing={0.5} flexWrap="wrap" sx={{ gap: 0.5 }}>
        {SKILL_CONSUMABLE_ITEMS.map((item) => {
          const selected = inventory.includes(item.key);
          return (
            <Chip
              key={item.key}
              size={compact ? "small" : "medium"}
              label={item.label}
              color={selected ? "primary" : "default"}
              variant={selected ? "filled" : "outlined"}
              onClick={() => onChange(toggleSkillConsumable(inventory, item.key, !selected))}
            />
          );
        })}
      </Stack>
    </Stack>
  );
}
