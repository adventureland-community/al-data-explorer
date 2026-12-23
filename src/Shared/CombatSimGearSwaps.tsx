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
  triggerKind: "projectile_impact" | "skill_cast" | "condition_active";
  /** For projectile_impact: "all" | "skills" | <skillKey> */
  impactScope: string;
  /** For skill_cast: skill key (e.g. "cleave", "stomp") */
  castSkillKey: string;
  /** For condition_active: condition key (e.g. "sugarrush") */
  conditionKey: string;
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
  if (draft.triggerKind === "projectile_impact") {
    return { kind: "projectile_impact", scope: draft.impactScope || "all" };
  }
  if (draft.triggerKind === "skill_cast") {
    return { kind: "skill_cast", skill: draft.castSkillKey || "cleave" };
  }
  return { kind: "condition_active", condition: draft.conditionKey || "sugarrush" };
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

  const classSkillOptions = useMemo(() => {
    if (!characterClass) return [];
    const cls = characterClass.className;
    return Object.entries(G.skills ?? {})
      .filter(([, def]) => {
        if (!def) return false;
        const classes = (def as { class?: string[] }).class;
        if (!classes || !classes.includes(cls)) return false;
        return Boolean(
          (def as { damage_type?: string }).damage_type ||
            (def as { procs?: boolean }).procs ||
            (def as { damage?: number }).damage ||
            (def as { damage_multiplier?: number }).damage_multiplier ||
            (def as { condition?: string }).condition,
        );
      })
      .map(([key, def]) => ({ key, name: def.name ?? key }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [G.skills, characterClass]);

  const addRule = () => {
    onChange([
      ...drafts,
      {
        id: `swap-${Date.now()}-${drafts.length}`,
        triggerKind: "projectile_impact",
        impactScope: "all",
        castSkillKey: classSkillOptions[0]?.key ?? "cleave",
        conditionKey: "sugarrush",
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
            Model pre-cast skill swaps (e.g. Axe for Cleave), in-flight projectile swaps
            (impact-time pierce / Sugar Rush procs), or conditional gear while a buff is active.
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
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems="center">
                  <FormControl size="small" sx={{ flex: 1, width: "100%" }}>
                    <InputLabel id={`swap-trigger-${draft.id}`}>When</InputLabel>
                    <Select
                      labelId={`swap-trigger-${draft.id}`}
                      label="When"
                      value={draft.triggerKind}
                      onChange={(e) =>
                        updateRule(draft.id, {
                          triggerKind: e.target.value as GearSwapDraft["triggerKind"],
                        })
                      }
                    >
                      <MenuItem value="projectile_impact">
                        On projectile impact (in-flight)
                      </MenuItem>
                      <MenuItem value="skill_cast">On skill cast (pre-cast)</MenuItem>
                      <MenuItem value="condition_active">While condition is active</MenuItem>
                    </Select>
                  </FormControl>
                  {draft.triggerKind === "projectile_impact" ? (
                    <FormControl
                      size="small"
                      sx={{ minWidth: 150, width: { xs: "100%", sm: "auto" } }}
                    >
                      <InputLabel id={`swap-scope-${draft.id}`}>Hits</InputLabel>
                      <Select
                        labelId={`swap-scope-${draft.id}`}
                        label="Hits"
                        value={draft.impactScope}
                        onChange={(e) =>
                          updateRule(draft.id, { impactScope: e.target.value as string })
                        }
                      >
                        <MenuItem value="all">All hits (autos + skills)</MenuItem>
                        <MenuItem value="skills">All skill hits</MenuItem>
                        {classSkillOptions.map((s) => (
                          <MenuItem key={s.key} value={s.key}>
                            {s.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  ) : draft.triggerKind === "skill_cast" ? (
                    <FormControl
                      size="small"
                      sx={{ minWidth: 150, width: { xs: "100%", sm: "auto" } }}
                    >
                      <InputLabel id={`swap-skill-${draft.id}`}>Skill</InputLabel>
                      <Select
                        labelId={`swap-skill-${draft.id}`}
                        label="Skill"
                        value={draft.castSkillKey || ""}
                        onChange={(e) =>
                          updateRule(draft.id, { castSkillKey: e.target.value as string })
                        }
                      >
                        {classSkillOptions.map((s) => (
                          <MenuItem key={s.key} value={s.key}>
                            {s.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  ) : (
                    <FormControl
                      size="small"
                      sx={{ minWidth: 150, width: { xs: "100%", sm: "auto" } }}
                    >
                      <InputLabel id={`swap-cond-${draft.id}`}>Condition</InputLabel>
                      <Select
                        labelId={`swap-cond-${draft.id}`}
                        label="Condition"
                        value={draft.conditionKey}
                        onChange={(e) =>
                          updateRule(draft.id, { conditionKey: e.target.value as string })
                        }
                      >
                        <MenuItem value="sugarrush">Sugar Rush</MenuItem>
                        <MenuItem value="warcry">Warcry</MenuItem>
                        <MenuItem value="darkblessing">Dark Blessing</MenuItem>
                        <MenuItem value="invis">Invisible</MenuItem>
                        <MenuItem value="hardshell">Hard Shell</MenuItem>
                        <MenuItem value="energized">Energized</MenuItem>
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
                  {draft.triggerKind === "condition_active" && (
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
