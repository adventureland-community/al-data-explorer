import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { buildCombatTimelineBreakdown } from "./combatTimelineBreakdown";
import { runCombatTimelineLoop } from "./combatTimelineLoop";
import { buildCombatTimelineRun } from "./combatTimelineSetup";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { CombatEntity, CombatSimOptions, DpsBreakdown } from "./types";
import type { TotalDpsOptions } from "./totalDpsTypes";

/** Event-driven combat timeline with burn DoT ticks and sugarrush frequency buffs. */
export function simulateCombatTimeline(
  source: CombatEntity,
  target: HitDamageTarget & Pick<CombatEntity, "hp" | "mp" | "humanoid" | "frequency">,
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  options?: TotalDpsOptions,
): DpsBreakdown {
  const run = buildCombatTimelineRun(source, target, gear, G, options);
  if (run.earlyBreakdown) {
    return run.earlyBreakdown;
  }
  const { sim } = run;
  if (!sim) {
    throw new Error("combat timeline run missing sim state");
  }
  runCombatTimelineLoop(sim);
  return buildCombatTimelineBreakdown(sim);
}

/** @deprecated Use simulateCombatTimeline */
export function simulateAutoAttackTimeline(
  source: CombatEntity,
  target: Pick<CombatEntity, "armor" | "resistance" | "hp">,
  options?: CombatSimOptions,
): DpsBreakdown {
  return simulateCombatTimeline(
    source,
    target as HitDamageTarget & Pick<CombatEntity, "hp" | "mp" | "humanoid" | "frequency">,
    {},
    {} as CustomGData,
    options,
  );
}
