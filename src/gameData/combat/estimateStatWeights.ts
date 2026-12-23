import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { LoadoutClassDef } from "../loadoutStats";
import { estimateTotalDps } from "./estimateTotalDps";
import { resolveCombatStatsFromLoadout } from "./resolveCombatStats";
import type { CombatEntity } from "./types";

export type StatWeightLine = {
  stat: string;
  label: string;
  dpsPerPoint: number;
  dpsPer10: number;
};

const MAIN_STATS = ["int", "str", "dex", "vit", "for"] as const;
const DIRECT_STATS: (keyof CombatEntity)[] = [
  "attack",
  "frequency",
  "apiercing",
  "rpiercing",
  "crit",
  "critdamage",
];

function makeSeededRng(): () => number {
  let state = 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function evalStatWeightDps(
  stats: CombatEntity,
  target: Pick<CombatEntity, "armor" | "resistance" | "hp">,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  classKey: string | undefined,
): number {
  return estimateTotalDps(stats, target, G, gear, {
    mode: "event",
    durationMs: 20_000,
    assumePlayerInvincible: true,
    useSkillRotation: false,
    classKey,
    rng: makeSeededRng(),
  }).totalDps;
}

/**
 * Pawn-style marginal DPS weights via finite differences on the Event Sim.
 * Main stats bump class sheet values; direct stats bump resolved combat entity.
 */
export function estimateStatWeights(args: {
  characterClass: LoadoutClassDef;
  level: number;
  gear: { [slot in SlotType]?: ItemInfo };
  G: CustomGData;
  target: Pick<CombatEntity, "armor" | "resistance" | "hp">;
  classKey?: string;
}): StatWeightLine[] {
  const { characterClass, level, gear, G, target, classKey } = args;
  const baseStats = resolveCombatStatsFromLoadout({ characterClass, level, gear, G });
  const baseDps = evalStatWeightDps(baseStats, target, G, gear, classKey);

  const lines: StatWeightLine[] = [];

  const mainDelta = 10;
  for (const stat of MAIN_STATS) {
    const current = baseStats[stat] ?? 0;
    const bumped = resolveCombatStatsFromLoadout({
      characterClass,
      level,
      gear,
      G,
      statOverrides: { [stat]: current + mainDelta },
    });
    const dps = evalStatWeightDps(bumped, target, G, gear, classKey);
    const gain = dps - baseDps;
    if (Math.abs(gain) > 0.001) {
      const perPoint = gain / mainDelta;
      lines.push({
        stat,
        label: stat,
        dpsPerPoint: perPoint,
        dpsPer10: perPoint * 10,
      });
    }
  }

  for (const stat of DIRECT_STATS) {
    const current = (baseStats as CombatEntity)[stat as keyof CombatEntity];
    if (typeof current !== "number") continue;
    const delta = stat === "frequency" ? 0.1 : 10;
    const bumpedEntity = {
      ...baseStats,
      [stat]: current + delta,
    };
    const dps = evalStatWeightDps(bumpedEntity, target, G, gear, classKey);
    const gain = dps - baseDps;
    if (Math.abs(gain) > 0.001) {
      const perPoint = gain / delta;
      lines.push({
        stat,
        label: stat,
        dpsPerPoint: perPoint,
        dpsPer10: perPoint * 10,
      });
    }
  }

  return lines.sort((a, b) => b.dpsPer10 - a.dpsPer10);
}
