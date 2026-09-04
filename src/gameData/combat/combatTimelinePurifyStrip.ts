import type { CustomGData } from "../../GDataContext";
import { endTimelineAuraAt } from "./combatTimelineEvents";
import type { TimelineTickState } from "./combatTimelineTickState";
import { isPurifyStrippableCondition } from "./purifyStrip";
import type { TargetConditionStripResult } from "./targetIncDmgAmpEventSim";
import { createWovenStackState, wovenStacksAt } from "./wovenStackEventSim";

/**
 * Server complete_attack purify: delete strippable target.s conditions (+400 each).
 * Clears event-sim parallel state (amp windows, burns, woven, stack, fixed dots, auras).
 */
export function applyLivePurifyStrip(
  G: CustomGData,
  tickState: TimelineTickState,
  tMs: number,
  stripTracked: (t: number) => TargetConditionStripResult,
): TargetConditionStripResult {
  const tracked = stripTracked(tMs);
  const keys = new Set(tracked.keys);

  if (tickState.burns.length > 0 && isPurifyStrippableCondition(G, "burned")) {
    keys.add("burned");
    tickState.burns = [];
  }

  if (wovenStacksAt(tickState.targetWoven, tMs) > 0 && isPurifyStrippableCondition(G, "woven")) {
    keys.add("woven");
    tickState.targetWoven = createWovenStackState();
  }

  if (
    tickState.rogueHitIndex > 0 &&
    tMs < tickState.rogueStackUntil &&
    isPurifyStrippableCondition(G, "stack")
  ) {
    keys.add("stack");
    tickState.rogueHitIndex = 0;
    tickState.rogueStackUntil = 0;
  }

  if (tickState.fixedDots.length > 0) {
    // ActiveFixedDot has no key; merchant throw keeps one of eburn/eheal (both strippable).
    if (isPurifyStrippableCondition(G, "eburn") || isPurifyStrippableCondition(G, "eheal")) {
      keys.add(tickState.fixedDots[0]!.healPerTick > 0 ? "eheal" : "eburn");
      tickState.fixedDots = [];
    }
  }

  for (const key of keys) {
    endTimelineAuraAt(tickState.timelineAuras, key, tMs, "target");
  }

  return { keys: [...keys], count: keys.size };
}
