// https://classic.wowhead.com/gear-planner/druid/night-elf
// Attack / Defense vs monster: see StatsPanel + docs/specs/gear-planner-vs-monster.md

import DeleteIcon from "@mui/icons-material/Delete";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Slider,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Tabs,
  Typography,
} from "@mui/material";
import { ItemInfo, MonsterKey, SlotType } from "typed-adventureland";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { GDataContext } from "../GDataContext";
import { LoadoutPickerShell } from "./LoadoutPickerShell";
import { SavedLoadout, SelectedCharacterClass } from "./types";
import { SaveLinkButton } from "./SaveLinkButton";
import { LoadLinkButton } from "./LoadLinkButton";
import { ImportLinkButton } from "./ImportLinkButton";
import { ShareLinkButton } from "./ShareLinkButton";
import { StatsPanel } from "./StatsPanel";
import { cloneLoadoutGear } from "../gameData/loadoutStats";
import {
  SHORTCUT_HP_POTION_KEY,
  SHORTCUT_MP_POTION_KEY,
  type PotionSimConfig,
} from "../gameData/combat/potionsAndElixirs";
import { monsterToCombatEntityFromG, resolveCombatStatsFromLoadout } from "../gameData/combat";
import type { GearSwapRule } from "../gameData/combat/totalDpsTypes";
import type { MonsterAbilityDef } from "../gameData/combat/monsterAbilityIncoming";
import { useGearPlannerUrlState } from "./useGearPlannerUrlState";
import { CopyPageLinkButton } from "../Shared/CopyPageLinkButton";
import { CombatSimPanel, computeBreakdown, makeCombatSimRng } from "../Shared/CombatSimPanel";
import {
  resolveDraftGear,
  triggerFromDraft,
  type GearSwapDraft,
} from "../Shared/CombatSimGearSwaps";
import { ItemInstanceLabel } from "../Shared/ItemInstanceLabel";
import { takePendingGearPlannerLoadout } from "../Characters/pendingGearPlannerLoadout";

const DEFAULT_PLANNER_POTION_SIM: PotionSimConfig = {
  enabled: true,
  mpPotion: SHORTCUT_MP_POTION_KEY,
  hpPotion: SHORTCUT_HP_POTION_KEY,
  poisoned: false,
};

function Info() {
  return (
    <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography variant="caption" color="text.secondary">
          About this planner
        </Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Pick a class and slots, set title / stat scroll in the picker, then read combined stats,
          vs-monster mitigation, and Event Sim DPS.
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          Still planned: better tooltips, equip compare on pick, tracktrix, loadout compare.
        </Typography>
      </AccordionDetails>
    </Accordion>
  );
}

export { GearSlot } from "./GearSlot";
export function GearPlanner() {
  const G = useContext(GDataContext);

  const [gear, setGear] = useState<{ [slot in SlotType]?: ItemInfo }>({});
  const [selectedClass, setSelectedClass] = useState<SelectedCharacterClass>();
  const [level, setLevel] = useState(1);
  const [targetMonster, setTargetMonster] = useState<MonsterKey>("ent");
  const [splashTargetCount, setSplashTargetCount] = useState(0);
  const [assumeChargeBuffs, setAssumeChargeBuffs] = useState(false);
  const [useSkillRotation, setUseSkillRotation] = useState(true);
  const [assumeMarked, setAssumeMarked] = useState(false);
  const [assumeFieldgenDampening, setAssumeFieldgenDampening] = useState(false);
  const [assumeConsumables, setAssumeConsumables] = useState(true);
  const [skillInventory, setSkillInventory] = useState<string[]>([]);
  const [throwItem, setThrowItem] = useState("");
  const [targetStripConditionCount, setTargetStripConditionCount] = useState(0);
  const [playerGold, setPlayerGold] = useState(0);
  const [comboStacks, setComboStacks] = useState(1);
  const [potionSim, setPotionSim] = useState<PotionSimConfig>(DEFAULT_PLANNER_POTION_SIM);
  const [mapKey, setMapKey] = useState<string | undefined>(undefined);
  const [gearSwapDrafts, setGearSwapDrafts] = useState<GearSwapDraft[]>([]);
  const [highlightedSlot, setHighlightedSlot] = useState<SlotType | null>(null);
  const [plannerTab, setPlannerTab] = useState<"overview" | "sim">("overview");
  const [simInitialTab, setSimInitialTab] = useState<"settings" | "results">("results");
  const [simTabNonce, setSimTabNonce] = useState(0);
  const appliedPending = useRef(false);

  const classes = useMemo(
    () =>
      Object.entries(G?.classes ?? []).map(
        ([className, item]) => ({ className, ...item } as SelectedCharacterClass),
      ),
    [G],
  );

  useEffect(() => {
    if (!G || appliedPending.current) return;
    const pending = takePendingGearPlannerLoadout();
    if (!pending) return;
    appliedPending.current = true;
    setLevel(pending.data.level);
    setGear(cloneLoadoutGear(pending.data.gear));
    setSelectedClass(classes.find((c) => c.className === pending.data.classKey));
  }, [G, classes]);

  useGearPlannerUrlState({
    classes,
    gear,
    selectedClass,
    level,
    targetMonster,
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeConsumables,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    comboStacks,
    potionSim,
    mapKey,
    gearSwapDrafts,
    setGear,
    setSelectedClass,
    setLevel,
    setTargetMonster,
    setSplashTargetCount,
    setAssumeChargeBuffs,
    setUseSkillRotation,
    setAssumeMarked,
    setAssumeFieldgenDampening,
    setAssumeConsumables,
    setSkillInventory,
    setThrowItem,
    setTargetStripConditionCount,
    setPlayerGold,
    setComboStacks,
    setPotionSim,
    setMapKey,
    setGearSwapDrafts,
  });

  // Compute shared Event Sim summary when on the overview tab so numbers always match
  // Advanced Combat Sim without double-computing while CombatSimPanel is mounted.
  const overviewEventSim = useMemo(() => {
    if (!G || !selectedClass || plannerTab !== "overview") return null;
    const monster = G.monsters[targetMonster];
    if (!monster) return null;
    const targetEntity = monsterToCombatEntityFromG(G, monster, { mapKey });
    let gearSwapRules: GearSwapRule[] | undefined;
    if (gearSwapDrafts.length > 0) {
      const resolved: GearSwapRule[] = [];
      for (const draft of gearSwapDrafts) {
        const target = resolveDraftGear(draft, gear, G);
        if (!target) continue;
        const swapSource = resolveCombatStatsFromLoadout({
          characterClass: selectedClass,
          level,
          gear: target.gear,
          G,
          mapKey,
        });
        resolved.push({
          id: draft.id,
          trigger: triggerFromDraft(draft),
          source: swapSource,
          gear: target.gear,
          label: target.label,
          swapDelayMs: draft.swapDelayMs,
        });
      }
      if (resolved.length > 0) gearSwapRules = resolved;
    }
    return computeBreakdown({
      characterClass: selectedClass,
      level,
      gear,
      G,
      targetEntity,
      simMode: "event",
      splashTargetCount,
      assumeChargeBuffs,
      useSkillRotation,
      assumeMarked,
      assumeFieldgenDampening,
      assumeNightSchedule: false,
      assumeConsumables,
      potionSim,
      assumeWithdrawal: false,
      assumeHardshell: false,
      assumeReflection: false,
      assumeMerchantStand: false,
      assumeInvis: false,
      assumeDash: false,
      assumePlayerInvincible: false,
      assumeMonsterRbuff: false,
      skillInventory,
      throwItem,
      targetStripConditionCount,
      playerGold,
      comboStacks,
      konamiSkin: false,
      monsterAbilities: monster.abilities as Record<string, MonsterAbilityDef> | undefined,
      targetMonsterKey: targetMonster,
      mapKey,
      gearSwapRules,
      durationMs: 30_000,
      rng: makeCombatSimRng(0),
    });
  }, [
    G,
    assumeChargeBuffs,
    assumeConsumables,
    assumeFieldgenDampening,
    assumeMarked,
    comboStacks,
    gear,
    gearSwapDrafts,
    level,
    mapKey,
    plannerTab,
    playerGold,
    potionSim,
    selectedClass,
    skillInventory,
    splashTargetCount,
    targetMonster,
    targetStripConditionCount,
    throwItem,
    useSkillRotation,
  ]);

  if (!G) {
    return <>WAITING!</>;
  }

  const onLevelSliderChange = (_event: Event, value: number | number[]) => {
    if (typeof value === "number") {
      setLevel(value);
    }
  };

  const onRemoveGear = (slot: SlotType) => {
    setGear((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  };

  const onLoadSavedLoadout = (_name: string, data: SavedLoadout) => {
    appliedPending.current = true;
    setLevel(data.level);
    setGear(cloneLoadoutGear(data.gear));
    setSelectedClass(classes.find((c) => c.className === data.classKey));
  };

  const onOpenAdvancedSim = () => {
    setSimInitialTab("results");
    setSimTabNonce((n) => n + 1);
    setPlannerTab("sim");
  };

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 1920,
        mx: "auto",
        px: { xs: 1.5, sm: 2, lg: 3, xl: 4 },
        pb: 3,
        display: "grid",
        gap: { xs: 2, md: 2.5 },
        alignItems: "start",
        gridTemplateColumns: {
          xs: "1fr",
          md: "minmax(260px, 340px) minmax(0, 1fr)",
        },
        gridTemplateAreas:
          plannerTab === "overview"
            ? {
                xs: `
                  "controls"
                  "tabs"
                  "doll"
                  "sheet"
                  "vs"
                  "equipped"
                  "info"
                `,
                md: `
                  "controls controls"
                  "tabs tabs"
                  "doll sheet"
                  "vs vs"
                  "equipped equipped"
                  "info info"
                `,
              }
            : {
                xs: `
                  "controls"
                  "tabs"
                  "doll"
                  "sim"
                  "info"
                `,
                md: `
                  "controls controls"
                  "tabs tabs"
                  "doll sim"
                  "info info"
                `,
              },
      }}
    >
      <Box sx={{ gridArea: "controls" }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          alignItems={{ xs: "stretch", sm: "center" }}
        >
          <Box sx={{ flex: 1, minWidth: 160 }}>
            <Typography variant="caption" color="text.secondary">
              Level {level}
            </Typography>
            <Slider
              aria-label="Level"
              value={level}
              valueLabelDisplay="auto"
              step={1}
              min={1}
              max={200}
              onChange={onLevelSliderChange}
            />
          </Box>
          <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ gap: 1 }}>
            <SaveLinkButton gear={gear} characterClass={selectedClass} level={level} />
            <LoadLinkButton load={onLoadSavedLoadout} />
            <ImportLinkButton load={onLoadSavedLoadout} />
            <ShareLinkButton
              gear={gear}
              characterClass={selectedClass}
              level={level}
              target={targetMonster}
            />
            <CopyPageLinkButton label="Copy link" />
          </Stack>
        </Stack>
      </Box>

      <Box sx={{ gridArea: "tabs", borderBottom: 1, borderColor: "divider" }}>
        <Tabs value={plannerTab} onChange={(_, v) => setPlannerTab(v)}>
          <Tab value="overview" label="Stats & Vs Monster" />
          <Tab value="sim" label="Advanced Combat Sim" />
        </Tabs>
      </Box>

      <Box
        sx={{
          gridArea: "doll",
          overflowX: "auto",
          WebkitOverflowScrolling: "touch",
          pb: 0.5,
        }}
      >
        <LoadoutPickerShell
          gear={gear}
          onGearChange={setGear}
          selectedClass={selectedClass}
          onSelectClass={setSelectedClass}
          onClearClass={() => setSelectedClass(undefined)}
          classes={classes}
          items={G.items}
          variant="planner"
          highlightedSlot={highlightedSlot}
          hint="Click a slot to pick or edit · set Title / Stat scroll in the picker · ✕ to remove"
        />
      </Box>

      {plannerTab === "overview" ? (
        <>
          <StatsPanel
            selectedCharacterClass={selectedClass}
            level={level}
            gear={gear}
            targetMonster={targetMonster}
            onTargetMonsterChange={setTargetMonster}
            eventSimSummary={overviewEventSim}
            onOpenAdvancedSim={onOpenAdvancedSim}
            onHighlightSlot={setHighlightedSlot}
          />
          <Box sx={{ gridArea: "equipped" }}>
            <Table size="small" aria-label="Equipped items">
              <TableBody>
                {Object.entries(gear).map(([slot, itemInfo]) => {
                  if (!itemInfo) {
                    return <React.Fragment key={`list${slot}`} />;
                  }
                  return (
                    <TableRow hover key={`list${slot}`}>
                      <TableCell width={25}>
                        <DeleteIcon
                          style={{ cursor: "pointer" }}
                          onClick={() => onRemoveGear(slot as SlotType)}
                        />
                      </TableCell>
                      <TableCell>
                        <ItemInstanceLabel itemInfo={itemInfo} includeLevel linkToDetail={false} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        </>
      ) : (
        <Box sx={{ gridArea: "sim", minWidth: 0 }}>
          <CombatSimPanel
            G={G}
            characterClass={selectedClass}
            level={level}
            gear={gear}
            targetMonster={targetMonster}
            onTargetMonsterChange={setTargetMonster}
            splashTargetCount={splashTargetCount}
            onSplashTargetCountChange={setSplashTargetCount}
            assumeChargeBuffs={assumeChargeBuffs}
            onAssumeChargeBuffsChange={setAssumeChargeBuffs}
            useSkillRotation={useSkillRotation}
            onUseSkillRotationChange={setUseSkillRotation}
            assumeMarked={assumeMarked}
            onAssumeMarkedChange={setAssumeMarked}
            assumeFieldgenDampening={assumeFieldgenDampening}
            onAssumeFieldgenDampeningChange={setAssumeFieldgenDampening}
            assumeConsumables={assumeConsumables}
            onAssumeConsumablesChange={setAssumeConsumables}
            skillInventory={skillInventory}
            onSkillInventoryChange={setSkillInventory}
            throwItem={throwItem}
            onThrowItemChange={setThrowItem}
            targetStripConditionCount={targetStripConditionCount}
            onTargetStripConditionCountChange={setTargetStripConditionCount}
            playerGold={playerGold}
            onPlayerGoldChange={setPlayerGold}
            comboStacks={comboStacks}
            onComboStacksChange={setComboStacks}
            potionSim={potionSim}
            onPotionSimChange={setPotionSim}
            mapKey={mapKey}
            onMapKeyChange={setMapKey}
            initialTab={simInitialTab}
            initialTabNonce={simTabNonce}
            gearSwapDrafts={gearSwapDrafts}
            onGearSwapDraftsChange={setGearSwapDrafts}
          />
        </Box>
      )}

      <Box sx={{ gridArea: "info" }}>
        <Info />
      </Box>
    </Box>
  );
}
