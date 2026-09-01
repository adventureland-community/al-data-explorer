import type { CustomGData } from "../../GDataContext";
import { rollAbilityProcsOnHit } from "./abilityProc";
import type { GearAbility } from "./estimateAbilityDps";
import { collectGearAbilities } from "./estimateAbilityDps";
import type { HitDamageTarget } from "./estimateHitDamage";
import { mapProcMultipliers } from "./mapProcMultipliers";

export type GearAbilities = ReturnType<typeof collectGearAbilities>;

export type EventHitProcResult = {
  extraDamage: number;
  byKey: Record<string, number>;
  sugarrushProc: boolean;
  debuffProcs: Record<string, number>;
};

/** Live HP for server `target.hp > attack` lethal guards during event sim. */
export function targetAtHp(target: HitDamageTarget, hp: number): HitDamageTarget {
  return { ...target, hp };
}

export function rollEventHitProcs(
  hitDamage: number,
  abilities: GearAbilities,
  rng: () => number,
  args: {
    forcePoison: boolean;
    G: CustomGData;
    mapKey?: string;
    target: HitDamageTarget;
  },
): EventHitProcResult {
  const otherAbilities = { ...abilities };
  delete otherAbilities.burn;
  const procs = rollAbilityProcsOnHit(hitDamage, otherAbilities, rng, {
    forcePoison: args.forcePoison,
    G: args.G,
    mapProc: mapProcMultipliers(args.G, args.mapKey),
    target: args.target,
  });
  return {
    extraDamage: procs.total,
    byKey: procs.byKey,
    sugarrushProc: procs.sugarrushProcs > 0,
    debuffProcs: procs.debuffProcs,
  };
}

export function mergeEventHitProcs(
  result: EventHitProcResult,
  abilityTotals: Record<string, number>,
  debuffProcCounts: Record<string, number>,
  onDebuffProc?: (key: string) => void,
): number {
  for (const [key, amount] of Object.entries(result.byKey)) {
    abilityTotals[key] = (abilityTotals[key] ?? 0) + amount;
  }
  for (const [key, count] of Object.entries(result.debuffProcs)) {
    debuffProcCounts[key] = (debuffProcCounts[key] ?? 0) + count;
    if (count > 0) onDebuffProc?.(key);
  }
  return result.extraDamage;
}

export function withEventDebuffProcCounts(
  lines: { key: string; label: string; detail: string }[],
  debuffProcCounts: Record<string, number>,
): { key: string; label: string; detail: string }[] {
  return lines.map((line) => ({
    ...line,
    detail:
      debuffProcCounts[line.key] != null
        ? `${line.detail} · ${debuffProcCounts[line.key]} procs rolled`
        : line.detail,
  }));
}

export type { GearAbility };
