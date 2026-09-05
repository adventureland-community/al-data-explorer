import type { CustomGData } from "../../GDataContext";
import {
  rollAbilityProcsOnHit,
  tryRollBurnProcOnHit,
  tryRollStunStatProc,
  type ActiveBurn,
} from "./abilityProc";
import type { GearAbility } from "./estimateAbilityDps";
import { collectGearAbilities } from "./estimateAbilityDps";
import type { HitDamageTarget } from "./estimateHitDamage";
import { STUN_PROC_DURATION_MS_SERVER } from "./gConditions";
import { mapProcMultipliers } from "./mapProcMultipliers";
import type { CombatEntity } from "./types";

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

/** Shared burn + gear proc + stun roll path for timeline autos and proccing skills. */
export function applyTimelineOnHitProcs(args: {
  hitDamage: number;
  t: number;
  procTarget: HitDamageTarget;
  burns: ActiveBurn[];
  burnAbility: GearAbility | undefined;
  G: CustomGData;
  source: CombatEntity;
  abilities: GearAbilities;
  rng: () => number;
  forcePoison: boolean;
  mapKey?: string;
  abilityTotals: Record<string, number>;
  debuffProcCounts: Record<string, number>;
  onTargetCondition: (key: string, durationMs?: number) => void;
  sugarrushUntil: number;
  sugarrushDuration: number;
}): { burns: ActiveBurn[]; extraAbilityDamage: number; sugarrushUntil: number } {
  const burnsBefore = args.burns;
  const burns = tryRollBurnProcOnHit(
    args.burns,
    args.hitDamage,
    args.burnAbility,
    args.procTarget,
    args.G,
    args.rng,
    mapProcMultipliers(args.G, args.mapKey),
  );
  // Server complete_attack add_condition burned — track for purify strip + target aura.
  if (burns !== burnsBefore && burns[0]) {
    args.onTargetCondition("burned", burns[0].msRemaining);
  }
  const procResult = rollEventHitProcs(args.hitDamage, args.abilities, args.rng, {
    forcePoison: args.forcePoison,
    G: args.G,
    mapKey: args.mapKey,
    target: args.procTarget,
  });
  const stunnedBefore = args.debuffProcCounts.stunned ?? 0;
  tryRollStunStatProc(
    args.hitDamage,
    args.source,
    args.procTarget,
    procResult.debuffProcs,
    args.rng,
  );
  const extraAbilityDamage = mergeEventHitProcs(
    procResult,
    args.abilityTotals,
    args.debuffProcCounts,
    (key) => args.onTargetCondition(key),
  );
  if ((args.debuffProcCounts.stunned ?? 0) > stunnedBefore) {
    args.onTargetCondition("stunned", STUN_PROC_DURATION_MS_SERVER);
  }
  let { sugarrushUntil } = args;
  if (procResult.sugarrushProc) {
    sugarrushUntil = Math.max(sugarrushUntil, args.t + args.sugarrushDuration);
  }
  return { burns, extraAbilityDamage, sugarrushUntil };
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
