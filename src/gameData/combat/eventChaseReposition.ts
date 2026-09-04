import type { CustomGData } from "../../GDataContext";
import { timelineAuraActiveAt, type TimelineAuraBook } from "./combatTimelineEvents";
import { resolveChaseRepositionMs } from "./monsterCombatUptime";

/**
 * Event-sim warp/escapist delay: live tangled / frozen / cursed auras adjust charge speed
 * (server calculate_monster_stats conditions + calculate_common_stats tangled).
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
  monsterLevel?: number;
  monsterGrow?: boolean;
}): number {
  const chaseOpts = {
    assumeNightSchedule: args.assumeNightSchedule,
    monsterLevel: args.monsterLevel,
    monsterGrow: args.monsterGrow,
  };
  if (args.wovenStacks == null) {
    return (
      args.fallbackMs ?? resolveChaseRepositionMs(args.G, args.targetMonsterKey, 0, 0, chaseOpts)
    );
  }
  const tangled = timelineAuraActiveAt(args.timelineAuras, "tangled", args.tMs, "target");
  const frozen = timelineAuraActiveAt(args.timelineAuras, "frozen", args.tMs, "target");
  const cursed = timelineAuraActiveAt(args.timelineAuras, "cursed", args.tMs, "target");
  return resolveChaseRepositionMs(
    args.G,
    args.targetMonsterKey,
    args.wovenStacks,
    tangled ? 1 : 0,
    {
      ...chaseOpts,
      frozenUptime: frozen ? 1 : 0,
      cursedUptime: cursed ? 1 : 0,
    },
  );
}
