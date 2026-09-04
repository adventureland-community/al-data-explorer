import type { CustomGData } from "../../GDataContext";
import { applyPlayerHpDelta } from "./combatTimelineHp";
import { applyTimelineAura } from "./combatTimelineEvents";
import type { TimelineTickState } from "./combatTimelineTickState";
import { mshieldAbsorbHit, paladinMshieldEligible } from "./mshieldModel";
import type { TotalDpsOptions } from "./totalDpsTypes";

/** Resolve whether Timeline should run mana shield absorbs. */
export function resolveTimelineMshieldActive(G: CustomGData, options?: TotalDpsOptions): boolean {
  if (options?.assumeMshield != null) return options.assumeMshield;
  return Boolean(options?.useSkillRotation && paladinMshieldEligible(G, options?.classKey));
}

/**
 * Apply incoming hit damage to player HP, optionally through mana shield (MP drain).
 * Returns HP damage actually applied (after absorb).
 */
export function applyTimelineIncomingPlayerHit(
  tickState: TimelineTickState,
  rawDamage: number,
  tMs: number,
  opts?: {
    mshieldActive?: boolean;
    playerLevel?: number;
    G?: CustomGData;
    mpState?: { current: number; max: number };
  },
): number {
  if (!(rawDamage > 0)) return 0;
  let hpDamage = rawDamage;
  if (opts?.mshieldActive && opts.mpState && opts.G) {
    const absorbed = mshieldAbsorbHit(rawDamage, opts.mpState.current, opts.playerLevel ?? 80);
    opts.mpState.current = absorbed.mpAfter;
    hpDamage = absorbed.hpDamage;
    if (absorbed.hpAbsorbed > 0) {
      const label = opts.G.conditions?.mshield?.name ?? "Mana Shield";
      applyTimelineAura(tickState.timelineAuras, "mshield", label, "player", tMs, tMs + 400);
    }
  }
  if (hpDamage > 0) {
    applyPlayerHpDelta(tickState, -hpDamage);
  }
  return hpDamage;
}
