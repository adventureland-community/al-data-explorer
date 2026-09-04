import type { CustomGData } from "../../GDataContext";
import type { ResolvedAutoSwing } from "./attackShareDps";
import {
  attackShareOverlayDescriptor,
  comboOverlayDescriptor,
  dynamicMobbingComboOverlayDescriptor,
  eventAttributionLine,
  fearOverlayDescriptor,
} from "./combatOverlayDescriptors";
import { estimateClassBuffUplift } from "./classBuffDps";
import type { KillBuffEventState } from "./killBuffEventSim";
import { gSkill } from "./gIndexTypes";
import { rogueStackMaxFromG } from "./hitModifiers";
import { SERVER_ROGUE_STACK_MS } from "./serverCombatOverrides";

export type EventAbilityLine = { key: string; label: string; dps: number; detail: string };

function uniqueOverlayKey(seen: Set<string>, key: string): string {
  if (!seen.has(key)) return key;
  const overlayKey = `${key}:overlay`;
  if (!seen.has(overlayKey)) return overlayKey;
  for (let i = 2; ; i += 1) {
    const candidate = `${key}:overlay${i}`;
    if (!seen.has(candidate)) return candidate;
  }
}

/** Merge rolled ability lines with informational overlays; keys stay unique for React. */
export function mergeEventAbilityLines(
  base: EventAbilityLine[],
  overlays: EventAbilityLine[],
): EventAbilityLine[] {
  const seen = new Set(base.map((line) => line.key));
  const out: EventAbilityLine[] = base.map((line) => ({
    ...line,
    detail: line.detail ?? "",
  }));
  for (const line of overlays) {
    const key = uniqueOverlayKey(seen, line.key);
    seen.add(key);
    out.push({ ...line, key });
  }
  return out;
}

export function buildEventSimOverlayLines(args: {
  G: CustomGData;
  comboMult: number;
  comboStacks: number;
  fearMult: number;
  fearInfo: { targetCount: number; courageBudget: number; fear: number };
  autoSwing?: ResolvedAutoSwing;
  baseHit: number;
  options?: {
    useSkillRotation?: boolean;
    classKey?: string;
    playerLevel?: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
  };
  classBaseOutput: number;
  autoDamage: number;
  hits: number;
  seconds: number;
  buffDisplayHit: number;
  killBuffEvent: KillBuffEventState;
  durationMs: number;
  scaledBaseHit: number;
  sneakBonusDamage: number;
  rogueStackBonusDamage: number;
  sneakMult: number;
  eventReflectReturn?: { dps: number; detail: string } | null;
  eventDreturnReturn?: { dps: number; detail: string } | null;
  dynamicMobbingCombo?: boolean;
  avgMobbingComboMult?: number;
  mobbingComboProcCount?: number;
  mobPackSize?: number;
}): EventAbilityLine[] {
  const {
    G,
    comboMult,
    comboStacks,
    fearMult,
    fearInfo,
    autoSwing,
    baseHit,
    options,
    classBaseOutput,
    autoDamage,
    hits,
    seconds,
    buffDisplayHit,
    killBuffEvent,
    durationMs,
    scaledBaseHit,
    sneakBonusDamage,
    rogueStackBonusDamage,
    sneakMult,
    eventReflectReturn,
    eventDreturnReturn,
    dynamicMobbingCombo,
    avgMobbingComboMult,
    mobbingComboProcCount,
    mobPackSize,
  } = args;
  const suffix = " · event sim";
  const overlays: EventAbilityLine[] = [];

  const dynamicComboOverlay =
    dynamicMobbingCombo &&
    avgMobbingComboMult != null &&
    mobbingComboProcCount != null &&
    mobPackSize != null
      ? dynamicMobbingComboOverlayDescriptor(
          avgMobbingComboMult,
          mobbingComboProcCount,
          mobPackSize,
          suffix,
        )
      : null;
  if (dynamicComboOverlay) {
    overlays.push(eventAttributionLine(dynamicComboOverlay));
  } else {
    const comboOverlay = comboOverlayDescriptor(comboStacks, comboMult, suffix);
    if (comboOverlay) overlays.push(eventAttributionLine(comboOverlay));
  }
  const fearOverlay = fearOverlayDescriptor(fearInfo, fearMult, suffix);
  if (fearOverlay) overlays.push(eventAttributionLine(fearOverlay));
  const swingOverlay = attackShareOverlayDescriptor(autoSwing, baseHit, suffix);
  if (swingOverlay) overlays.push(eventAttributionLine(swingOverlay));
  if (options?.useSkillRotation && options.classKey) {
    const classBuffLines = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput: classBaseOutput,
      autoAttackDps: autoDamage / seconds,
      hitDamage: buffDisplayHit,
    }).lines;
    for (const line of classBuffLines) {
      overlays.push(
        eventAttributionLine({
          key: line.key,
          label: line.label,
          upliftDps: line.dps,
          detail: line.detail ? `${line.detail}${suffix}` : "event sim",
        }),
      );
    }
  }
  for (const line of killBuffEvent.abilityLines({
    durationMs,
    autoDamageTotal: autoDamage,
    hits,
    scaledBaseHit,
    seconds,
    detailSuffix: suffix,
  })) {
    overlays.push(
      eventAttributionLine({
        key: line.key,
        label: line.label,
        upliftDps: line.dps,
        detail: line.detail,
      }),
    );
  }
  if (eventReflectReturn) {
    overlays.push({
      key: "reflection_return",
      label: "Reflection return",
      dps: eventReflectReturn.dps,
      detail: eventReflectReturn.detail,
    });
  }
  if (eventDreturnReturn) {
    overlays.push({
      key: "dreturn_return",
      label: "Damage return",
      dps: eventDreturnReturn.dps,
      detail: eventDreturnReturn.detail,
    });
  }
  if (sneakBonusDamage > 0 && options?.useSkillRotation && options.classKey === "rogue") {
    overlays.push(
      eventAttributionLine({
        key: "skill:invis",
        label: gSkill(G, "invis")?.name ?? "Assassin's Smoke",
        upliftDps: sneakBonusDamage / seconds,
        detail: `${sneakMult}× sneak hits${suffix}`,
      }),
    );
  }
  if (rogueStackBonusDamage > 0 && options?.classKey === "rogue") {
    overlays.push(
      eventAttributionLine({
        key: "stack",
        label: "Rogue stack",
        upliftDps: rogueStackBonusDamage / seconds,
        detail: `+stack per hit (cap ${rogueStackMaxFromG(G)}, ${
          SERVER_ROGUE_STACK_MS / 1000
        }s refresh)${suffix}`,
      }),
    );
  }

  return overlays;
}
