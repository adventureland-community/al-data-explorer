import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ShieldIcon from "@mui/icons-material/Shield";
import SpeedIcon from "@mui/icons-material/Speed";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  Typography,
  FormControlLabel,
  TextField,
  Switch,
  Slider,
} from "@mui/material";
import { ItemInfo, ItemKey, MonsterKey, SlotType } from "typed-adventureland";
import { useMemo, useState } from "react";

import { CustomGData } from "../GDataContext";
import { CombatSimResults } from "./CombatSimResults";
import {
  DpsBreakdown,
  chargeBuffFrequencyBonus,
  collectGearAbilities,
  collectSplashIntensities,
  estimateIncomingDps,
  estimateStatWeights,
  estimateTotalDps,
  mainhandWtypeFromGear,
  mapsWithProcMultipliers,
  monsterSpawnConditionLines,
  monsterToCombatEntityFromG,
  splashRadiusFromIntensity,
  paladinMshieldEligible,
  resolveCombatStatsFromLoadout,
  type SplashSecondaryTarget,
  fearFromTargetPack,
} from "../gameData/combat";
import { collectSkillUtilityDebuffSchedules } from "../gameData/combat/timedSkillRotation";
import type { MonsterAbilityDef } from "../gameData/combat/monsterAbilityIncoming";
import { formatCharacterStatValue } from "../gameData/prettyNumbers";
import { LoadoutClassDef } from "../gameData/loadoutStats";
import { SelectedCharacterClass } from "../GearPlanner/types";
import { MonsterTargetPicker } from "./MonsterTargetPicker";
import { CombatSimIncoming } from "./CombatSimIncoming";
import { CombatSimOutgoingControls } from "./CombatSimOutgoingControls";
import { useCombatSimOutgoingState } from "./useCombatSimOutgoingState";
import { type PotionSimConfig, SHORTCUT_MP_POTION_KEY } from "../gameData/combat/potionsAndElixirs";
import { resolvePlayerConditionKeys } from "../gameData/combat/playerConditions";

export type CombatSimPanelProps = {
  G: CustomGData;
  characterClass?: SelectedCharacterClass | LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
  /** Controlled target (shared between outgoing / incoming). */
  targetMonster?: MonsterKey;
  onTargetMonsterChange?: (key: MonsterKey) => void;
  splashTargetCount?: number;
  onSplashTargetCountChange?: (count: number) => void;
  assumeChargeBuffs?: boolean;
  onAssumeChargeBuffsChange?: (value: boolean) => void;
  useSkillRotation?: boolean;
  onUseSkillRotationChange?: (value: boolean) => void;
  assumeMarked?: boolean;
  onAssumeMarkedChange?: (value: boolean) => void;
  assumeFieldgenDampening?: boolean;
  onAssumeFieldgenDampeningChange?: (value: boolean) => void;
  assumeConsumables?: boolean;
  onAssumeConsumablesChange?: (value: boolean) => void;
  assumeMpPotions?: boolean;
  onAssumeMpPotionsChange?: (value: boolean) => void;
  potionSim?: PotionSimConfig;
  onPotionSimChange?: (value: PotionSimConfig) => void;
  assumeWithdrawal?: boolean;
  onAssumeWithdrawalChange?: (value: boolean) => void;
  assumePlayerInvincible?: boolean;
  onAssumePlayerInvincibleChange?: (value: boolean) => void;
  skillInventory?: string[];
  onSkillInventoryChange?: (items: string[]) => void;
  throwItem?: string;
  onThrowItemChange?: (item: string) => void;
  targetStripConditionCount?: number;
  onTargetStripConditionCountChange?: (count: number) => void;
  playerGold?: number;
  onPlayerGoldChange?: (gold: number) => void;
  comboStacks?: number;
  onComboStacksChange?: (count: number) => void;
  konamiSkin?: boolean;
  onKonamiSkinChange?: (value: boolean) => void;
  konamiTargetLock?: MonsterKey;
  onKonamiTargetLockChange?: (key: MonsterKey) => void;
  /** undefined = auto (paladin + rotation); true/false = explicit override */
  assumeMshield?: boolean;
  onAssumeMshieldChange?: (value: boolean) => void;
  /** G.maps key for freeze/poison/burn proc multipliers */
  mapKey?: string;
  onMapKeyChange?: (key: string | undefined) => void;
  /** Monster instance level for calculate_monster_stats attack/freq scaling (default 1). */
  monsterLevel?: number;
  onMonsterLevelChange?: (level: number) => void;
  /** Soft grow-pack level multipliers (server map_def.grow). */
  monsterGrow?: boolean;
  onMonsterGrowChange?: (grow: boolean) => void;
  /** Server E.schedule.night — monster speed ×0.7 (longer chase). */
  assumeNightSchedule?: boolean;
  onAssumeNightScheduleChange?: (value: boolean) => void;
  /**
   * Server player.cruise upper speed cap (`min(speed, cruise || 200000)`).
   * Undefined = default (no practical cap).
   */
  cruiseSpeed?: number;
  onCruiseSpeedChange?: (speed: number | undefined) => void;
};

export type CombatSimPanelCompactProps = CombatSimPanelProps & {
  compact?: boolean;
};

function StatRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto",
        gap: 1,
        py: 0.35,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        fontSize: 12,
      }}
    >
      <Typography variant="caption" color="text.secondary" title={hint} noWrap>
        {label}
      </Typography>
      <Typography variant="caption" fontWeight={600} sx={{ whiteSpace: "nowrap" }}>
        {value}
      </Typography>
    </Box>
  );
}

function HeroDps({ value, label }: { value: number; label: string }) {
  return (
    <Box
      sx={{
        textAlign: "center",
        py: 1.5,
        px: 1,
        borderRadius: 1,
        bgcolor: "action.hover",
        border: 1,
        borderColor: "divider",
      }}
    >
      <Typography
        variant="h4"
        component="div"
        sx={{
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
          fontWeight: 700,
          lineHeight: 1.1,
          color: "primary.light",
        }}
      >
        {value.toFixed(1)}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ letterSpacing: 1 }}>
        {label}
      </Typography>
    </Box>
  );
}

function CombatStatChips({ stats }: { stats: ReturnType<typeof resolveCombatStatsFromLoadout> }) {
  const chips = [
    { label: "attack", value: stats.attack },
    { label: "frequency", value: stats.frequency },
    { label: "range", value: stats.range },
    { label: "speed", value: stats.speed },
    { label: "reflection", value: stats.reflection },
    stats.damage_type === "physical"
      ? { label: "apiercing", value: stats.apiercing }
      : { label: "rpiercing", value: stats.rpiercing },
    { label: "crit", value: stats.crit },
  ].filter((c) => c.value != null && c.value !== 0);

  if (chips.length === 0) return null;

  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
      {chips.map((chip) => (
        <Chip
          key={chip.label}
          size="small"
          variant="outlined"
          label={`${chip.label} ${formatCharacterStatValue(chip.label as never, chip.value ?? 0)}`}
          sx={{ fontFamily: "ui-monospace, monospace", fontSize: 11 }}
        />
      ))}
    </Box>
  );
}

function DpsResults({
  G,
  breakdown,
  targetName,
  compact,
}: {
  G: CustomGData;
  breakdown: DpsBreakdown;
  targetName: string;
  compact?: boolean;
}) {
  if (!compact) {
    return <CombatSimResults G={G} breakdown={breakdown} targetName={targetName} />;
  }
  return (
    <Box sx={{ mt: 1 }}>
      <HeroDps value={breakdown.totalDps} label={`TOTAL DPS vs ${targetName}`} />
    </Box>
  );
}

/** Deterministic RNG for auto-run Event sim; Re-simulate bumps the seed. */
function makeCombatSimRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function computeBreakdown(args: {
  characterClass: SelectedCharacterClass | LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
  G: CustomGData;
  targetEntity: ReturnType<typeof monsterToCombatEntityFromG>;
  simMode: "formulation" | "event";
  splashTargetCount: number;
  assumeChargeBuffs: boolean;
  useSkillRotation: boolean;
  comboStacks: number;
  konamiSkin: boolean;
  konamiTargetLock?: MonsterKey;
  assumeMarked: boolean;
  assumeFieldgenDampening: boolean;
  assumeNightSchedule: boolean;
  assumeConsumables: boolean;
  potionSim: PotionSimConfig;
  assumeWithdrawal: boolean;
  assumeHardshell: boolean;
  assumeReflection: boolean;
  assumeMerchantStand: boolean;
  assumeInvis: boolean;
  assumeDash: boolean;
  assumePlayerInvincible: boolean;
  assumeMonsterRbuff: boolean;
  assumeMshield?: boolean;
  skillInventory: string[];
  throwItem: string;
  targetStripConditionCount: number;
  playerGold: number;
  cruiseSpeed?: number;
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  targetMonsterKey?: MonsterKey;
  mapKey?: string;
  splashSecondaryTargets?: SplashSecondaryTarget[];
  sugarrushWeaponSwap?: import("../gameData/combat/totalDpsTypes").SugarrushWeaponSwapConfig;
  durationMs?: number;
  monsterLevel?: number;
  monsterGrow?: boolean;
  /** Event-sim RNG; omit for Math.random inside the timeline. */
  rng?: () => number;
}): DpsBreakdown {
  const {
    characterClass,
    level,
    gear,
    G,
    targetEntity,
    simMode,
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeNightSchedule,
    assumeConsumables,
    potionSim,
    assumeWithdrawal,
    assumeHardshell,
    assumeReflection,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumePlayerInvincible,
    assumeMonsterRbuff,
    assumeMshield,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    cruiseSpeed,
    comboStacks,
    konamiSkin,
    konamiTargetLock,
    monsterAbilities,
    targetMonsterKey,
    mapKey,
    splashSecondaryTargets,
    sugarrushWeaponSwap,
    durationMs,
    monsterLevel,
    monsterGrow,
    rng,
  } = args;
  const statsBase = resolveCombatStatsFromLoadout({
    characterClass,
    level,
    gear,
    G,
    playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
      assumeMonsterRbuff,
      targetMonsterKey,
      assumeHardshell,
      assumeReflection,
    }),
    mapKey,
    assumePlayerInvincible,
    cruiseSpeed,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumeKonamiTskin: konamiSkin,
  });
  const fearStacks = fearFromTargetPack({
    splashTargetCount,
    targetDamageType: targetEntity.damage_type,
    courage: statsBase.courage,
    mcourage: statsBase.mcourage,
    pcourage: statsBase.pcourage,
  }).fear;
  const stats =
    fearStacks > 0
      ? resolveCombatStatsFromLoadout({
          characterClass,
          level,
          gear,
          G,
          playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
            assumeMonsterRbuff,
            targetMonsterKey,
            assumeHardshell,
            assumeReflection,
          }),
          mapKey,
          assumePlayerInvincible,
          fearStacks,
          cruiseSpeed,
          assumeMerchantStand,
          assumeInvis,
          assumeDash,
          assumeKonamiTskin: konamiSkin,
        })
      : statsBase;
  const skillOpts = {
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeNightSchedule,
    assumeConsumables,
    potionSim,
    inventory: assumeConsumables ? undefined : skillInventory,
    assumeMpPotions:
      potionSim.enabled && potionSim.mpPotion === SHORTCUT_MP_POTION_KEY ? true : undefined,
    throwItem: throwItem || undefined,
    targetStripConditionCount:
      targetStripConditionCount > 0 ? targetStripConditionCount : undefined,
    playerGold: playerGold > 0 ? playerGold : undefined,
    comboStacks,
    playerLevel: level,
    mainhandWtype: mainhandWtypeFromGear(gear, G),
    playerMp: stats.mp,
    playerAttackMpCost: stats.mp_cost,
    mpReduction: stats.mp_reduction,
    konamiSkin: konamiSkin || undefined,
    konamiTargetLock: konamiSkin ? konamiTargetLock ?? targetMonsterKey : undefined,
    splashSecondaryTargets,
    assumeMshield,
    monsterLevel,
    monsterGrow,
  };
  const simOpts =
    simMode === "event"
      ? {
          mode: "event" as const,
          durationMs: durationMs ?? 30_000,
          classKey: characterClass.className,
          splashTargetCount,
          assumeChargeBuffs,
          assumePlayerInvincible,
          ...skillOpts,
          monsterAbilities,
          targetMonsterKey,
          mapKey,
          playerAuraResolveContext: { characterClass, level, gear },
          sugarrushWeaponSwap,
          rng,
        }
      : {
          mode: "formulation" as const,
          classKey: characterClass.className,
          splashTargetCount,
          assumeChargeBuffs,
          assumePlayerInvincible,
          ...skillOpts,
          monsterAbilities,
          targetMonsterKey,
          mapKey,
          playerAuraResolveContext: { characterClass, level, gear },
        };
  return estimateTotalDps(stats, targetEntity, G, gear, simOpts);
}

export function CombatSimPanel({
  G,
  characterClass,
  level,
  gear,
  compact = false,
  targetMonster: targetMonsterProp,
  onTargetMonsterChange,
  splashTargetCount: splashProp,
  onSplashTargetCountChange,
  assumeChargeBuffs: chargeBuffProp,
  onAssumeChargeBuffsChange,
  useSkillRotation: skillRotationProp,
  onUseSkillRotationChange,
  assumeMarked: markedProp,
  onAssumeMarkedChange,
  assumeFieldgenDampening: fieldgenProp,
  onAssumeFieldgenDampeningChange,
  assumeConsumables: consumablesProp,
  onAssumeConsumablesChange,
  assumeMpPotions,
  onAssumeMpPotionsChange,
  potionSim: potionSimProp,
  onPotionSimChange,
  assumeWithdrawal: withdrawalProp,
  onAssumeWithdrawalChange,
  assumePlayerInvincible: invincibleProp,
  onAssumePlayerInvincibleChange,
  skillInventory: inventoryProp,
  onSkillInventoryChange,
  throwItem: throwItemProp,
  onThrowItemChange,
  targetStripConditionCount: stripProp,
  onTargetStripConditionCountChange,
  playerGold: goldProp,
  onPlayerGoldChange,
  comboStacks: comboProp,
  onComboStacksChange,
  konamiSkin: konamiSkinProp,
  onKonamiSkinChange,
  konamiTargetLock: konamiTargetLockProp,
  onKonamiTargetLockChange,
  assumeMshield: mshieldProp,
  onAssumeMshieldChange,
  mapKey: mapKeyProp,
  onMapKeyChange,
  monsterLevel: monsterLevelProp,
  onMonsterLevelChange,
  monsterGrow: monsterGrowProp,
  onMonsterGrowChange,
  assumeNightSchedule: nightProp,
  onAssumeNightScheduleChange,
  cruiseSpeed: cruiseProp,
  onCruiseSpeedChange,
}: CombatSimPanelCompactProps) {
  const [internalTarget, setInternalTarget] = useState<MonsterKey>("ent");
  const targetMonster = targetMonsterProp ?? internalTarget;
  const setTargetMonster = onTargetMonsterChange ?? setInternalTarget;
  const [internalMapKey, setInternalMapKey] = useState<string | undefined>(undefined);
  const mapKeyControlled = onMapKeyChange != null;
  const mapKey = mapKeyControlled
    ? mapKeyProp
    : mapKeyProp !== undefined
    ? mapKeyProp
    : internalMapKey;
  const setMapKey = onMapKeyChange ?? setInternalMapKey;
  const [internalMonsterLevel, setInternalMonsterLevel] = useState(1);
  const monsterLevel = monsterLevelProp ?? internalMonsterLevel;
  const setMonsterLevel = onMonsterLevelChange ?? setInternalMonsterLevel;
  const [internalMonsterGrow, setInternalMonsterGrow] = useState(false);
  const monsterGrow = monsterGrowProp ?? internalMonsterGrow;
  const setMonsterGrow = onMonsterGrowChange ?? setInternalMonsterGrow;
  const [internalNightSchedule, setInternalNightSchedule] = useState(false);
  const assumeNightSchedule = nightProp ?? internalNightSchedule;
  const setAssumeNightSchedule = onAssumeNightScheduleChange ?? setInternalNightSchedule;
  const [internalCruiseSpeed, setInternalCruiseSpeed] = useState<number | undefined>(undefined);
  const cruiseSpeed = cruiseProp ?? internalCruiseSpeed;
  const setCruiseSpeed = onCruiseSpeedChange ?? setInternalCruiseSpeed;
  const procMaps = useMemo(() => mapsWithProcMultipliers(G), [G]);

  const [eventDurationMs, setEventDurationMs] = useState(30_000);
  const [eventSeed, setEventSeed] = useState(0);
  const [tab, setTab] = useState<"settings" | "results" | "incoming">("settings");
  const [statWeightsOpen, setStatWeightsOpen] = useState(false);
  const [sugarSwapItemKey, setSugarSwapItemKey] = useState<string>("");
  const [sugarSwapLevel, setSugarSwapLevel] = useState<number>(7);
  const [sugarSwapDelayMs, setSugarSwapDelayMs] = useState<number>(100);
  const [internalMshieldOverride, setInternalMshieldOverride] = useState<boolean | undefined>(
    undefined,
  );
  const assumeMshield = mshieldProp ?? internalMshieldOverride;
  const setAssumeMshield = onAssumeMshieldChange ?? setInternalMshieldOverride;

  const monster = G.monsters[targetMonster];
  const targetEntity = useMemo(
    () =>
      monsterToCombatEntityFromG(G, monster, {
        level: monsterLevel,
        mapKey,
        grow: monsterGrow,
      }),
    [G, monster, monsterLevel, mapKey, monsterGrow],
  );

  const { state: outgoingState, actions: outgoingActions } = useCombatSimOutgoingState({
    G,
    characterClass: characterClass!,
    targetMonster,
    targetEntity,
    splashTargetCount: splashProp,
    onSplashTargetCountChange,
    assumeChargeBuffs: chargeBuffProp,
    onAssumeChargeBuffsChange,
    useSkillRotation: skillRotationProp,
    onUseSkillRotationChange,
    assumeMarked: markedProp,
    onAssumeMarkedChange,
    assumeFieldgenDampening: fieldgenProp,
    onAssumeFieldgenDampeningChange,
    assumeConsumables: consumablesProp,
    onAssumeConsumablesChange,
    assumeMpPotions,
    onAssumeMpPotionsChange,
    potionSim: potionSimProp,
    onPotionSimChange,
    assumeWithdrawal: withdrawalProp,
    onAssumeWithdrawalChange,
    assumePlayerInvincible: invincibleProp,
    onAssumePlayerInvincibleChange,
    skillInventory: inventoryProp,
    onSkillInventoryChange,
    throwItem: throwItemProp,
    onThrowItemChange,
    targetStripConditionCount: stripProp,
    onTargetStripConditionCountChange,
    playerGold: goldProp,
    onPlayerGoldChange,
    comboStacks: comboProp,
    onComboStacksChange,
    konamiSkin: konamiSkinProp,
    onKonamiSkinChange,
    konamiTargetLock: konamiTargetLockProp,
    onKonamiTargetLockChange,
  });

  const {
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeConsumables,
    potionSim,
    assumeWithdrawal,
    assumeHardshell,
    assumeReflection,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumePlayerInvincible,
    assumeMonsterRbuff,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    comboStacks,
    konamiSkin,
    effectiveKonamiTargetLock,
    splashSecondaryTargets,
  } = outgoingState;

  const assumedFullUptimeConditions = useMemo(
    () => [
      ...(assumeHardshell ? (["hardshell"] as const) : []),
      ...(assumeReflection ? (["reflection"] as const) : []),
    ],
    [assumeHardshell, assumeReflection],
  );

  const combatStats = useMemo(() => {
    if (!characterClass) return null;
    const base = resolveCombatStatsFromLoadout({
      characterClass,
      level,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
        assumeMonsterRbuff,
        targetMonsterKey: targetMonster,
        assumeHardshell,
        assumeReflection,
      }),
      mapKey,
      assumePlayerInvincible,
      cruiseSpeed,
      assumeMerchantStand,
      assumeInvis,
      assumeDash,
      assumeKonamiTskin: konamiSkin,
    });
    const fearStacks = fearFromTargetPack({
      splashTargetCount,
      targetDamageType: (monster.damage_type ?? "physical") as "physical" | "magical" | "pure",
      courage: base.courage,
      mcourage: base.mcourage,
      pcourage: base.pcourage,
    }).fear;
    if (!(fearStacks > 0)) return base;
    return resolveCombatStatsFromLoadout({
      characterClass,
      level,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
        assumeMonsterRbuff,
        targetMonsterKey: targetMonster,
        assumeHardshell,
        assumeReflection,
      }),
      mapKey,
      assumePlayerInvincible,
      fearStacks,
      cruiseSpeed,
      assumeMerchantStand,
      assumeInvis,
      assumeDash,
      assumeKonamiTskin: konamiSkin,
    });
  }, [
    characterClass,
    gear,
    G,
    level,
    assumeWithdrawal,
    assumeHardshell,
    assumeReflection,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    konamiSkin,
    assumePlayerInvincible,
    assumeMonsterRbuff,
    targetMonster,
    mapKey,
    splashTargetCount,
    monster.damage_type,
    cruiseSpeed,
  ]);

  const splashRadiusHint = useMemo(() => {
    if (!characterClass || !combatStats) return null;
    const intensities = collectSplashIntensities(
      gear,
      G,
      characterClass.className,
      combatStats.damage_type,
    );
    if (intensities.length === 0) return null;
    const maxIntensity = Math.max(...intensities.map((row) => row.intensity));
    return splashRadiusFromIntensity(maxIntensity);
  }, [characterClass, combatStats, gear, G]);

  const hasSugarrushGear = useMemo(() => {
    if (!characterClass) return false;
    return Boolean(collectGearAbilities(gear, G, characterClass.className).sugarrush);
  }, [characterClass, gear, G]);

  const swapWeaponOptions = useMemo(() => {
    if (!hasSugarrushGear || !characterClass) return [];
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
  }, [G.items, characterClass, hasSugarrushGear]);

  const sugarrushWeaponSwap = useMemo(() => {
    if (!hasSugarrushGear || !characterClass || !sugarSwapItemKey) return undefined;
    const swapDef = G.items[sugarSwapItemKey as ItemKey];
    if (!swapDef) return undefined;
    const swapGear: { [slot in SlotType]?: ItemInfo } = {
      ...gear,
      mainhand: { name: sugarSwapItemKey as ItemKey, level: sugarSwapLevel },
    };
    const swapSource = resolveCombatStatsFromLoadout({
      characterClass,
      level,
      gear: swapGear,
      G,
      mapKey,
    });
    return {
      source: swapSource,
      gear: swapGear,
      label: `${swapDef.name ?? sugarSwapItemKey} +${sugarSwapLevel}`,
      swapDelayMs: sugarSwapDelayMs,
    };
  }, [
    G,
    characterClass,
    gear,
    hasSugarrushGear,
    level,
    mapKey,
    sugarSwapDelayMs,
    sugarSwapItemKey,
    sugarSwapLevel,
  ]);

  const breakdown = useMemo(() => {
    if (!characterClass) return null;
    const bd = computeBreakdown({
      characterClass,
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
      assumeNightSchedule,
      assumeConsumables,
      potionSim,
      assumeWithdrawal,
      assumeHardshell,
      assumeReflection,
      assumeMerchantStand,
      assumeInvis,
      assumeDash,
      assumePlayerInvincible,
      assumeMonsterRbuff,
      assumeMshield,
      skillInventory,
      throwItem,
      targetStripConditionCount,
      playerGold,
      cruiseSpeed,
      comboStacks,
      konamiSkin,
      konamiTargetLock: effectiveKonamiTargetLock,
      monsterAbilities: monster.abilities as Record<string, MonsterAbilityDef> | undefined,
      targetMonsterKey: targetMonster,
      mapKey,
      splashSecondaryTargets,
      sugarrushWeaponSwap,
      durationMs: eventDurationMs,
      monsterLevel,
      monsterGrow,
      rng: makeCombatSimRng(eventSeed),
    });
    const spawnLines = monsterSpawnConditionLines(G, monster);
    if (!bd || spawnLines.length === 0) return bd;
    return { ...bd, debuffLines: [...(bd.debuffLines ?? []), ...spawnLines] };
  }, [
    characterClass,
    gear,
    G,
    level,
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeNightSchedule,
    assumeConsumables,
    potionSim,
    assumeWithdrawal,
    assumeHardshell,
    assumeReflection,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumePlayerInvincible,
    assumeMonsterRbuff,
    assumeMshield,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    cruiseSpeed,
    comboStacks,
    konamiSkin,
    effectiveKonamiTargetLock,
    targetEntity,
    targetMonster,
    mapKey,
    monster,
    splashSecondaryTargets,
    eventDurationMs,
    monsterLevel,
    monsterGrow,
    sugarrushWeaponSwap,
    eventSeed,
  ]);

  const incoming = useMemo(() => {
    if (!combatStats || !characterClass || tab !== "incoming") return null;
    let playerHitFrequency = combatStats.frequency ?? 0;
    const playerAbilities = collectGearAbilities(gear, G, characterClass.className);
    if (assumeChargeBuffs) {
      playerHitFrequency += chargeBuffFrequencyBonus(playerAbilities, G);
    }
    return estimateIncomingDps(
      monsterToCombatEntityFromG(G, monster, {
        level: monsterLevel,
        mapKey,
        grow: monsterGrow,
      }),
      combatStats,
      {
        G,
        potionSim,
        assumeMshield,
        abilities: monster.abilities as
          | Record<
              string,
              { cooldown?: number; heal?: number; damage?: number; amount?: number; pure?: boolean }
            >
          | undefined,
        playerAbilities,
        playerHitFrequency,
        playerStun: combatStats.stun,
        playerDamageType: combatStats.damage_type,
        useSkillRotation,
        skillUtilityDebuffs: collectSkillUtilityDebuffSchedules(G, {
          classKey: characterClass.className,
          playerLevel: level,
          mainhandWtype: mainhandWtypeFromGear(gear, G),
          playerMp: combatStats.mp,
          playerAttackMpCost: combatStats.mp_cost,
          mpReduction: combatStats.mp_reduction,
          assumeConsumables,
          inventory: assumeConsumables ? undefined : skillInventory,
          gear,
        }),
        classKey: characterClass.className,
        playerLevel: level,
        playerMp: combatStats.mp,
        playerStats: combatStats,
        assumedFullUptimeConditions:
          assumedFullUptimeConditions.length > 0 ? assumedFullUptimeConditions : undefined,
        assumeConsumables,
        inventory: assumeConsumables ? undefined : skillInventory,
        gear,
        targetMonsterKey: targetMonster,
        mapKey,
        playerGold: playerGold > 0 ? playerGold : undefined,
        assumeFieldgenDampening,
        assumeNightSchedule,
        monsterLevel,
        monsterGrow,
        mode: "event",
        durationMs: eventDurationMs,
        rng: () => 0.5,
        splashTargetCount,
      },
    );
  }, [
    combatStats,
    monster,
    G,
    potionSim,
    characterClass,
    gear,
    assumeChargeBuffs,
    useSkillRotation,
    assumeConsumables,
    skillInventory,
    level,
    assumeMshield,
    assumeFieldgenDampening,
    assumeNightSchedule,
    assumedFullUptimeConditions,
    targetMonster,
    mapKey,
    playerGold,
    monsterLevel,
    monsterGrow,
    eventDurationMs,
    splashTargetCount,
    tab,
  ]);

  const statWeights = useMemo(() => {
    if (!characterClass || compact || !statWeightsOpen) return [];
    return estimateStatWeights({
      characterClass,
      level,
      gear,
      G,
      target: targetEntity,
      classKey: characterClass.className,
    }).slice(0, 8);
  }, [characterClass, compact, gear, G, level, statWeightsOpen, targetEntity]);

  const runEventSim = () => {
    setEventSeed((s) => s + 1);
  };

  if (!characterClass) {
    return (
      <Paper variant="outlined" sx={{ p: compact ? 1.5 : 2, bgcolor: "background.default" }}>
        <Typography variant="body2" color="text.secondary">
          Select a class to estimate DPS.
        </Typography>
      </Paper>
    );
  }

  const incomingPanel = incoming && combatStats && (
    <CombatSimIncoming
      G={G}
      incoming={incoming}
      playerHp={combatStats.hp ?? 0}
      monsterName={monster.name ?? targetMonster}
      manaShield={{
        checked:
          assumeMshield ??
          Boolean(useSkillRotation && paladinMshieldEligible(G, characterClass.className)),
        auto:
          assumeMshield == null &&
          Boolean(useSkillRotation && paladinMshieldEligible(G, characterClass.className)),
        onChange: setAssumeMshield,
      }}
    />
  );

  return (
    <Paper
      variant="outlined"
      sx={{
        p: compact ? 1.5 : 2,
        bgcolor: "background.default",
        borderColor: "divider",
      }}
    >
      <Stack spacing={1.25}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <SpeedIcon fontSize="small" color="primary" />
          <Typography variant="subtitle2">Combat sim</Typography>
        </Box>

        {compact ? (
          <>
            <MonsterTargetPicker G={G} value={targetMonster} onChange={setTargetMonster} />
            {breakdown && (
              <DpsResults
                G={G}
                breakdown={breakdown}
                targetName={monster.name ?? targetMonster}
                compact
              />
            )}
          </>
        ) : (
          <Stack spacing={1.5}>
            <Box
              sx={{
                display: "grid",
                gap: 1.25,
                gridTemplateColumns: {
                  xs: "1fr",
                  sm: "auto 1fr auto",
                },
                alignItems: "center",
              }}
            >
              <Button
                variant="contained"
                size="small"
                startIcon={<AutoFixHighIcon />}
                onClick={runEventSim}
                sx={{ justifySelf: { sm: "start" } }}
              >
                Re-simulate ({eventDurationMs / 1000}s)
              </Button>
              {breakdown && (
                <Box sx={{ gridColumn: { xs: "1", sm: "3" }, minWidth: 140 }}>
                  <HeroDps
                    value={breakdown.totalDps}
                    label={`TOTAL DPS vs ${monster.name ?? targetMonster}`}
                  />
                </Box>
              )}
            </Box>
            {combatStats && <CombatStatChips stats={combatStats} />}
            <Tabs
              value={tab}
              onChange={(_, v) => setTab(v)}
              variant="fullWidth"
              sx={{ minHeight: 36, "& .MuiTab-root": { minHeight: 36, py: 0.5 } }}
            >
              <Tab value="settings" label="Settings" />
              <Tab value="results" label="Results" />
              <Tab value="incoming" label="Incoming" />
            </Tabs>
            {tab === "settings" && (
              <CombatSimOutgoingControls
                G={G}
                characterClass={characterClass}
                gear={gear}
                targetMonster={targetMonster}
                compact={compact}
                state={outgoingState}
                actions={outgoingActions}
                splashRadiusHint={splashRadiusHint}
                encounterSlot={
                  <Stack spacing={1.25} sx={{ mb: 1 }}>
                    <MonsterTargetPicker G={G} value={targetMonster} onChange={setTargetMonster} />
                    {hasSugarrushGear && (
                      <Box
                        sx={{
                          p: 1,
                          borderRadius: 1,
                          border: 1,
                          borderColor: "divider",
                          bgcolor: "action.hover",
                        }}
                      >
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          fontWeight={600}
                          display="block"
                          sx={{ mb: 0.75 }}
                        >
                          Sugar Rush weapon swap (while active)
                        </Typography>
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                          <FormControl size="small" sx={{ flex: 2 }}>
                            <InputLabel id="sugar-swap-weapon-label">Swap mainhand</InputLabel>
                            <Select
                              labelId="sugar-swap-weapon-label"
                              label="Swap mainhand"
                              value={sugarSwapItemKey}
                              onChange={(e) => setSugarSwapItemKey(e.target.value as string)}
                            >
                              <MenuItem value="">
                                <em>None (keep current weapon)</em>
                              </MenuItem>
                              {swapWeaponOptions.map((opt) => (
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
                            value={sugarSwapLevel}
                            disabled={!sugarSwapItemKey}
                            inputProps={{ min: 0, max: 12, step: 1 }}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              setSugarSwapLevel(
                                Number.isFinite(n) ? Math.max(0, Math.min(12, Math.floor(n))) : 0,
                              );
                            }}
                            sx={{ width: { xs: "100%", sm: 84 } }}
                          />
                          <TextField
                            size="small"
                            type="number"
                            label="Delay (ms)"
                            value={sugarSwapDelayMs}
                            disabled={!sugarSwapItemKey}
                            inputProps={{ min: 0, max: 2000, step: 50 }}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              setSugarSwapDelayMs(Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);
                            }}
                            sx={{ width: { xs: "100%", sm: 105 } }}
                          />
                        </Stack>
                      </Box>
                    )}
                    <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
                      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
                        <Typography variant="caption" color="text.secondary">
                          Advanced encounter &amp; server rules
                        </Typography>
                      </AccordionSummary>
                      <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
                        <Stack spacing={1.25}>
                          <Box
                            sx={{
                              display: "grid",
                              gap: 1.25,
                              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                            }}
                          >
                            <TextField
                              size="small"
                              type="number"
                              label="Monster level"
                              value={monsterLevel}
                              inputProps={{ min: 1, max: 100, step: 1 }}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                setMonsterLevel(
                                  Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1,
                                );
                              }}
                              helperText="Server caps combat scaling at level 12"
                            />
                            {procMaps.length > 0 && (
                              <FormControl size="small" fullWidth>
                                <InputLabel id="combat-sim-map-label">Map (proc rates)</InputLabel>
                                <Select
                                  labelId="combat-sim-map-label"
                                  label="Map (proc rates)"
                                  value={mapKey ?? ""}
                                  onChange={(e) => {
                                    const v = e.target.value as string;
                                    setMapKey(v || undefined);
                                  }}
                                >
                                  <MenuItem value="">
                                    <em>Default (1× freeze/poison/burn)</em>
                                  </MenuItem>
                                  {procMaps.map((row) => (
                                    <MenuItem key={row.key} value={row.key}>
                                      {row.name} · freeze {row.multipliers.freeze}× · burn{" "}
                                      {row.multipliers.burn}×
                                      {row.multipliers.poison !== 1
                                        ? ` · poison ${row.multipliers.poison}×`
                                        : ""}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            )}
                          </Box>
                          <FormControlLabel
                            control={
                              <Switch
                                size="small"
                                checked={monsterGrow}
                                onChange={(_, checked) => setMonsterGrow(checked)}
                              />
                            }
                            label="Grow-pack scaling"
                          />
                          <FormControlLabel
                            control={
                              <Switch
                                size="small"
                                checked={assumeNightSchedule}
                                onChange={(_, checked) => setAssumeNightSchedule(checked)}
                              />
                            }
                            label="Night schedule (monster speed ×0.7)"
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>
                  </Stack>
                }
                otherSlot={
                  <Stack spacing={1}>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Fight duration: {eventDurationMs / 1000}s · Event sim iteration length
                    </Typography>
                    <Slider
                      size="small"
                      min={5}
                      max={120}
                      step={5}
                      value={eventDurationMs / 1000}
                      aria-label="Fight duration"
                      valueLabelDisplay="auto"
                      valueLabelFormat={(s) => `${s}s`}
                      onChange={(_, v) => {
                        setEventDurationMs((v as number) * 1000);
                      }}
                    />
                    <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
                      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
                        <Typography variant="caption" color="text.secondary">
                          Advanced server caps
                        </Typography>
                      </AccordionSummary>
                      <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
                        <TextField
                          size="small"
                          fullWidth
                          type="number"
                          label="Cruise speed cap"
                          helperText="Server cruise() upper bound · empty = uncapped (200000)"
                          value={cruiseSpeed ?? ""}
                          inputProps={{ min: 5, step: 1 }}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              setCruiseSpeed(undefined);
                              return;
                            }
                            const n = Number(raw);
                            if (!Number.isFinite(n) || n <= 0) {
                              setCruiseSpeed(undefined);
                              return;
                            }
                            setCruiseSpeed(Math.round(n));
                          }}
                        />
                      </AccordionDetails>
                    </Accordion>
                  </Stack>
                }
              />
            )}
            {tab === "results" && breakdown && (
              <DpsResults G={G} breakdown={breakdown} targetName={monster.name ?? targetMonster} />
            )}
            {tab === "results" && !breakdown && (
              <Typography variant="body2" color="text.secondary">
                No estimate yet. Pick a class and gear on the planner, then read Results here.
              </Typography>
            )}
            {tab === "incoming" && incomingPanel}
            {characterClass && !compact && tab === "settings" && (
              <Accordion
                disableGutters
                elevation={0}
                expanded={statWeightsOpen}
                onChange={(_, expanded) => setStatWeightsOpen(expanded)}
                sx={{ bgcolor: "transparent" }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 36, px: 0 }}>
                  <Typography variant="caption" color="text.secondary">
                    Stat weights (DPS per +10)
                  </Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ px: 0, pt: 0 }}>
                  {statWeights.map((row) => (
                    <StatRow
                      key={row.stat}
                      label={row.label}
                      value={`+${row.dpsPer10.toFixed(1)}`}
                      hint={`+${row.dpsPerPoint.toFixed(2)} per point`}
                    />
                  ))}
                </AccordionDetails>
              </Accordion>
            )}
            <Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.75 }}>
              <ShieldIcon sx={{ fontSize: 16, color: "text.secondary", mt: 0.2 }} />
              <Typography variant="caption" color="text.secondary">
                Settings is Encounter / Consumables / Buffs / Other / Rotation. Results is Damage
                through Replay, rolled over the Event sim fight duration you set under Other.
              </Typography>
            </Box>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

/** @deprecated Use CombatSimPanel tabs (Incoming) instead. */
export function IncomingDamagePanel(props: CombatSimPanelProps) {
  const [target, setTarget] = useState<MonsterKey>("ent");
  return (
    <Accordion disableGutters elevation={0} sx={{ mt: 2, bgcolor: "background.default" }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography variant="subtitle2">Legacy incoming panel</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <CombatSimPanel
          {...props}
          compact
          targetMonster={target}
          onTargetMonsterChange={setTarget}
        />
      </AccordionDetails>
    </Accordion>
  );
}
