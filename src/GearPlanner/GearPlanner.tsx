// https://classic.wowhead.com/gear-planner/druid/night-elf
// Attack / Defense vs monster: see StatsPanel + docs/specs/gear-planner-vs-monster.md

import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Container,
  Grid,
  Slider,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { ItemInfo, MonsterKey, SlotType } from "typed-adventureland";
import { useContext, useEffect, useRef, useState } from "react";
import { GDataContext } from "../GDataContext";
import { LoadoutPickerShell } from "./LoadoutPickerShell";
import { SavedLoadout, SelectedCharacterClass } from "./types";
import { SaveLinkButton } from "./SaveLinkButton";
import { LoadLinkButton } from "./LoadLinkButton";
import { ImportLinkButton } from "./ImportLinkButton";
import { ShareLinkButton } from "./ShareLinkButton";
import { StatsPanel } from "./StatsPanel";
import { cloneLoadoutGear } from "../gameData/loadoutStats";
import { DEFAULT_POTION_SIM, type PotionSimConfig } from "../gameData/combat/potionsAndElixirs";
import { useGearPlannerUrlState } from "./useGearPlannerUrlState";
import { CopyPageLinkButton } from "../Shared/CopyPageLinkButton";
import { CombatSimPanel } from "../Shared/CombatSimPanel";
import { takePendingGearPlannerLoadout } from "../Characters/pendingGearPlannerLoadout";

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
          Pick a class and slots, set title / stat scroll in the picker, then read combined stats
          and combat DPS below.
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
  const [potionSim, setPotionSim] = useState<PotionSimConfig>(DEFAULT_POTION_SIM);
  const [mapKey, setMapKey] = useState<string | undefined>(undefined);
  const [highlightedSlot, setHighlightedSlot] = useState<SlotType | null>(null);
  const [plannerTab, setPlannerTab] = useState<"overview" | "sim">("overview");
  const appliedPending = useRef(false);

  const classes = Object.entries(G?.classes ?? []).map(
    ([className, item]) => ({ className, ...item } as SelectedCharacterClass),
  );

  useEffect(() => {
    if (!G || appliedPending.current) return;
    const pending = takePendingGearPlannerLoadout();
    if (!pending) return;
    appliedPending.current = true;
    const classList = Object.entries(G.classes ?? []).map(
      ([className, item]) => ({ className, ...item } as SelectedCharacterClass),
    );
    setLevel(pending.data.level);
    setGear(cloneLoadoutGear(pending.data.gear));
    setSelectedClass(classList.find((c) => c.className === pending.data.classKey));
  }, [G]);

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
  });

  if (!G) {
    return <>WAITING!</>;
  }

  const onLevelSliderChange = (_event: Event, value: number | number[]) => {
    if (typeof value === "number") {
      setLevel(value);
    }
  };

  const onLoadSavedLoadout = (_name: string, data: SavedLoadout) => {
    appliedPending.current = true;
    setLevel(data.level);
    setGear(cloneLoadoutGear(data.gear));
    setSelectedClass(classes.find((c) => c.className === data.classKey));
  };

  return (
    <Container maxWidth="xl" sx={{ py: 2 }}>
      <Stack spacing={2}>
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
        <Grid container spacing={2} alignItems="flex-start">
          <Grid item xs={12} md={4} lg={3}>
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
          </Grid>
          <Grid item xs={12} md={8} lg={9}>
            <Tabs
              value={plannerTab}
              onChange={(_, v) => setPlannerTab(v)}
              sx={{ mb: 1.5, borderBottom: 1, borderColor: "divider" }}
            >
              <Tab value="overview" label="Stats & Vs Monster" />
              <Tab value="sim" label="Advanced Combat Sim" />
            </Tabs>
            {plannerTab === "overview" ? (
              <StatsPanel
                selectedCharacterClass={selectedClass}
                level={level}
                gear={gear}
                mapKey={mapKey}
                targetMonster={targetMonster}
                onTargetMonsterChange={setTargetMonster}
                onOpenAdvancedSim={() => setPlannerTab("sim")}
                onHighlightSlot={setHighlightedSlot}
              />
            ) : (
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
              />
            )}
          </Grid>
        </Grid>
        <Info />
      </Stack>
    </Container>
  );
}
