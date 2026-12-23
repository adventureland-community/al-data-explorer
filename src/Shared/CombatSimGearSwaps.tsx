import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMemo } from "react";
import { ItemInfo, ItemKey, SlotType } from "typed-adventureland";

import type { CustomGData } from "../GDataContext";
import type { LoadoutClassDef } from "../gameData/loadoutStats";
import type { SelectedCharacterClass } from "../GearPlanner/types";
import type { GearSwapTrigger } from "../gameData/combat/totalDpsTypes";

export type GearSwapDraft = {
  id: string;
  triggerKind: "sugarrush_active" | "cleave_impact" | "all_impact";
  targetMode: "weapon" | "saved_loadout";
  weaponKey: string;
  weaponLevel: number;
  savedLoadoutName: string;
  swapDelayMs: number;
};

type SavedLoadoutEntry = {
  name: string;
  gear: { [slot in SlotType]?: ItemInfo };
};

function readSavedLoadouts(): SavedLoadoutEntry[] {
  try {
    const raw = window.localStorage.getItem("gearPlannerLoadouts");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, { gear?: { [slot in SlotType]?: ItemInfo } }>;
    if (!parsed || typeof parsed !== "object") return [];
    return Object.entries(parsed)
      .filter(([, v]) => v && typeof v === "object" && v.gear)
      .map(([name, v]) => ({ name, gear: v.gear! }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export function triggerFromDraft(draft: GearSwapDraft): GearSwapTrigger {
  if (draft.triggerKind === "cleave_impact") {
    return { kind: "projectile_impact", scope: "cleave" };
  }
  if (draft.triggerKind === "all_impact") {
    return { kind: "projectile_impact", scope: "all" };
  }
  return { kind: "condition_active", condition: "sugarrush" };
}

export function resolveDraftGear(
  draft: GearSwapDraft,
  baseGear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
): { gear: { [slot in SlotType]?: ItemInfo }; label: string } | null {
  if (draft.targetMode === "saved_loadout") {
    if (!draft.savedLoadoutName) return null;
    const saved = readSavedLoadouts().find((l) => l.name === draft.savedLoadoutName);
    if (!saved) return null;
    return { gear: saved.gear, label: saved.name };
  }
  if (!draft.weaponKey) return null;
  const def = G.items[draft.weaponKey as ItemKey];
  if (!def) return null;
  return {
    gear: {
      ...baseGear,
      mainhand: { name: draft.weaponKey as ItemKey, level: draft.weaponLevel },
    },
    label: `${def.name ?? draft.weaponKey} +${draft.weaponLevel}`,
  };
}

export function CombatSimGearSwaps({
  G,
  characterClass,
  drafts,
  onChange,
}: {
  G: CustomGData;
  characterClass?: SelectedCharacterClass | LoadoutClassDef;
  drafts: GearSwapDraft[];
  onChange: (next: GearSwapDraft[]) => void;
}) {
  const savedLoadouts = useMemo(() => readSavedLoadouts(), []);

  const weaponOptions = useMemo(() => {
    if (!characterClass) return [];
    const cls = characterClass.className;
    return Object.entries(G.items)
      .filter(([, def]) => {
        if (!def || def.type !== "weapon") return false;
        const classes = (def as { class?: string[] }).class;
        if (classes && classes.length > 0 && !classes.includes(cls)) return false;
        return true;
      })
      .map(([key, def]) => ({ key, name: def.name ?? key }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [G.items, characterClass]);

  const addRule = () => {
    onChange([
      ...drafts,
      {
        id: `swap-${Date.now()}-${drafts.length}`,
        triggerKind: "cleave_impact",
        targetMode: "weapon",
        weaponKey: "",
        weaponLevel: 7,
        savedLoadoutName: "",
        swapDelayMs: 100,
      },
    ]);
  };

  const updateRule = (id: string, patch: Partial<GearSwapDraft>) => {
    onChange(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeRule = (id: string) => {
    onChange(drafts.filter((d) => d.id !== id));
  };

  return (
    <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
        <Typography variant="caption" color="text.secondary">
          Gear swaps{drafts.length > 0 ? ` (${drafts.length})` : ""}
        </Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
        <Stack spacing={1}>
          <Typography variant="caption" color="text.secondary">
            Model in-flight projectile swaps (Sugar Rush procs, pierce at impact) or conditional
            loadouts while Sugar Rush is active.
          </Typography>
          {drafts.map((draft) => (
            <Box
              key={draft.id}
              sx={{
                p: 1,
                borderRadius: 1,
                border: 1,
                borderColor: "divider",
                bgcolor: "action.hover",
              }}
            >
              <Stack spacing={1}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <FormControl size="small" sx={{ flex: 1 }}>
                    <InputLabel id={`swap-trigger-${draft.id}`}>Trigger</InputLabel>
                    <Select
                      labelId={`swap-trigger-${draft.id}`}
                      label="Trigger"
                      value={draft.triggerKind}
                      onChange={(e) =>
                        updateRule(draft.id, {
                          triggerKind: e.target.value as GearSwapDraft["triggerKind"],
                        })
                      }
                    >
                      <MenuItem value="cleave_impact">On Cleave impact (in-flight)</MenuItem>
                      <MenuItem value="all_impact">On all projectile impacts (in-flight)</MenuItem>
                      <MenuItem value="sugarrush_active">While Sugar Rush is active</MenuItem>
                    </Select>
                  </FormControl>
                  {savedLoadouts.length > 0 && (
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                      <InputLabel id={`swap-mode-${draft.id}`}>Swap to</InputLabel>
                      <Select
                        labelId={`swap-mode-${draft.id}`}
                        label="Swap to"
                        value={draft.targetMode}
                        onChange={(e) =>
                          updateRule(draft.id, {
                            targetMode: e.target.value as GearSwapDraft["targetMode"],
                          })
                        }
                      >
                        <MenuItem value="weapon">Mainhand</MenuItem>
                        <MenuItem value="saved_loadout">Saved loadout</MenuItem>
                      </Select>
                    </FormControl>
                  )}
                  <IconButton
                    size="small"
                    aria-label="Remove swap rule"
                    onClick={() => removeRule(draft.id)}
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Stack>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                  {draft.targetMode === "saved_loadout" ? (
                    <FormControl size="small" sx={{ flex: 1 }}>
                      <InputLabel id={`swap-loadout-${draft.id}`}>Saved loadout</InputLabel>
                      <Select
                        labelId={`swap-loadout-${draft.id}`}
                        label="Saved loadout"
                        value={draft.savedLoadoutName}
                        onChange={(e) =>
                          updateRule(draft.id, { savedLoadoutName: e.target.value as string })
                        }
                      >
                        <MenuItem value="">
                          <em>Pick a saved loadout</em>
                        </MenuItem>
                        {savedLoadouts.map((l) => (
                          <MenuItem key={l.name} value={l.name}>
                            {l.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  ) : (
                    <>
                      <FormControl size="small" sx={{ flex: 2 }}>
                        <InputLabel id={`swap-weapon-${draft.id}`}>Weapon</InputLabel>
                        <Select
                          labelId={`swap-weapon-${draft.id}`}
                          label="Weapon"
                          value={draft.weaponKey}
                          onChange={(e) =>
                            updateRule(draft.id, { weaponKey: e.target.value as string })
                          }
                        >
                          <MenuItem value="">
                            <em>Pick a weapon</em>
                          </MenuItem>
                          {weaponOptions.map((opt) => (
                            <MenuItem key={opt.key} value={opt.key}>
                              {opt.name}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      <TextField
                        size="small"
                        type="number"
                        label="Level"
                        value={draft.weaponLevel}
                        disabled={!draft.weaponKey}
                        inputProps={{ min: 0, max: 12, step: 1 }}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          updateRule(draft.id, {
                            weaponLevel: Number.isFinite(n)
                              ? Math.max(0, Math.min(12, Math.floor(n)))
                              : 0,
                          });
                        }}
                        sx={{ width: { xs: "100%", sm: 80 } }}
                      />
                    </>
                  )}
                  {draft.triggerKind === "sugarrush_active" && (
                    <TextField
                      size="small"
                      type="number"
                      label="Delay (ms)"
                      value={draft.swapDelayMs}
                      inputProps={{ min: 0, max: 2000, step: 50 }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        updateRule(draft.id, {
                          swapDelayMs: Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0,
                        });
                      }}
                      sx={{ width: { xs: "100%", sm: 100 } }}
                    />
                  )}
                </Stack>
              </Stack>
            </Box>
          ))}
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon />}
            onClick={addRule}
            sx={{ alignSelf: "flex-start" }}
          >
            Add swap rule
          </Button>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}
