import { MonsterKey } from "typed-adventureland";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CustomGData } from "../GDataContext";
import { monsterToCombatEntityFromG, type SplashSecondaryTarget } from "../gameData/combat";
import {
  DEFAULT_POTION_SIM,
  type PotionSimConfig,
  resolvePotionSimConfig,
  SHORTCUT_MP_POTION_KEY,
} from "../gameData/combat/potionsAndElixirs";
import { resolveMonsterRbuffConditionKey } from "../gameData/combat/playerConditions";
import type { LoadoutClassDef } from "../gameData/loadoutStats";
import type { SelectedCharacterClass } from "../GearPlanner/types";
import type { SplashDefenseRow } from "./CombatSimSplashTargetOverrides";

type OutgoingPanelProps = {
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
};

export type CombatSimOutgoingState = {
  splashTargetCount: number;
  perTargetSplashDefense: boolean;
  splashDefenseRows: SplashDefenseRow[];
  primarySplashDefense: SplashDefenseRow;
  splashSecondaryTargets: SplashSecondaryTarget[] | undefined;
  comboStacks: number;
  useSkillRotation: boolean;
  konamiSkin: boolean;
  effectiveKonamiTargetLock: MonsterKey | undefined;
  assumeMarked: boolean;
  assumeFieldgenDampening: boolean;
  assumeConsumables: boolean;
  skillInventory: string[];
  potionSim: PotionSimConfig;
  assumeWithdrawal: boolean;
  assumeHardshell: boolean;
  assumeReflection: boolean;
  assumeMerchantStand: boolean;
  assumeInvis: boolean;
  assumeDash: boolean;
  assumePlayerInvincible: boolean;
  assumeMonsterRbuff: boolean;
  targetRbuffKey: string | null;
  playerGold: number;
  targetStripConditionCount: number;
  throwItem: string;
  assumeChargeBuffs: boolean;
};

export type CombatSimOutgoingActions = {
  setSplashTargetCount: (count: number) => void;
  setPerTargetSplashDefense: (enabled: boolean) => void;
  onSplashDefenseRowChange: (index: number, field: keyof SplashDefenseRow, value: number) => void;
  setComboStacks: (stacks: number) => void;
  setUseSkillRotation: (value: boolean) => void;
  setKonamiSkin: (value: boolean) => void;
  setKonamiTargetLock: (key: MonsterKey) => void;
  setAssumeMarked: (value: boolean) => void;
  setAssumeFieldgenDampening: (value: boolean) => void;
  setAssumeConsumables: (value: boolean) => void;
  setSkillInventory: (items: string[]) => void;
  setPotionSim: (config: PotionSimConfig) => void;
  setAssumeWithdrawal: (value: boolean) => void;
  setAssumeHardshell: (value: boolean) => void;
  setAssumeReflection: (value: boolean) => void;
  setAssumeMerchantStand: (value: boolean) => void;
  setAssumeInvis: (value: boolean) => void;
  setAssumeDash: (value: boolean) => void;
  setAssumePlayerInvincible: (value: boolean) => void;
  setAssumeMonsterRbuff: (value: boolean) => void;
  setPlayerGold: (gold: number) => void;
  setTargetStripConditionCount: (count: number) => void;
  setThrowItem: (item: string) => void;
  setAssumeChargeBuffs: (value: boolean) => void;
};

type OutgoingProps = OutgoingPanelProps;

export type UseCombatSimOutgoingStateArgs = OutgoingProps & {
  G: CustomGData;
  characterClass: SelectedCharacterClass | LoadoutClassDef;
  targetMonster: MonsterKey;
  targetEntity: ReturnType<typeof monsterToCombatEntityFromG>;
};

export function useCombatSimOutgoingState(args: UseCombatSimOutgoingStateArgs): {
  state: CombatSimOutgoingState;
  actions: CombatSimOutgoingActions;
} {
  const {
    G,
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
  } = args;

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

  const [internalFieldgenDampening, setInternalFieldgenDampening] = useState(false);
  const assumeFieldgenDampening = fieldgenProp ?? internalFieldgenDampening;
  const setAssumeFieldgenDampening =
    onAssumeFieldgenDampeningChange ?? setInternalFieldgenDampening;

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

  const [assumeHardshell, setAssumeHardshell] = useState(false);
  const [assumeReflection, setAssumeReflection] = useState(false);
  const [assumeMerchantStand, setAssumeMerchantStand] = useState(false);
  const [assumeInvis, setAssumeInvis] = useState(false);
  const [assumeDash, setAssumeDash] = useState(false);

  const [internalPlayerInvincible, setInternalPlayerInvincible] = useState(false);
  const assumePlayerInvincible = invincibleProp ?? internalPlayerInvincible;
  const setAssumePlayerInvincible = onAssumePlayerInvincibleChange ?? setInternalPlayerInvincible;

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

  const [perTargetSplashDefense, setPerTargetSplashDefense] = useState(false);
  const [splashDefenseRows, setSplashDefenseRows] = useState<SplashDefenseRow[]>([]);

  const primarySplashDefense = useMemo(
    (): SplashDefenseRow => ({
      armor: targetEntity.armor ?? 0,
      resistance: targetEntity.resistance ?? 0,
      avoidance: targetEntity.avoidance ?? 0,
    }),
    [targetEntity.armor, targetEntity.resistance, targetEntity.avoidance],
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
            avoidance: primarySplashDefense.avoidance,
          }
        );
      }),
    );
  }, [perTargetSplashDefense, splashTargetCount, primarySplashDefense]);

  const splashSecondaryTargets = useMemo((): SplashSecondaryTarget[] | undefined => {
    if (!perTargetSplashDefense || splashTargetCount <= 0) return undefined;
    return Array.from({ length: splashTargetCount }, (_, index) => {
      const row = splashDefenseRows[index] ?? primarySplashDefense;
      return {
        armor: row.armor,
        resistance: row.resistance,
        avoidance: row.avoidance,
      };
    });
  }, [perTargetSplashDefense, splashTargetCount, splashDefenseRows, primarySplashDefense]);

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

  const state = useMemo(
    (): CombatSimOutgoingState => ({
      splashTargetCount,
      perTargetSplashDefense,
      splashDefenseRows,
      primarySplashDefense,
      splashSecondaryTargets,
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
    }),
    [
      splashTargetCount,
      perTargetSplashDefense,
      splashDefenseRows,
      primarySplashDefense,
      splashSecondaryTargets,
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
    ],
  );

  const actions = useMemo(
    (): CombatSimOutgoingActions => ({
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
    }),
    [
      setSplashTargetCount,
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
      setPlayerGold,
      setTargetStripConditionCount,
      setThrowItem,
      setAssumeChargeBuffs,
    ],
  );

  return { state, actions };
}
