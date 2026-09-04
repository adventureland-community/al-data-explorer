import type { ResolvedAutoSwing } from "./attackShareDps";
import type { FormulationComboResolution } from "./comboMobbing";
import { fearSpeedFlatReduction } from "./serverCombatOverrides";

export type CombatOverlayLine = {
  key: string;
  label: string;
  upliftDps: number;
  detail: string;
};

export function dynamicMobbingComboOverlayDescriptor(
  avgComboMult: number,
  procCount: number,
  packSize: number,
  detailSuffix = "",
): CombatOverlayLine | null {
  if (avgComboMult <= 1 || procCount <= 0) return null;
  return {
    key: "combo",
    label: "Mobbing combo",
    upliftDps: 0,
    detail: `pack ${packSize} · ~${avgComboMult.toFixed(
      2,
    )}× avg (${procCount} proc hits)${detailSuffix}`,
  };
}

export function comboOverlayDescriptor(
  comboStacks: number,
  comboMult: number,
  detailSuffix = "",
): CombatOverlayLine | null {
  if (comboMult <= 1) return null;
  return {
    key: "combo",
    label: "Mobbing combo",
    upliftDps: 0,
    detail: `${comboStacks} stacks · ${comboMult.toFixed(2)}× attack${detailSuffix}`,
  };
}

export function formulationComboOverlay(
  combo: FormulationComboResolution,
  comboStacks: number,
): CombatOverlayLine | null {
  return combo.dynamic
    ? dynamicMobbingComboOverlayDescriptor(combo.comboMult, combo.procCount, combo.packSize)
    : comboOverlayDescriptor(comboStacks, combo.comboMult);
}

export function fearOverlayDescriptor(
  fearInfo: { targetCount: number; courageBudget: number; fear: number },
  fearMult: number,
  detailSuffix = "",
): CombatOverlayLine | null {
  if (fearMult >= 1) return null;
  const speedFlat = fearSpeedFlatReduction(fearInfo.fear);
  const speedNote = speedFlat > 0 ? ` · −${speedFlat} speed` : "";
  return {
    key: "fear",
    label: "Fear",
    upliftDps: 0,
    detail: `${fearInfo.targetCount} targets − ${fearInfo.courageBudget} courage → fear ${fearInfo.fear} · ${fearMult}× attack${speedNote}${detailSuffix}`,
  };
}

export function attackShareOverlayDescriptor(
  autoSwing: ResolvedAutoSwing | undefined,
  baseHit: number,
  detailSuffix = "",
): CombatOverlayLine | null {
  if (!autoSwing?.skillKey || autoSwing.perSwingDamage <= baseHit) return null;
  return {
    key: `skill:${autoSwing.skillKey}`,
    label: autoSwing.skillLabel ?? autoSwing.skillKey,
    upliftDps: 0,
    detail: `${autoSwing.skillDetail ?? "attack-share"}${detailSuffix}`,
  };
}

/** Formulation: informational overlays use dps 0 (uplift already in totals). */
export function formulationAbilityLine(descriptor: CombatOverlayLine): {
  key: string;
  label: string;
  dps: number;
  detail: string;
} {
  return {
    key: descriptor.key,
    label: descriptor.label,
    dps: descriptor.upliftDps,
    detail: descriptor.detail,
  };
}

/** Event sim: attribution overlays use dps 0; uplift noted in detail when non-zero. */
export function eventAttributionLine(descriptor: CombatOverlayLine): {
  key: string;
  label: string;
  dps: number;
  detail: string;
} {
  const upliftNote =
    descriptor.upliftDps > 0 ? ` (~${descriptor.upliftDps.toFixed(1)} DPS in totals)` : "";
  return {
    key: descriptor.key,
    label: descriptor.label,
    dps: 0,
    detail: `${descriptor.detail}${upliftNote}`,
  };
}
