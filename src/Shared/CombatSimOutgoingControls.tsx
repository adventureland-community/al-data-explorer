import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  FormControl,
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
import { targetShowsFieldgenDampening } from "../gameData/combat/projectileAttacks";
import { merchantCanAutoAttack } from "../gameData/combat/merchantCombat";
import { PotionSimPicker } from "./PotionSimPicker";
import { SkillConsumablePicker } from "./SkillConsumablePicker";
import { CombatSimSplashTargetOverrides } from "./CombatSimSplashTargetOverrides";
import {
  CombatSimIconToggle,
  CombatSimLetterGlyph,
  CombatSimSettingsGroup,
  CombatSimSkinOrGlyph,
} from "./CombatSimIconToggle";
import type { CombatSimOutgoingActions, CombatSimOutgoingState } from "./useCombatSimOutgoingState";
import {
  classSignatureSkillSkin,
  gConditionSkin,
  gItemSkin,
  gSkillSkin,
} from "../gameData/combat/combatSimSettingsSkins";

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
  /** Mode/duration/misc rendered in the Other group (WowSims Settings layout). */
  otherSlot?: ReactNode;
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
  otherSlot,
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
    assumeHardshell,
    assumeReflection,
    assumeMerchantStand,
    assumeInvis,
    assumeDash,
    assumePlayerInvincible,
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
    setAssumeHardshell,
    setAssumeReflection,
    setAssumeMerchantStand,
    setAssumeInvis,
    setAssumeDash,
    setAssumePlayerInvincible,
    setAssumeMonsterRbuff,
    setPlayerGold,
    setTargetStripConditionCount,
    setThrowItem,
    setAssumeChargeBuffs,
  } = actions;

  const showFieldgenDampening = targetShowsFieldgenDampening(G, targetMonster);
  const dualWield = isDualWieldWeaponLoadout(characterClass, gear, G.items);
  const rbuffName =
    targetRbuffKey &&
    ((G.conditions as Record<string, { name?: string } | undefined>)?.[targetRbuffKey]?.name ??
      targetRbuffKey);
  const iconSize = compact ? 32 : 40;
  const rotationSkin = classSignatureSkillSkin(G, characterClass.className);
  const markedSkin = gConditionSkin(G, "marked");
  const gloveSkin = gItemSkin(G, "powerglove");
  const fieldgenSkin = gConditionSkin(G, "dampened");
  const killBuffSkin = gConditionSkin(G, targetRbuffKey);
  const withdrawalSkin = gConditionSkin(G, "withdrawal");
  const hardshellSkin = gConditionSkin(G, "hardshell");
  const reflectionSkin = gConditionSkin(G, "reflection");
  const invincibleSkin = gConditionSkin(G, "invincible");
  const classKey = characterClass.className;
  const showHardshell =
    classKey === "warrior" && Boolean(G.skills?.hardshell && G.conditions?.hardshell);
  const showDash = classKey === "warrior" && Boolean(G.skills?.dash);
  const showReflection =
    classKey === "mage" && Boolean(G.skills?.reflection && G.conditions?.reflection);
  const showInvis = classKey === "rogue" && Boolean(G.skills?.invis);
  const showMerchantStand = classKey === "merchant";
  const skillConsumableSkin = gItemSkin(G, "shadowstone");
  const standSkin = gItemSkin(G, "stand0");
  const invisSkin = gConditionSkin(G, "invis") ?? gSkillSkin(G, "invis");
  const dashSkin = gConditionSkin(G, "dash") ?? gSkillSkin(G, "dash");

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
        aria-label="Nearby splash targets"
        onChange={(_, v) => setSplashTargetCount(v as number)}
        valueLabelDisplay="auto"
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
        aria-label="Mobbing combo stacks"
        onChange={(_, v) => setComboStacks(v as number)}
        valueLabelDisplay="auto"
      />
      {splashTargetCount > 0 && (
        <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
            <Typography variant="caption" color="text.secondary">
              Advanced splash target defenses
            </Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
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
          </AccordionDetails>
        </Accordion>
      )}
    </>
  );

  const rotationBody = (
    <Stack spacing={0.75}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        <CombatSimIconToggle
          selected={useSkillRotation}
          onToggle={() => setUseSkillRotation(!useSkillRotation)}
          label="Include class skill rotation (quickstab, smash, supershot…)"
          caption="Skills"
        >
          <CombatSimSkinOrGlyph skin={rotationSkin} fallback="SK" size={iconSize} />
        </CombatSimIconToggle>
      </Box>
      <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
          <Typography variant="caption" color="text.secondary">
            Advanced
          </Typography>
        </AccordionSummary>
        <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
          <Stack spacing={0.75}>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
              <CombatSimIconToggle
                selected={konamiSkin}
                onToggle={() => setKonamiSkin(!konamiSkin)}
                label="Konami skin (range 120 · +0.25 frequency · auto-attack only, target lock)"
                caption="Konami"
              >
                <CombatSimLetterGlyph text="KO" />
              </CombatSimIconToggle>
            </Box>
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
          </Stack>
        </AccordionDetails>
      </Accordion>
      {dualWield && (
        <Typography variant="caption" color="text.secondary" display="block">
          Dual wield — offhand weapon attack at 70% (server item_attack merge)
        </Typography>
      )}
      {characterClass.className === "merchant" && !merchantCanAutoAttack(G, gear) && (
        <Typography variant="caption" color="warning.main" display="block">
          Merchant auto-attack needs a dartgun — without one, only merchant_use skills fire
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
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
      <CombatSimIconToggle
        selected={assumeMarked}
        onToggle={() => setAssumeMarked(!assumeMarked)}
        label="Assume hunter's mark on target (+10% damage)"
        caption="Mark"
      >
        <CombatSimSkinOrGlyph skin={markedSkin} fallback="MK" size={iconSize} />
      </CombatSimIconToggle>
      <CombatSimIconToggle
        selected={assumeChargeBuffs}
        onToggle={() => setAssumeChargeBuffs(!assumeChargeBuffs)}
        label="Assume power glove buff active"
        caption="Glove"
      >
        <CombatSimSkinOrGlyph skin={gloveSkin} fallback="PG" size={iconSize} />
      </CombatSimIconToggle>
      {showFieldgenDampening && (
        <CombatSimIconToggle
          selected={assumeFieldgenDampening}
          onToggle={() => setAssumeFieldgenDampening(!assumeFieldgenDampening)}
          label="Assume fieldgen dampening (suppress escapist / warpstomp)"
          caption="Fieldgen"
        >
          <CombatSimSkinOrGlyph skin={fieldgenSkin} fallback="FG" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {targetRbuffKey && (
        <CombatSimIconToggle
          selected={assumeMonsterRbuff}
          onToggle={() => setAssumeMonsterRbuff(!assumeMonsterRbuff)}
          label={`Assume kill buff (${rbuffName})`}
          caption="Kill buff"
        >
          <CombatSimSkinOrGlyph skin={killBuffSkin} fallback="KB" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {showHardshell && (
        <CombatSimIconToggle
          selected={assumeHardshell}
          onToggle={() => setAssumeHardshell(!assumeHardshell)}
          label={`Assume Hard Shell active (+${
            (G.conditions?.hardshell as { armor?: number } | undefined)?.armor ?? 800
          } armor · speed ${
            (G.conditions?.hardshell as { set_speed?: number } | undefined)?.set_speed ?? 10
          })`}
          caption="Hardshell"
        >
          <CombatSimSkinOrGlyph skin={hardshellSkin} fallback="HS" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {showMerchantStand && (
        <CombatSimIconToggle
          selected={assumeMerchantStand}
          onToggle={() => setAssumeMerchantStand(!assumeMerchantStand)}
          label="Assume merchant stand open (speed 10 · server player.p.stand)"
          caption="Stand"
        >
          <CombatSimSkinOrGlyph skin={standSkin} fallback="ST" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {showInvis && (
        <CombatSimIconToggle
          selected={assumeInvis}
          onToggle={() => setAssumeInvis(!assumeInvis)}
          label="Assume Invisible (speed max×0.6 / −25 · sneak attack is separate)"
          caption="Invis"
        >
          <CombatSimSkinOrGlyph skin={invisSkin} fallback="IV" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {showDash && (
        <CombatSimIconToggle
          selected={assumeDash}
          onToggle={() => setAssumeDash(!assumeDash)}
          label={`Assume Dash active (speed ${
            (G.conditions?.dash as { set_speed?: number } | undefined)?.set_speed ??
            (G.skills?.dash as { set_speed?: number } | undefined)?.set_speed ??
            500
          })`}
          caption="Dash"
        >
          <CombatSimSkinOrGlyph skin={dashSkin} fallback="DS" size={iconSize} />
        </CombatSimIconToggle>
      )}
      {showReflection && (
        <CombatSimIconToggle
          selected={assumeReflection}
          onToggle={() => setAssumeReflection(!assumeReflection)}
          label={`Assume Reflective Shield active (+${
            (G.conditions?.reflection as { reflection?: number } | undefined)?.reflection ?? 20
          } reflection · cap ${
            (G.conditions?.reflection as { cap_reflection?: number } | undefined)?.cap_reflection ??
            50
          })`}
          caption="Reflect"
        >
          <CombatSimSkinOrGlyph skin={reflectionSkin} fallback="RF" size={iconSize} />
        </CombatSimIconToggle>
      )}
      <Box sx={{ width: "100%" }}>
        <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent" }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 34, px: 0 }}>
            <Typography variant="caption" color="text.secondary">
              Advanced
            </Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0.5 }}>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
              <CombatSimIconToggle
                selected={assumeWithdrawal}
                onToggle={() => setAssumeWithdrawal(!assumeWithdrawal)}
                label="Assume elixir withdrawal debuff on stats"
                caption="Withdraw"
              >
                <CombatSimSkinOrGlyph skin={withdrawalSkin} fallback="WD" size={iconSize} />
              </CombatSimIconToggle>
              <CombatSimIconToggle
                selected={assumePlayerInvincible}
                onToggle={() => setAssumePlayerInvincible(!assumePlayerInvincible)}
                label="Assume player invincible (attack ×0.45 · immune to hits)"
                caption="Invincible"
              >
                <CombatSimSkinOrGlyph skin={invincibleSkin} fallback="IV" size={iconSize} />
              </CombatSimIconToggle>
            </Box>
          </AccordionDetails>
        </Accordion>
      </Box>
    </Box>
  );

  const consumablesBody = (
    <Stack spacing={1}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        <CombatSimIconToggle
          selected={assumeConsumables}
          onToggle={() => setAssumeConsumables(!assumeConsumables)}
          label="Assume skill consumables (shadowstone, poison…)"
          caption="Skill items"
        >
          <CombatSimSkinOrGlyph skin={skillConsumableSkin} fallback="SC" size={iconSize} />
        </CombatSimIconToggle>
      </Box>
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
        {otherSlot}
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
      <CombatSimSettingsGroup title="Consumables">{consumablesBody}</CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Buffs">{buffsBody}</CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Other">
        {otherSlot ?? (
          <Typography variant="caption" color="text.secondary">
            Fight duration and sim mode live in the header above Settings.
          </Typography>
        )}
      </CombatSimSettingsGroup>
      <CombatSimSettingsGroup title="Rotation">{rotationBody}</CombatSimSettingsGroup>
    </Box>
  );
}
