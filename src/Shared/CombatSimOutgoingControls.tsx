import {
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Slider,
  TextField,
  Typography,
} from "@mui/material";
import { MonsterKey } from "typed-adventureland";

import { CustomGData } from "../GDataContext";
import type { PotionSimConfig } from "../gameData/combat/potionsAndElixirs";
import type { LoadoutClassDef } from "../gameData/loadoutStats";
import type { SelectedCharacterClass } from "../GearPlanner/types";
import { PotionSimPicker } from "./PotionSimPicker";
import { SkillConsumablePicker } from "./SkillConsumablePicker";
import {
  CombatSimSplashTargetOverrides,
  type SplashDefenseRow,
} from "./CombatSimSplashTargetOverrides";

export type CombatSimOutgoingControlsProps = {
  G: CustomGData;
  characterClass: SelectedCharacterClass | LoadoutClassDef;
  targetMonster: MonsterKey;
  simMode: "formulation" | "event";
  compact?: boolean;
  splashTargetCount: number;
  onSplashTargetCountChange: (count: number) => void;
  splashRadiusHint: number | null;
  perTargetSplashDefense: boolean;
  onPerTargetSplashDefenseChange: (enabled: boolean) => void;
  splashDefenseRows: SplashDefenseRow[];
  onSplashDefenseRowChange: (index: number, field: keyof SplashDefenseRow, value: number) => void;
  primarySplashDefense: SplashDefenseRow;
  comboStacks: number;
  onComboStacksChange: (stacks: number) => void;
  useSkillRotation: boolean;
  onUseSkillRotationChange: (value: boolean) => void;
  konamiSkin: boolean;
  onKonamiSkinChange: (value: boolean) => void;
  effectiveKonamiTargetLock?: MonsterKey;
  onKonamiTargetLockChange: (key: MonsterKey) => void;
  assumeMarked: boolean;
  onAssumeMarkedChange: (value: boolean) => void;
  assumeConsumables: boolean;
  onAssumeConsumablesChange: (value: boolean) => void;
  skillInventory: string[];
  onSkillInventoryChange: (items: string[]) => void;
  potionSim: PotionSimConfig;
  onPotionSimChange: (config: PotionSimConfig) => void;
  assumeWithdrawal: boolean;
  onAssumeWithdrawalChange: (value: boolean) => void;
  assumeMonsterRbuff: boolean;
  onAssumeMonsterRbuffChange: (value: boolean) => void;
  targetRbuffKey: string | null;
  playerGold: number;
  onPlayerGoldChange: (gold: number) => void;
  targetStripConditionCount: number;
  onTargetStripConditionCountChange: (count: number) => void;
  throwItem: string;
  onThrowItemChange: (item: string) => void;
  assumeChargeBuffs: boolean;
  onAssumeChargeBuffsChange: (value: boolean) => void;
};

export function CombatSimOutgoingControls({
  G,
  characterClass,
  targetMonster,
  simMode,
  compact = false,
  splashTargetCount,
  onSplashTargetCountChange,
  splashRadiusHint,
  perTargetSplashDefense,
  onPerTargetSplashDefenseChange,
  splashDefenseRows,
  onSplashDefenseRowChange,
  primarySplashDefense,
  comboStacks,
  onComboStacksChange,
  useSkillRotation,
  onUseSkillRotationChange,
  konamiSkin,
  onKonamiSkinChange,
  effectiveKonamiTargetLock,
  onKonamiTargetLockChange,
  assumeMarked,
  onAssumeMarkedChange,
  assumeConsumables,
  onAssumeConsumablesChange,
  skillInventory,
  onSkillInventoryChange,
  potionSim,
  onPotionSimChange,
  assumeWithdrawal,
  onAssumeWithdrawalChange,
  assumeMonsterRbuff,
  onAssumeMonsterRbuffChange,
  targetRbuffKey,
  playerGold,
  onPlayerGoldChange,
  targetStripConditionCount,
  onTargetStripConditionCountChange,
  throwItem,
  onThrowItemChange,
  assumeChargeBuffs,
  onAssumeChargeBuffsChange,
}: CombatSimOutgoingControlsProps) {
  return (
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
        onChange={(_, v) => onSplashTargetCountChange(v as number)}
        valueLabelDisplay="auto"
      />
      <CombatSimSplashTargetOverrides
        splashTargetCount={splashTargetCount}
        enabled={perTargetSplashDefense}
        onEnabledChange={onPerTargetSplashDefenseChange}
        rows={splashDefenseRows}
        onRowChange={onSplashDefenseRowChange}
        primaryArmor={primarySplashDefense.armor}
        primaryResistance={primarySplashDefense.resistance}
        primaryAvoidance={primarySplashDefense.avoidance}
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
        onChange={(_, v) => onComboStacksChange(v as number)}
        valueLabelDisplay="auto"
      />
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={useSkillRotation}
            onChange={(_, v) => onUseSkillRotationChange(v)}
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
          <Checkbox size="small" checked={konamiSkin} onChange={(_, v) => onKonamiSkinChange(v)} />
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
            onChange={(e) => onKonamiTargetLockChange(e.target.value as MonsterKey)}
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
          <Checkbox size="small" checked={assumeMarked} onChange={(_, v) => onAssumeMarkedChange(v)} />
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
            onChange={(_, v) => onAssumeConsumablesChange(v)}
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
          onChange={onSkillInventoryChange}
          compact={compact}
        />
      )}
      <PotionSimPicker G={G} value={potionSim} onChange={onPotionSimChange} compact={compact} />
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={assumeWithdrawal}
            onChange={(_, v) => onAssumeWithdrawalChange(v)}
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
              onChange={(_, v) => onAssumeMonsterRbuffChange(v)}
            />
          }
          label={
            <Typography variant="caption" color="text.secondary">
              Assume kill buff (
              {(G.conditions as Record<string, { name?: string } | undefined>)?.[targetRbuffKey]
                ?.name ?? targetRbuffKey}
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
          onChange={(e) => onPlayerGoldChange(Math.max(0, Number(e.target.value) || 0))}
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
            onTargetStripConditionCountChange(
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
          onChange={(e) => onThrowItemChange(e.target.value.trim())}
          helperText="Merchant throw: attack/armor (raw), essenceoffire (eburn DoT), essenceoflife (eheal HoT — heals target)"
        />
      )}
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={assumeChargeBuffs}
            onChange={(_, v) => onAssumeChargeBuffsChange(v)}
          />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Assume power glove buff active
          </Typography>
        }
      />
    </>
  );
}
