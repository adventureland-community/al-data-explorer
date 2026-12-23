import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { MonsterKey, SlotType, ItemInfo, ClassKey } from "typed-adventureland";

import { COMBAT_SIM_DEFAULTS, type GearSwapUrlEntry } from "../gameData/combatSimUrl";
import type { GearSwapDraft } from "../Shared/CombatSimGearSwaps";
import { type PotionSimConfig } from "../gameData/combat/potionsAndElixirs";
import {
  LoadoutUrlState,
  parseGearPlannerSearchParams,
  writeGearPlannerSearchParams,
} from "../gameData/loadoutUrl";
import { SelectedCharacterClass } from "./types";

export function useGearPlannerUrlState(args: {
  classes: SelectedCharacterClass[];
  gear: { [slot in SlotType]?: ItemInfo };
  selectedClass?: SelectedCharacterClass;
  level: number;
  targetMonster: MonsterKey;
  splashTargetCount: number;
  assumeChargeBuffs: boolean;
  useSkillRotation: boolean;
  assumeMarked: boolean;
  assumeFieldgenDampening: boolean;
  assumeConsumables: boolean;
  skillInventory: string[];
  throwItem: string;
  targetStripConditionCount: number;
  playerGold: number;
  comboStacks: number;
  potionSim: PotionSimConfig;
  mapKey?: string;
  gearSwapDrafts: GearSwapDraft[];
  setGear: (gear: { [slot in SlotType]?: ItemInfo }) => void;
  setSelectedClass: (c: SelectedCharacterClass | undefined) => void;
  setLevel: (level: number) => void;
  setTargetMonster: (key: MonsterKey) => void;
  setSplashTargetCount: (count: number) => void;
  setAssumeChargeBuffs: (value: boolean) => void;
  setUseSkillRotation: (value: boolean) => void;
  setAssumeMarked: (value: boolean) => void;
  setAssumeFieldgenDampening: (value: boolean) => void;
  setAssumeConsumables: (value: boolean) => void;
  setSkillInventory: (items: string[]) => void;
  setThrowItem: (item: string) => void;
  setTargetStripConditionCount: (count: number) => void;
  setPlayerGold: (gold: number) => void;
  setComboStacks: (count: number) => void;
  setPotionSim: (value: PotionSimConfig) => void;
  setMapKey: (key: string | undefined) => void;
  setGearSwapDrafts: (next: GearSwapDraft[]) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const hydrated = useRef(false);
  const skipNextSync = useRef(false);

  useEffect(() => {
    if (hydrated.current || args.classes.length === 0) return;
    const parsed = parseGearPlannerSearchParams(searchParams);
    skipNextSync.current = true;
    if (parsed) {
      if (Object.keys(parsed.gear).length > 0) {
        args.setGear(parsed.gear);
      }
      if (parsed.classKey) {
        const cls = args.classes.find((c) => c.className === parsed.classKey);
        if (cls) args.setSelectedClass(cls);
      }
      if (parsed.level) args.setLevel(parsed.level);
      if (parsed.target) args.setTargetMonster(parsed.target as MonsterKey);
      if (parsed.splashTargetCount != null) args.setSplashTargetCount(parsed.splashTargetCount);
      if (parsed.assumeChargeBuffs != null) args.setAssumeChargeBuffs(parsed.assumeChargeBuffs);
      if (parsed.useSkillRotation != null) args.setUseSkillRotation(parsed.useSkillRotation);
      if (parsed.assumeMarked != null) args.setAssumeMarked(parsed.assumeMarked);
      if (parsed.assumeFieldgenDampening != null) {
        args.setAssumeFieldgenDampening(parsed.assumeFieldgenDampening);
      }
      if (parsed.assumeConsumables != null) args.setAssumeConsumables(parsed.assumeConsumables);
      if (parsed.inventory != null) args.setSkillInventory(parsed.inventory);
      if (parsed.throwItem != null) args.setThrowItem(parsed.throwItem);
      if (parsed.targetStripConditionCount != null) {
        args.setTargetStripConditionCount(parsed.targetStripConditionCount);
      }
      if (parsed.playerGold != null) args.setPlayerGold(parsed.playerGold);
      if (parsed.comboStacks != null) args.setComboStacks(parsed.comboStacks);
      if (parsed.potionSim != null) args.setPotionSim(parsed.potionSim);
      if (parsed.mapKey != null) args.setMapKey(parsed.mapKey);
      if (parsed.gearSwaps && parsed.gearSwaps.length > 0) {
        args.setGearSwapDrafts(
          parsed.gearSwaps.map((entry, idx) => ({
            id: `swap-url-${idx}`,
            triggerKind: entry.triggerKind,
            impactScope: entry.impactScope,
            castSkillKey: entry.castSkillKey || "",
            conditionKey: entry.conditionKey,
            targetMode: entry.targetMode,
            weaponKey: entry.weaponKey,
            weaponLevel: entry.weaponLevel,
            savedLoadoutName: entry.savedLoadoutName,
            swapDelayMs: entry.swapDelayMs,
          })),
        );
      }
    }
    hydrated.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate once after G.classes loads
  }, [args.classes.length]);

  useEffect(() => {
    if (!hydrated.current) return;
    if (skipNextSync.current) {
      skipNextSync.current = false;
      return;
    }

    const gearSwaps: GearSwapUrlEntry[] = args.gearSwapDrafts
      .filter((d) => Boolean(d.weaponKey) || Boolean(d.savedLoadoutName))
      .map((d) => ({
        triggerKind: d.triggerKind,
        impactScope: d.impactScope,
        castSkillKey: d.castSkillKey || "",
        conditionKey: d.conditionKey,
        targetMode: d.targetMode,
        weaponKey: d.weaponKey,
        weaponLevel: d.weaponLevel,
        savedLoadoutName: d.savedLoadoutName,
        swapDelayMs: d.swapDelayMs,
      }));

    const state: LoadoutUrlState = {
      gear: args.gear,
      classKey: args.selectedClass?.className as ClassKey | undefined,
      level: args.level,
      target: args.targetMonster,
      splashTargetCount: args.splashTargetCount,
      assumeChargeBuffs: args.assumeChargeBuffs,
      useSkillRotation: args.useSkillRotation,
      assumeMarked: args.assumeMarked,
      assumeFieldgenDampening: args.assumeFieldgenDampening,
      assumeConsumables: args.assumeConsumables,
      inventory: args.skillInventory,
      throwItem: args.throwItem || undefined,
      targetStripConditionCount: args.targetStripConditionCount || undefined,
      playerGold: args.playerGold || undefined,
      comboStacks: args.comboStacks,
      potionSim: args.potionSim,
      mapKey: args.mapKey,
      gearSwaps: gearSwaps.length > 0 ? gearSwaps : undefined,
    };
    const next = writeGearPlannerSearchParams(searchParams, state);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    args.gear,
    args.selectedClass,
    args.level,
    args.targetMonster,
    args.splashTargetCount,
    args.assumeChargeBuffs,
    args.useSkillRotation,
    args.assumeMarked,
    args.assumeFieldgenDampening,
    args.assumeConsumables,
    args.skillInventory,
    args.throwItem,
    args.targetStripConditionCount,
    args.playerGold,
    args.comboStacks,
    args.potionSim,
    args.mapKey,
    args.gearSwapDrafts,
    searchParams,
    setSearchParams,
  ]);
}

export { COMBAT_SIM_DEFAULTS };
