import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import type { TimelineTickState } from "./combatTimelineTickState";

/** Estimated chase/re-engage time after warp_on_hit (server has no fixed constant). */
export const WARP_ON_HIT_REPOSITION_MS = 2000;

/** Server: Math.random() < target.a.warp_on_hit.attr0 on surviving hits. */
export function warpOnHitChance(
  abilities: Record<string, MonsterAbilityDef> | undefined,
): number {
  const attr0 = abilities?.warp_on_hit?.attr0;
  if (attr0 == null || attr0 <= 0) return 0;
  return attr0;
}

/**
 * Sustained DPS multiplier from warp downtime.
 * Each surviving hit has `warpChance` to add `repositionMs` before the next swing.
 */
export function warpOnHitUptimeMultiplier(
  warpChance: number,
  hitFrequency: number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
): number {
  if (warpChance <= 0 || hitFrequency <= 0 || repositionMs <= 0) return 1;
  const downtimeFrac = warpChance * (repositionMs / 1000) * hitFrequency;
  return 1 / (1 + downtimeFrac);
}

export function warpOnHitAbilityLine(
  warpChance: number,
  multiplier: number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
): { key: string; label: string; dps: number; detail: string } | null {
  if (warpChance <= 0 || multiplier >= 1) return null;
  const pct = (warpChance * 100).toFixed(1);
  return {
    key: "mability:warp_on_hit",
    label: "Warp on hit",
    dps: 0,
    detail: `${pct}% on surviving hits · ~${(repositionMs / 1000).toFixed(
      1,
    )}s chase · ${multiplier.toFixed(3)}× sustained DPS`,
  };
}

/** Event sim: roll warp after a damaging hit that did not kill the target. */
export function rollWarpOnHitDowntime(
  warpChance: number,
  hitDamage: number,
  hpBefore: number,
  rng: () => number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
): number {
  if (warpChance <= 0 || hitDamage <= 0 || hpBefore <= hitDamage) return 0;
  return rng() < warpChance ? repositionMs : 0;
}

export function applyWarpOnHitAfterHit(args: {
  warpChance: number;
  hitDamage: number;
  hpBefore: number;
  tickState: Pick<TimelineTickState, "nextAttackAt" | "warpOnHitDowntimeMs" | "warpOnHitCount">;
  rng: () => number;
  repositionMs?: number;
}): void {
  const delay = rollWarpOnHitDowntime(
    args.warpChance,
    args.hitDamage,
    args.hpBefore,
    args.rng,
    args.repositionMs,
  );
  if (delay <= 0) return;
  args.tickState.nextAttackAt += delay;
  args.tickState.warpOnHitDowntimeMs += delay;
  args.tickState.warpOnHitCount += 1;
}
