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
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  Typography,
  Slider,
  FormControlLabel,
  Checkbox,
  TextField,
  Switch,
} from "@mui/material";
import { ItemInfo, MonsterKey, SlotType } from "typed-adventureland";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CustomGData } from "../GDataContext";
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
} from "../gameData/combat";
import { collectSkillUtilityDebuffSchedules } from "../gameData/combat/timedSkillRotation";
import type { MonsterAbilityDef } from "../gameData/combat/monsterAbilityIncoming";
import { formatCharacterStatValue } from "../gameData/prettyNumbers";
import { LoadoutClassDef } from "../gameData/loadoutStats";
import { SelectedCharacterClass } from "../GearPlanner/types";
import { MonsterTargetPicker } from "./MonsterTargetPicker";
import { PotionSimPicker } from "./PotionSimPicker";
import { SkillConsumablePicker } from "./SkillConsumablePicker";
import {
  CombatSimSplashTargetOverrides,
  type SplashDefenseRow,
} from "./CombatSimSplashTargetOverrides";
import {
  DEFAULT_POTION_SIM,
  type PotionSimConfig,
  resolvePotionSimConfig,
  SHORTCUT_MP_POTION_KEY,
} from "../gameData/combat/potionsAndElixirs";
import {
  resolveMonsterRbuffConditionKey,
  resolvePlayerConditionKeys,
} from "../gameData/combat/playerConditions";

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
  assumeConsumables?: boolean;
  onAssumeConsumablesChange?: (value: boolean) => void;
  assumeMpPotions?: boolean;
  onAssumeMpPotionsChange?: (value: boolean) => void;
  potionSim?: PotionSimConfig;
  onPotionSimChange?: (value: PotionSimConfig) => void;
  assumeWithdrawal?: boolean;
  onAssumeWithdrawalChange?: (value: boolean) => void;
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
  breakdown,
  targetName,
  compact,
}: {
  breakdown: DpsBreakdown;
  targetName: string;
  compact?: boolean;
}) {
  return (
    <Box sx={{ mt: 1 }}>
      <HeroDps value={breakdown.totalDps} label={`TOTAL DPS vs ${targetName}`} />

      {!compact && (
        <Box sx={{ mt: 1.25 }}>
          <StatRow label="Auto attack" value={breakdown.autoAttackDps.toFixed(1)} />
          {breakdown.abilityDps > 0 && (
            <StatRow label="Abilities" value={breakdown.abilityDps.toFixed(1)} />
          )}
          {(breakdown.splashDps ?? 0) > 0 && (
            <StatRow label="Splash (nearby)" value={(breakdown.splashDps ?? 0).toFixed(1)} />
          )}
          {breakdown.splashLines?.map((line) => (
            <StatRow
              key={line.key}
              label={`  ${line.label}`}
              value={line.dps.toFixed(1)}
              hint={line.detail}
            />
          ))}
          {breakdown.abilityLines?.map((line) => (
            <StatRow
              key={line.key}
              label={`  ${line.label}`}
              value={line.dps.toFixed(1)}
              hint={line.detail ?? "Estimated ability contribution"}
            />
          ))}
          {breakdown.debuffLines?.map((line) => (
            <StatRow key={line.key} label={`  ${line.label}`} value="—" hint={line.detail} />
          ))}
          {breakdown.sustainLines?.map((line) => (
            <StatRow
              key={line.key}
              label={`  ${line.label}`}
              value={`${line.perSecond.toFixed(1)}/s`}
              hint={line.detail}
            />
          ))}
          {breakdown.riskLines?.map((line) => (
            <StatRow
              key={line.key}
              label={`  ${line.label}`}
              value={
                line.key === "goldsteal" || line.key === "gold"
                  ? `${line.perSecond.toFixed(1)} gold/s`
                  : `${line.perSecond.toFixed(1)}/s`
              }
              hint={line.detail}
            />
          ))}
          {breakdown.unsimulatedEffects?.map((fx) => (
            <StatRow key={fx.key} label={`  ${fx.label}`} value="—" hint={fx.reason} />
          ))}
          <Divider sx={{ my: 0.75 }} />
          <StatRow
            label="Hit damage"
            value={breakdown.hitDamage.toFixed(1)}
            hint="Expected per auto-attack after mitigation"
          />
          <StatRow
            label="Mitigation"
            value={`${(breakdown.mitigationMult * 100).toFixed(1)}%`}
            hint="Damage multiplier after armor/resistance and piercing"
          />
          {breakdown.hitsToKill != null && (
            <StatRow label="Hits to kill" value={String(breakdown.hitsToKill)} />
          )}
          {breakdown.secondsToKill != null && (
            <StatRow
              label="Time to kill"
              value={`${breakdown.secondsToKill.toFixed(1)}s`}
              hint={
                breakdown.monsterHealPerSecond
                  ? `Net of ${breakdown.monsterHealPerSecond.toFixed(0)} monster heal/s`
                  : "HP ÷ total DPS"
              }
            />
          )}
          {breakdown.secondsToKill == null &&
            breakdown.monsterHealPerSecond != null &&
            breakdown.monsterHealPerSecond > 0 && (
              <StatRow
                label="Time to kill"
                value="—"
                hint={`Monster heals ${breakdown.monsterHealPerSecond.toFixed(0)}/s ≥ your DPS`}
              />
            )}
          {breakdown.simDurationMs != null && (
            <StatRow
              label="Sim"
              value={`${breakdown.simIterations ?? 0} hits / ${(
                breakdown.simDurationMs / 1000
              ).toFixed(0)}s`}
            />
          )}
        </Box>
      )}
    </Box>
  );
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
  assumeConsumables: boolean;
  potionSim: PotionSimConfig;
  assumeWithdrawal: boolean;
  assumeMonsterRbuff: boolean;
  skillInventory: string[];
  throwItem: string;
  targetStripConditionCount: number;
  playerGold: number;
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  targetMonsterKey?: MonsterKey;
  mapKey?: string;
  splashSecondaryTargets?: SplashSecondaryTarget[];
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
    assumeConsumables,
    potionSim,
    assumeWithdrawal,
    assumeMonsterRbuff,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    comboStacks,
    konamiSkin,
    konamiTargetLock,
    monsterAbilities,
    targetMonsterKey,
    mapKey,
    splashSecondaryTargets,
  } = args;
  const stats = resolveCombatStatsFromLoadout({
    characterClass,
    level,
    gear,
    G,
    playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
      assumeMonsterRbuff,
      targetMonsterKey,
    }),
    mapKey,
  });
  const skillOpts = {
    useSkillRotation,
    assumeMarked,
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
  };
  const simOpts =
    simMode === "event"
      ? {
          mode: "event" as const,
          durationMs: 30_000,
          classKey: characterClass.className,
          splashTargetCount,
          assumeChargeBuffs,
          ...skillOpts,
          monsterAbilities,
          targetMonsterKey,
          mapKey,
          playerAuraResolveContext: { characterClass, level, gear },
        }
      : {
          mode: "formulation" as const,
          classKey: characterClass.className,
          splashTargetCount,
          assumeChargeBuffs,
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
  assumeConsumables: consumablesProp,
  onAssumeConsumablesChange,
  assumeMpPotions,
  onAssumeMpPotionsChange,
  potionSim: potionSimProp,
  onPotionSimChange,
  assumeWithdrawal: withdrawalProp,
  onAssumeWithdrawalChange,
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
}: CombatSimPanelCompactProps) {
  const [internalTarget, setInternalTarget] = useState<MonsterKey>("ent");
  const targetMonster = targetMonsterProp ?? internalTarget;
  const setTargetMonster = onTargetMonsterChange ?? setInternalTarget;
  const [internalMapKey, setInternalMapKey] = useState<string | undefined>(undefined);
  const mapKey = mapKeyProp !== undefined ? mapKeyProp : internalMapKey;
  const setMapKey = onMapKeyChange ?? setInternalMapKey;
  const [internalMonsterLevel, setInternalMonsterLevel] = useState(1);
  const monsterLevel = monsterLevelProp ?? internalMonsterLevel;
  const setMonsterLevel = onMonsterLevelChange ?? setInternalMonsterLevel;
  const [internalMonsterGrow, setInternalMonsterGrow] = useState(false);
  const monsterGrow = monsterGrowProp ?? internalMonsterGrow;
  const setMonsterGrow = onMonsterGrowChange ?? setInternalMonsterGrow;
  const procMaps = useMemo(() => mapsWithProcMultipliers(G), [G]);
  const [internalSplash, setInternalSplash] = useState(0);
  const splashTargetCount = splashProp ?? internalSplash;
  const setSplashTargetCount = onSplashTargetCountChange ?? setInternalSplash;
  const [internalChargeBuff, setInternalChargeBuff] = useState(false);
  const assumeChargeBuffs = chargeBuffProp ?? internalChargeBuff;
  const setAssumeChargeBuffs = onAssumeChargeBuffsChange ?? setInternalChargeBuff;
  const [internalSkillRotation, setInternalSkillRotation] = useState(true);
  const useSkillRotation = skillRotationProp ?? internalSkillRotation;
  const setUseSkillRotation = onUseSkillRotationChange ?? setInternalSkillRotation;
  const [internalMarked, setInternalMarked] = useState(false);
  const assumeMarked = markedProp ?? internalMarked;
  const setAssumeMarked = onAssumeMarkedChange ?? setInternalMarked;
  const [internalConsumables, setInternalConsumables] = useState(true);
  const assumeConsumables = consumablesProp ?? internalConsumables;
  const setAssumeConsumables = onAssumeConsumablesChange ?? setInternalConsumables;
  const [internalPotionSim, setInternalPotionSim] = useState<PotionSimConfig>(DEFAULT_POTION_SIM);
  const potionSim = resolvePotionSimConfig({
    potionSim: potionSimProp ?? internalPotionSim,
    assumeMpPotions: potionSimProp ? undefined : assumeMpPotions,
  });
  const setPotionSim = useCallback(
    (next: PotionSimConfig) => {
      if (onPotionSimChange) {
        onPotionSimChange(next);
      } else {
        setInternalPotionSim(next);
      }
      if (onAssumeMpPotionsChange) {
        onAssumeMpPotionsChange(next.enabled && next.mpPotion === SHORTCUT_MP_POTION_KEY);
      }
    },
    [onPotionSimChange, onAssumeMpPotionsChange],
  );
  const [internalWithdrawal, setInternalWithdrawal] = useState(false);
  const assumeWithdrawal = withdrawalProp ?? internalWithdrawal;
  const setAssumeWithdrawal = onAssumeWithdrawalChange ?? setInternalWithdrawal;
  const [assumeMonsterRbuff, setAssumeMonsterRbuff] = useState(true);
  const targetRbuffKey = useMemo(
    () => resolveMonsterRbuffConditionKey(G, targetMonster),
    [G, targetMonster],
  );
  const [internalInventory, setInternalInventory] = useState<string[]>([]);
  const skillInventory = inventoryProp ?? internalInventory;
  const setSkillInventory = onSkillInventoryChange ?? setInternalInventory;
  const [internalThrowItem, setInternalThrowItem] = useState("");
  const throwItem = throwItemProp ?? internalThrowItem;
  const setThrowItem = onThrowItemChange ?? setInternalThrowItem;
  const [internalStrip, setInternalStrip] = useState(0);
  const targetStripConditionCount = stripProp ?? internalStrip;
  const setTargetStripConditionCount = onTargetStripConditionCountChange ?? setInternalStrip;
  const [internalGold, setInternalGold] = useState(0);
  const playerGold = goldProp ?? internalGold;
  const setPlayerGold = onPlayerGoldChange ?? setInternalGold;
  const [internalCombo, setInternalCombo] = useState(1);
  const comboStacks = comboProp ?? internalCombo;
  const setComboStacks = onComboStacksChange ?? setInternalCombo;
  const [internalKonamiSkin, setInternalKonamiSkin] = useState(false);
  const konamiSkin = konamiSkinProp ?? internalKonamiSkin;
  const setKonamiSkin = onKonamiSkinChange ?? setInternalKonamiSkin;
  const [internalKonamiTargetLock, setInternalKonamiTargetLock] = useState<MonsterKey | undefined>(
    undefined,
  );
  const konamiTargetLock = konamiTargetLockProp ?? internalKonamiTargetLock;
  const setKonamiTargetLock = onKonamiTargetLockChange ?? setInternalKonamiTargetLock;
  const effectiveKonamiTargetLock = konamiSkin ? konamiTargetLock ?? targetMonster : undefined;
  const [internalMshieldOverride, setInternalMshieldOverride] = useState<boolean | undefined>(
    undefined,
  );
  const assumeMshield = mshieldProp ?? internalMshieldOverride;
  const setAssumeMshield = onAssumeMshieldChange ?? setInternalMshieldOverride;

  const [simMode, setSimMode] = useState<"formulation" | "event">("formulation");
  const [eventBreakdown, setEventBreakdown] = useState<DpsBreakdown | null>(null);
  const [tab, setTab] = useState<"outgoing" | "incoming">("outgoing");
  const [perTargetSplashDefense, setPerTargetSplashDefense] = useState(false);
  const [splashDefenseRows, setSplashDefenseRows] = useState<SplashDefenseRow[]>([]);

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

  const primarySplashDefense = useMemo(
    () => ({
      armor: targetEntity.armor ?? 0,
      resistance: targetEntity.resistance ?? 0,
    }),
    [targetEntity.armor, targetEntity.resistance],
  );

  useEffect(() => {
    if (!perTargetSplashDefense || splashTargetCount <= 0) return;
    setSplashDefenseRows((prev) =>
      Array.from({ length: splashTargetCount }, (_, index) => {
        const existing = prev[index];
        return (
          existing ?? {
            armor: primarySplashDefense.armor,
            resistance: primarySplashDefense.resistance,
          }
        );
      }),
    );
  }, [perTargetSplashDefense, splashTargetCount, primarySplashDefense]);

  const splashSecondaryTargets = useMemo((): SplashSecondaryTarget[] | undefined => {
    if (!perTargetSplashDefense || splashTargetCount <= 0) return undefined;
    const avoidance = targetEntity.avoidance ?? 0;
    return Array.from({ length: splashTargetCount }, (_, index) => {
      const row = splashDefenseRows[index] ?? primarySplashDefense;
      return {
        armor: row.armor,
        resistance: row.resistance,
        avoidance,
      };
    });
  }, [
    perTargetSplashDefense,
    splashTargetCount,
    splashDefenseRows,
    primarySplashDefense,
    targetEntity.avoidance,
  ]);

  const onSplashDefenseRowChange = useCallback(
    (index: number, field: keyof SplashDefenseRow, value: number) => {
      setSplashDefenseRows((prev) => {
        const next = [...prev];
        while (next.length < splashTargetCount) {
          next.push({ ...primarySplashDefense });
        }
        const row = next[index] ?? { ...primarySplashDefense };
        next[index] = { ...row, [field]: value };
        return next;
      });
    },
    [splashTargetCount, primarySplashDefense],
  );

  const combatStats = useMemo(() => {
    if (!characterClass) return null;
    return resolveCombatStatsFromLoadout({
      characterClass,
      level,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, assumeWithdrawal, {
        assumeMonsterRbuff,
        targetMonsterKey: targetMonster,
      }),
      mapKey,
    });
  }, [characterClass, gear, G, level, assumeWithdrawal, assumeMonsterRbuff, targetMonster, mapKey]);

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

  const formulationBreakdown = useMemo(() => {
    if (!characterClass || simMode !== "formulation") return null;
    const bd = computeBreakdown({
      characterClass,
      level,
      gear,
      G,
      targetEntity,
      simMode: "formulation",
      splashTargetCount,
      assumeChargeBuffs,
      useSkillRotation,
      assumeMarked,
      assumeConsumables,
      potionSim,
      assumeWithdrawal,
      assumeMonsterRbuff,
      skillInventory,
      throwItem,
      targetStripConditionCount,
      playerGold,
      comboStacks,
      konamiSkin,
      konamiTargetLock: effectiveKonamiTargetLock,
      monsterAbilities: monster.abilities as Record<string, MonsterAbilityDef> | undefined,
      targetMonsterKey: targetMonster,
      mapKey,
      splashSecondaryTargets,
    });
    const spawnLines = monsterSpawnConditionLines(G, monster);
    if (!bd || spawnLines.length === 0) return bd;
    return { ...bd, debuffLines: [...(bd.debuffLines ?? []), ...spawnLines] };
  }, [
    characterClass,
    gear,
    G,
    level,
    simMode,
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeConsumables,
    potionSim,
    assumeWithdrawal,
    assumeMonsterRbuff,
    skillInventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    comboStacks,
    konamiSkin,
    effectiveKonamiTargetLock,
    targetEntity,
    targetMonster,
    mapKey,
    monster,
    splashSecondaryTargets,
  ]);

  const incoming = useMemo(() => {
    if (!combatStats || !characterClass) return null;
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
        }),
        classKey: characterClass.className,
        playerLevel: level,
        playerMp: combatStats.mp,
        playerStats: combatStats,
        assumeConsumables,
        inventory: assumeConsumables ? undefined : skillInventory,
        gear,
        targetMonsterKey: targetMonster,
        mapKey,
        mode: simMode,
        durationMs: simMode === "event" ? 30_000 : undefined,
        rng: simMode === "event" ? () => 0.5 : undefined,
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
    targetMonster,
    mapKey,
    monsterLevel,
    monsterGrow,
    simMode,
  ]);

  const statWeights = useMemo(() => {
    if (!characterClass || compact) return [];
    return estimateStatWeights({
      characterClass,
      level,
      gear,
      G,
      target: targetEntity,
      classKey: characterClass.className,
    }).slice(0, 8);
  }, [characterClass, compact, gear, G, level, targetEntity]);

  const breakdown = simMode === "event" ? eventBreakdown : formulationBreakdown;

  const runEventSim = () => {
    if (!characterClass) return;
    setEventBreakdown(
      computeBreakdown({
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
        assumeConsumables,
        potionSim,
        assumeWithdrawal,
        assumeMonsterRbuff,
        skillInventory,
        throwItem,
        targetStripConditionCount,
        playerGold,
        comboStacks,
        konamiSkin,
        konamiTargetLock: effectiveKonamiTargetLock,
        monsterAbilities: monster.abilities as Record<string, MonsterAbilityDef> | undefined,
        targetMonsterKey: targetMonster,
        mapKey,
        splashSecondaryTargets,
      }),
    );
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
    <Box>
      <FormControlLabel
        sx={{ mb: 0.5, display: "flex" }}
        control={
          <Checkbox
            size="small"
            checked={
              assumeMshield ??
              Boolean(useSkillRotation && paladinMshieldEligible(G, characterClass.className))
            }
            onChange={(_, v) => setAssumeMshield(v)}
          />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Mana shield
            {assumeMshield == null &&
            useSkillRotation &&
            paladinMshieldEligible(G, characterClass.className)
              ? " (auto)"
              : ""}
          </Typography>
        }
      />
      <StatRow label="Monster DPS" value={incoming.totalDps.toFixed(1)} />
      <StatRow label="Hit damage" value={incoming.hitDamage.toFixed(1)} />
      {incoming.evasionFactor < 1 && (
        <StatRow
          label="Your evasion"
          value={`${((1 - incoming.evasionFactor) * 100).toFixed(0)}%`}
          hint="Physical attacks only"
        />
      )}
      {incoming.reflectionFactor < 1 && (
        <StatRow
          label="Reflection"
          value={`${((1 - incoming.reflectionFactor) * 100).toFixed(0)}% blocked`}
          hint="Magical attacks only"
        />
      )}
      <StatRow label="Your HP" value={Math.round(combatStats.hp ?? 0).toString()} />
      {incoming.hitsToKill != null && (
        <StatRow label="Hits until defeat" value={String(incoming.hitsToKill)} />
      )}
      {incoming.secondsToDeath != null && (
        <StatRow
          label="Time until defeat"
          value={`${incoming.secondsToDeath.toFixed(1)}s`}
          hint={
            incoming.riskLines?.some((l) => l.key === "reflection" || l.key === "dreturn")
              ? "Monster DPS + reflect/dreturn self-damage"
              : "At current monster DPS"
          }
        />
      )}
      {incoming.riskLines?.map((line) => (
        <StatRow
          key={line.key}
          label={line.label}
          value={
            line.key === "goldsteal"
              ? `${line.perSecond.toFixed(1)} gold/s`
              : `${line.perSecond.toFixed(1)}/s`
          }
          hint={line.detail}
        />
      ))}
      {incoming.debuffLines?.map((line) => (
        <StatRow key={line.key} label={line.label} value="" hint={line.detail} />
      ))}
      {incoming.unsimulatedEffects?.map((fx) => (
        <StatRow key={fx.key} label={fx.label} value="—" hint={fx.reason} />
      ))}
    </Box>
  );

  return (
    <Paper
      variant="outlined"
      sx={{
        p: compact ? 1.5 : 2,
        bgcolor: "background.default",
        borderColor: "divider",
        position: compact ? undefined : { md: "sticky" },
        top: compact ? undefined : 80,
      }}
    >
      <Stack spacing={1.25}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <SpeedIcon fontSize="small" color="primary" />
          <Typography variant="subtitle2">Combat sim</Typography>
        </Box>

        <MonsterTargetPicker G={G} value={targetMonster} onChange={setTargetMonster} />

        {!compact && (
          <>
            <TextField
              size="small"
              type="number"
              label="Monster level"
              value={monsterLevel}
              inputProps={{ min: 1, max: 100, step: 1 }}
              onChange={(e) => {
                const n = Number(e.target.value);
                setMonsterLevel(Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1);
              }}
              helperText="Server caps combat scaling at level 12"
            />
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
          </>
        )}

        {!compact && procMaps.length > 0 && (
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
                  {row.name} · freeze {row.multipliers.freeze}× · burn {row.multipliers.burn}×
                  {row.multipliers.poison !== 1 ? ` · poison ${row.multipliers.poison}×` : ""}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {combatStats && !compact && <CombatStatChips stats={combatStats} />}

        {!compact && (
          <>
            <Typography variant="caption" color="text.secondary" gutterBottom display="block">
              Nearby splash targets: {splashTargetCount}
              {splashRadiusHint != null
                ? ` · gear AoE radius ~${splashRadiusHint.toFixed(1)} (intensity÷3.6)`
                : ""}
            </Typography>
            <Slider
              size="small"
              value={splashTargetCount}
              min={0}
              max={5}
              step={1}
              onChange={(_, v) => setSplashTargetCount(v as number)}
              valueLabelDisplay="auto"
            />
            <CombatSimSplashTargetOverrides
              splashTargetCount={splashTargetCount}
              enabled={perTargetSplashDefense}
              onEnabledChange={setPerTargetSplashDefense}
              rows={splashDefenseRows}
              onRowChange={onSplashDefenseRowChange}
              primaryArmor={primarySplashDefense.armor}
              primaryResistance={primarySplashDefense.resistance}
            />
            <Typography variant="caption" color="text.secondary" gutterBottom display="block">
              Mobbing combo stacks: {comboStacks}
              {simMode === "event" && splashTargetCount >= 3
                ? " · event sim ramps combo per hit (formulation uses slider)"
                : ""}
            </Typography>
            <Slider
              size="small"
              value={comboStacks}
              min={1}
              max={12}
              step={1}
              onChange={(_, v) => setComboStacks(v as number)}
              valueLabelDisplay="auto"
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={useSkillRotation}
                  onChange={(_, v) => setUseSkillRotation(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Include class skill rotation (quickstab, smash, supershot…)
                </Typography>
              }
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={konamiSkin}
                  onChange={(_, v) => setKonamiSkin(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Konami skin (auto-attack only, target lock)
                </Typography>
              }
            />
            {konamiSkin && (
              <FormControl size="small" fullWidth sx={{ mb: 1 }}>
                <InputLabel id="combat-sim-konami-lock-label">Konami target lock</InputLabel>
                <Select
                  labelId="combat-sim-konami-lock-label"
                  label="Konami target lock"
                  value={effectiveKonamiTargetLock ?? targetMonster}
                  onChange={(e) => setKonamiTargetLock(e.target.value as MonsterKey)}
                >
                  {Object.keys(G.monsters).map((key) => (
                    <MenuItem key={key} value={key}>
                      {G.monsters[key as MonsterKey]?.name ?? key}
                      {key === targetMonster ? " (current target)" : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={assumeMarked}
                  onChange={(_, v) => setAssumeMarked(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Assume hunter&apos;s mark on target (+10% damage)
                </Typography>
              }
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={assumeConsumables}
                  onChange={(_, v) => setAssumeConsumables(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Assume skill consumables (shadowstone, poison…)
                </Typography>
              }
            />
            {!assumeConsumables && (
              <SkillConsumablePicker
                inventory={skillInventory}
                onChange={setSkillInventory}
                compact={compact}
              />
            )}
            <PotionSimPicker G={G} value={potionSim} onChange={setPotionSim} compact={compact} />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={assumeWithdrawal}
                  onChange={(_, v) => setAssumeWithdrawal(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Assume elixir withdrawal debuff on stats
                </Typography>
              }
            />
            {targetRbuffKey && (
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={assumeMonsterRbuff}
                    onChange={(_, v) => setAssumeMonsterRbuff(v)}
                  />
                }
                label={
                  <Typography variant="caption" color="text.secondary">
                    Assume kill buff (
                    {(G.conditions as Record<string, { name?: string } | undefined>)?.[
                      targetRbuffKey
                    ]?.name ?? targetRbuffKey}
                    )
                  </Typography>
                }
              />
            )}
            {characterClass.className === "merchant" && (
              <TextField
                size="small"
                fullWidth
                type="number"
                label="Gold pool"
                placeholder="Unlimited if empty"
                value={playerGold > 0 ? playerGold : ""}
                onChange={(e) => setPlayerGold(Math.max(0, Number(e.target.value) || 0))}
                helperText="Dartgun: attack capped at gold÷2, costs 2× attack per hit"
              />
            )}
            {characterClass.className === "paladin" && (
              <TextField
                size="small"
                fullWidth
                type="number"
                label="Purify strip count"
                value={targetStripConditionCount > 0 ? targetStripConditionCount : ""}
                onChange={(e) =>
                  setTargetStripConditionCount(
                    Math.min(20, Math.max(0, Number(e.target.value) || 0)),
                  )
                }
                helperText="+400 pure per buff/debuff stripped"
              />
            )}
            {characterClass.className === "merchant" && (
              <TextField
                size="small"
                fullWidth
                label="Throw item"
                placeholder="dagger, essenceoffire, essenceoflife, …"
                value={throwItem}
                onChange={(e) => setThrowItem(e.target.value.trim())}
                helperText="Merchant throw: attack/armor (raw), essenceoffire (eburn DoT), essenceoflife (eheal HoT — heals target)"
              />
            )}
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={assumeChargeBuffs}
                  onChange={(_, v) => setAssumeChargeBuffs(v)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Assume power glove buff active
                </Typography>
              }
            />
          </>
        )}

        {!compact && (
          <FormControl fullWidth size="small">
            <InputLabel id="combat-mode-label">Mode</InputLabel>
            <Select
              labelId="combat-mode-label"
              value={simMode}
              label="Mode"
              onChange={(e) => {
                setSimMode(e.target.value as "formulation" | "event");
                setEventBreakdown(null);
              }}
            >
              <MenuItem value="formulation">Quick estimate</MenuItem>
              <MenuItem value="event">Event sim (30s)</MenuItem>
            </Select>
          </FormControl>
        )}

        {simMode === "event" && (
          <Button
            variant="contained"
            size="small"
            fullWidth
            startIcon={<AutoFixHighIcon />}
            onClick={runEventSim}
          >
            Simulate
          </Button>
        )}

        {compact ? (
          breakdown && (
            <DpsResults breakdown={breakdown} targetName={monster.name ?? targetMonster} compact />
          )
        ) : (
          <>
            <Tabs
              value={tab}
              onChange={(_, v) => setTab(v)}
              variant="fullWidth"
              sx={{ minHeight: 36, "& .MuiTab-root": { minHeight: 36, py: 0.5 } }}
            >
              <Tab value="outgoing" label="Outgoing" />
              <Tab value="incoming" label="Incoming" />
            </Tabs>
            {tab === "outgoing" && breakdown && (
              <DpsResults breakdown={breakdown} targetName={monster.name ?? targetMonster} />
            )}
            {tab === "incoming" && incomingPanel}
          </>
        )}

        {!compact && statWeights.length > 0 && (
          <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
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

        {!compact && (
          <>
            <Divider flexItem />
            <Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.75 }}>
              <ShieldIcon sx={{ fontSize: 16, color: "text.secondary", mt: 0.2 }} />
              <Typography variant="caption" color="text.secondary">
                Quick mode uses expected crit. Event sim rolls variance, crits, and ability procs
                over 30 seconds.
              </Typography>
            </Box>
          </>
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
