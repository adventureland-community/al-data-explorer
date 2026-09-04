import type { CustomGData } from "../../GDataContext";
import { timelineAuraActiveAt, type TimelineAuraBook } from "./combatTimelineEvents";
import { resolveChaseRepositionMs } from "./monsterCombatUptime";

/**
 * Event-sim warp/escapist delay: live tangled aura caps charge speed (server calculate_common_stats).
 * Falls back to formulation average when woven stacks were not provided.
 */
export function eventChaseRepositionMs(args: {
  G: CustomGData;
  targetMonsterKey?: string;
  timelineAuras: TimelineAuraBook;
  tMs: number;
  wovenStacks?: number;
  fallbackMs?: number;
  assumeNightSchedule?: boolean;
}): number {
  const nightOpts = { assumeNightSchedule: args.assumeNightSchedule };
  if (args.wovenStacks == null) {
    return (
      args.fallbackMs ?? resolveChaseRepositionMs(args.G, args.targetMonsterKey, 0, 0, nightOpts)
    );
  }
  const tangled = timelineAuraActiveAt(args.timelineAuras, "tangled", args.tMs, "target");
  return resolveChaseRepositionMs(
    args.G,
    args.targetMonsterKey,
    args.wovenStacks,
    tangled ? 1 : 0,
    nightOpts,
  );
}
