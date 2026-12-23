import LZString from "lz-string";
import { ClassKey, ItemInfo, SlotType } from "typed-adventureland";

import { SavedLoadout } from "../GearPlanner/types";
import { cloneLoadoutGear } from "./loadoutStats";
import {
  type CombatSimUrlOptions,
  parseCombatSimParams,
  writeCombatSimParams,
} from "./combatSimUrl";

export type LoadoutUrlState = {
  gear: { [slot in SlotType]?: ItemInfo };
  classKey?: ClassKey;
  level: number;
  target?: string;
} & CombatSimUrlOptions;

const GEAR_PARAM = "gear";
const CLASS_PARAM = "class";
const LEVEL_PARAM = "level";
const MONSTER_PARAM = "monster";
const LEGACY_TARGET_PARAM = "target";

export function encodeLoadoutParam(state: LoadoutUrlState): string {
  const payload = JSON.stringify({
    gear: state.gear,
    className: state.classKey,
    level: state.level,
    target: state.target,
    splashTargetCount: state.splashTargetCount,
    assumeChargeBuffs: state.assumeChargeBuffs,
    useSkillRotation: state.useSkillRotation,
    assumeMarked: state.assumeMarked,
    assumeFieldgenDampening: state.assumeFieldgenDampening,
    assumeConsumables: state.assumeConsumables,
    comboStacks: state.comboStacks,
    inventory: state.inventory,
    throwItem: state.throwItem,
    targetStripConditionCount: state.targetStripConditionCount,
    playerGold: state.playerGold,
    potionSim: state.potionSim,
    gearSwaps: state.gearSwaps,
  });
  return LZString.compressToEncodedURIComponent(payload);
}

export function decodeLoadoutParam(raw: string | null): LoadoutUrlState | null {
  if (!raw) return null;
  try {
    const json = LZString.decompressFromEncodedURIComponent(raw);
    if (!json) return null;
    const parsed = JSON.parse(json) as {
      gear?: { [slot in SlotType]?: ItemInfo };
      className?: ClassKey;
      classKey?: ClassKey;
      level?: number;
      target?: string;
      splashTargetCount?: number;
      assumeChargeBuffs?: boolean;
      useSkillRotation?: boolean;
      assumeMarked?: boolean;
      assumeFieldgenDampening?: boolean;
      assumeConsumables?: boolean;
      comboStacks?: number;
      inventory?: string[];
      throwItem?: string;
      targetStripConditionCount?: number;
      playerGold?: number;
      potionSim?: import("./combat/potionsAndElixirs").PotionSimConfig;
      gearSwaps?: import("./combatSimUrl").GearSwapUrlEntry[];
    };
    if (!parsed || typeof parsed !== "object") return null;
    return {
      gear: cloneLoadoutGear(parsed.gear ?? {}),
      classKey: parsed.classKey ?? parsed.className,
      level:
        typeof parsed.level === "number" && Number.isFinite(parsed.level)
          ? Math.min(200, Math.max(1, Math.round(parsed.level)))
          : 1,
      target: typeof parsed.target === "string" ? parsed.target : undefined,
      splashTargetCount:
        typeof parsed.splashTargetCount === "number"
          ? Math.min(5, Math.max(0, Math.round(parsed.splashTargetCount)))
          : undefined,
      assumeChargeBuffs: parsed.assumeChargeBuffs,
      useSkillRotation: parsed.useSkillRotation,
      assumeMarked: parsed.assumeMarked,
      assumeFieldgenDampening: parsed.assumeFieldgenDampening,
      assumeConsumables: parsed.assumeConsumables,
      comboStacks:
        typeof parsed.comboStacks === "number"
          ? Math.min(12, Math.max(1, Math.round(parsed.comboStacks)))
          : undefined,
      inventory: Array.isArray(parsed.inventory)
        ? parsed.inventory.filter((item): item is string => typeof item === "string")
        : undefined,
      throwItem: typeof parsed.throwItem === "string" ? parsed.throwItem : undefined,
      targetStripConditionCount:
        typeof parsed.targetStripConditionCount === "number"
          ? Math.min(20, Math.max(0, Math.round(parsed.targetStripConditionCount)))
          : undefined,
      playerGold:
        typeof parsed.playerGold === "number" && parsed.playerGold >= 0
          ? Math.round(parsed.playerGold)
          : undefined,
      potionSim: parsed.potionSim,
      gearSwaps: Array.isArray(parsed.gearSwaps) ? parsed.gearSwaps : undefined,
    };
  } catch {
    return null;
  }
}

export function loadoutFromSaved(saved: SavedLoadout): LoadoutUrlState {
  return {
    gear: cloneLoadoutGear(saved.gear),
    classKey: saved.classKey,
    level: saved.level,
  };
}

export function parseGearPlannerSearchParams(
  searchParams: URLSearchParams,
): LoadoutUrlState | null {
  const fromGear = decodeLoadoutParam(searchParams.get(GEAR_PARAM));
  const simFromUrl = parseCombatSimParams(searchParams);

  if (fromGear) {
    const monsterFromUrl = searchParams.get(MONSTER_PARAM) ?? searchParams.get(LEGACY_TARGET_PARAM);
    return {
      ...fromGear,
      target: monsterFromUrl ?? fromGear.target,
      splashTargetCount: fromGear.splashTargetCount ?? simFromUrl.splashTargetCount,
      assumeChargeBuffs: fromGear.assumeChargeBuffs ?? simFromUrl.assumeChargeBuffs,
      useSkillRotation: fromGear.useSkillRotation ?? simFromUrl.useSkillRotation,
      assumeMarked: fromGear.assumeMarked ?? simFromUrl.assumeMarked,
      assumeFieldgenDampening:
        fromGear.assumeFieldgenDampening ?? simFromUrl.assumeFieldgenDampening,
      assumeConsumables: fromGear.assumeConsumables ?? simFromUrl.assumeConsumables,
      comboStacks: fromGear.comboStacks ?? simFromUrl.comboStacks,
      inventory: fromGear.inventory ?? simFromUrl.inventory,
      throwItem: fromGear.throwItem ?? simFromUrl.throwItem,
      targetStripConditionCount:
        fromGear.targetStripConditionCount ?? simFromUrl.targetStripConditionCount,
      playerGold: fromGear.playerGold ?? simFromUrl.playerGold,
      potionSim: fromGear.potionSim ?? simFromUrl.potionSim,
      mapKey: fromGear.mapKey ?? simFromUrl.mapKey,
      gearSwaps: fromGear.gearSwaps ?? simFromUrl.gearSwaps,
    };
  }

  const classKey = searchParams.get(CLASS_PARAM);
  const levelRaw = searchParams.get(LEVEL_PARAM);
  const target = searchParams.get(MONSTER_PARAM) ?? searchParams.get(LEGACY_TARGET_PARAM);
  const hasSim =
    simFromUrl.splashTargetCount != null ||
    simFromUrl.assumeChargeBuffs != null ||
    simFromUrl.useSkillRotation != null ||
    simFromUrl.assumeMarked != null ||
    simFromUrl.assumeFieldgenDampening != null ||
    simFromUrl.assumeConsumables != null ||
    simFromUrl.comboStacks != null ||
    simFromUrl.inventory != null ||
    simFromUrl.throwItem != null ||
    simFromUrl.targetStripConditionCount != null ||
    simFromUrl.playerGold != null ||
    simFromUrl.potionSim != null ||
    simFromUrl.mapKey != null ||
    simFromUrl.gearSwaps != null;
  if (!classKey && !levelRaw && !target && !hasSim) return null;

  return {
    gear: {},
    classKey: (classKey as ClassKey | null) ?? undefined,
    level: levelRaw ? Math.min(200, Math.max(1, Number(levelRaw) || 1)) : 1,
    target: target ?? undefined,
    ...simFromUrl,
  };
}

export function writeGearPlannerSearchParams(
  current: URLSearchParams,
  state: LoadoutUrlState,
): URLSearchParams {
  const next = new URLSearchParams(current);
  const hasGear = Object.keys(state.gear).length > 0;

  if (hasGear) {
    next.set(GEAR_PARAM, encodeLoadoutParam(state));
    next.delete(CLASS_PARAM);
    next.delete(LEVEL_PARAM);
  } else {
    next.delete(GEAR_PARAM);
    if (state.classKey) next.set(CLASS_PARAM, state.classKey);
    else next.delete(CLASS_PARAM);
    if (state.level !== 1) next.set(LEVEL_PARAM, String(state.level));
    else next.delete(LEVEL_PARAM);
  }

  if (state.target && state.target !== "ent") next.set(MONSTER_PARAM, state.target);
  else next.delete(MONSTER_PARAM);
  next.delete(LEGACY_TARGET_PARAM);

  writeCombatSimParams(next, state);

  return next;
}

export function buildShareUrl(pathname: string, searchParams: URLSearchParams): string {
  const qs = searchParams.toString();
  return `${window.location.origin}${pathname}${qs ? `?${qs}` : ""}`;
}

export function toSavedLoadout(state: LoadoutUrlState): SavedLoadout {
  return {
    gear: cloneLoadoutGear(state.gear),
    classKey: state.classKey,
    level: state.level,
  };
}
