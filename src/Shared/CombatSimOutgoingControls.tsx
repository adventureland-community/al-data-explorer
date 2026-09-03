import {
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Slider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import type { ReactNode } from "react";
import { ItemInfo, MonsterKey, SlotType } from "typed-adventureland";

import { CustomGData } from "../GDataContext";
import type { LoadoutClassDef } from "../gameData/loadoutStats";
import { isDualWieldWeaponLoadout } from "../gameData/loadoutStats";
import type { SelectedCharacterClass } from "../GearPlanner/types";
import { targetIsEscapist } from "../gameData/combat/projectileAttacks";
import { PotionSimPicker } from "./PotionSimPicker";
import { SkillConsumablePicker } from "./SkillConsumablePicker";
import { CombatSimSplashTargetOverrides } from "./CombatSimSplashTargetOverrides";
import {
  CombatSimIconToggle,
  CombatSimLetterGlyph,
  CombatSimSettingsGroup,
} from "./CombatSimIconToggle";
import type { CombatSimOutgoingActions, CombatSimOutgoingState } from "./useCombatSimOutgoingState";

export type CombatSimOutgoingControlsProps = {
  G: CustomGData;
  characterClass: SelectedCharacterClass | LoadoutClassDef;
  gear?: { [slot in SlotType]?: ItemInfo };
  targetMonster: MonsterKey;
  compact?: boolean;
  state: CombatSimOutgoingState;
  actions: CombatSimOutgoingActions;
  splashRadiusHint?: number | null;
  /** Encounter fields (target, level, map, grow) rendered in the Encounter group. */
  encounterSlot?: ReactNode;
};

export function CombatSimOutgoingControls({
  G,
  characterClass,
  gear = {},
  targetMonster,
  compact = false,
  state,
  actions,
  splashRadiusHint = null,
  encounterSlot,
}: CombatSimOutgoingControlsProps) {
  const {
    splashTargetCount,
    perTargetSplashDefense,
    splashDefenseRows,
    primarySplashDefense,
    comboStacks,
    useSkillRotation,
    konamiSkin,
    effectiveKonamiTargetLock,
    assumeMarked,
    assumeFieldgenDampening,
    assumeConsumables,
    skillInventory,
    potionSim,
    assumeWithdrawal,
    assumeMonsterRbuff,
    targetRbuffKey,
    playerGold,
    targetStripConditionCount,
    throwItem,
    assumeChargeBuffs,
  } = state;

  const {
    setSplashTargetCount,
    setPerTargetSplashDefense,
    onSplashDefenseRowChange,
    setComboStacks,
    setUseSkillRotation,
    setKonamiSkin,
    setKonamiTargetLock,
    setAssumeMarked,
    setAssumeFieldgenDampening,
    setAssumeConsumables,
    setSkillInventory,
    setPotionSim,
    setAssumeWithdrawal,
    setAssumeMonsterRbuff,
    setPlayerGold,
    setTargetStripConditionCount,
    setThrowItem,
    setAssumeChargeBuffs,
  } = actions;

  const targetIsEscapistMonster = targetIsEscapist(G, targetMonster);
  const dualWield = isDualWieldWeaponLoadout(characterClass, gear, G.items);
  const rbuffName =
    targetRbuffKey &&
    ((G.conditions as Record<string, { name?: string } | undefined>)?.[targetRbuffKey]?.name ??
      targetRbuffKey);

  const encounterBody = (
    <>
      {encounterSlot}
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
        primaryAvoidance={primarySplashDefense.avoidance}
      />
      <Typography variant="caption" color="text.secondary" gutterBottom display="block">
        Mobbing combo stacks: {comboStacks}
        {splashTargetCount >= 3 ? " · pack > 3 ramps combo per hit (server target.targets)" : ""}
      </Typography>
      <Slider
        size="small"
        value={comboStacks}
        min={1}
        max={12}
        step={1}
        disabled={splashTargetCount >= 3}
        onChange={(_, v) => setComboStacks(v as number)}
        valueLabelDisplay="auto"
      />
    </>
  );

  const rotationBody = (
    <Stack spacing={0.75}>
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
          <Checkbox size="small" checked={konamiSkin} onChange={(_, v) => setKonamiSkin(v)} />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Konami skin (auto-attack only, target lock)
          </Typography>
        }
      />
      {konamiSkin && (
        <FormControl size="small" fullWidth>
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
      {dualWield && (
        <Typography variant="caption" color="text.secondary" display="block">
          Dual wield — offhand weapon attack at 70% (server item_attack merge)
        </Typography>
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
          label="Extra purify strips"
          value={targetStripConditionCount > 0 ? targetStripConditionCount : ""}
          onChange={(e) =>
            setTargetStripConditionCount(Math.min(20, Math.max(0, Number(e.target.value) || 0)))
          }
          helperText="+400 pure each · assumed target debuffs (marked, rotation debuffs) auto-included"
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
    </Stack>
  );

  const buffsBody = (
    <Stack spacing={1}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        <CombatSimIconToggle
          selected={assumeMarked}
          onToggle={() => setAssumeMarked(!assumeMarked)}
          label="Hunter's mark"
        >
          <CombatSimLetterGlyph text="MK" />
        </CombatSimIconToggle>
        <CombatSimIconToggle
          selected={assumeChargeBuffs}
          onToggle={() => setAssumeChargeBuffs(!assumeChargeBuffs)}
          label="Power glove"
        >
          <CombatSimLetterGlyph text="PG" />
        </CombatSimIconToggle>
        {targetIsEscapistMonster && (
          <CombatSimIconToggle
            selected={assumeFieldgenDampening}
            onToggle={() => setAssumeFieldgenDampening(!assumeFieldgenDampening)}
            label="Fieldgen"
          >
            <CombatSimLetterGlyph text="FG" />
          </CombatSimIconToggle>
        )}
        {targetRbuffKey && (
          <CombatSimIconToggle
            selected={assumeMonsterRbuff}
            onToggle={() => setAssumeMonsterRbuff(!assumeMonsterRbuff)}
            label={rbuffName ? `Kill buff ${rbuffName}` : "Kill buff"}
          >
            <CombatSimLetterGlyph text="KB" />
          </CombatSimIconToggle>
        )}
        <CombatSimIconToggle
          selected={assumeWithdrawal}
          onToggle={() => setAssumeWithdrawal(!assumeWithdrawal)}
          label="Withdrawal"
        >
          <CombatSimLetterGlyph text="WD" />
        </CombatSimIconToggle>
      </Box>
      <FormControlLabel
        control={
          <Checkbox size="small" checked={assumeMarked} onChange={(_, v) => setAssumeMarked(v)} />
        }
        label={
          <Typography variant="caption" color="text.secondary">
            Assume hunter&apos;s mark on target (+10% damage)
          </Typography>
        }
      />
      {targetIsEscapistMonster && (
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={assumeFieldgenDampening}
              onChange={(_, v) => setAssumeFieldgenDampening(v)}
            />
          }
          label={
            <Typography variant="caption" color="text.secondary">
              Assume fieldgen dampening (suppress escapist port)
            </Typography>
          }
        />
      )}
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
              Assume kill buff ({rbuffName})
            </Typography>
          }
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
    </Stack>
  );

  const consumablesBody = (
    <Stack spacing={1}>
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
    </Stack>
  );

  if (compact) {
    return (
      <Stack spacing={1}>
        {encounterBody}
        {rotationBody}
        {buffsBody}
        {consumablesBody}
      </Stack>
    );
  }

  return (
    <Box
      sx={{
        display: "grid",
        gap: 1.5,
        gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
        alignItems: "start",
      }}
    >
      <CombatSimSettingsGroup title="Encounter">{encounterBody}</CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Rotation / other">{rotationBody}</CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Buffs">{buffsBody}</CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Consumables">{consumablesBody}</CombatSimSettingsGroup>
    </Box>
  );
}
