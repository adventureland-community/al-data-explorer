import type { CustomGData } from "../../GDataContext";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import type { TimelineTickState } from "./combatTimelineTickState";
import { conditionDebuffLine } from "./gConditions";
import type { MonsterKey } from "./gIndexTypes";
import {
  playerAttackUsesProjectile,
  targetIsEscapist,
  type EscapistContext,
  type ProjectileGear,
} from "./projectileAttacks";
import { mergeMonsterAbilities } from "./serverCombatOverrides";

/** Estimated chase/re-engage time after warp_on_hit / escapist port (server has no fixed constant). */
export const WARP_ON_HIT_REPOSITION_MS = 2000;

export type MonsterChaseUptimeInput = {
  G: CustomGData;
  targetMonsterKey?: string;
  monsterAbilities?: Record<string, MonsterAbilityDef>;
  classKey?: string;
  gear?: ProjectileGear;
  konamiSkin?: boolean;
  assumeFieldgenDampening?: boolean;
  hitFrequency?: number;
};

export type MonsterChaseUptimeResult = {
  warpChance: number;
  escapistActive: boolean;
  chaseUptimeMult: number;
  abilityLines: { key: string; label: string; dps: number; detail?: string }[];
  debuffLines: { key: string; label: string; detail: string }[];
  unsimulatedEffects: { key: string; label: string; reason: string }[];
};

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
  return combinedCombatChaseUptimeMultiplier({
    warpChance,
    escapistActive: false,
    hitFrequency,
    repositionMs,
  });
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

function escapistContextFromInput(input: MonsterChaseUptimeInput): EscapistContext {
  return {
    targetMonsterKey: input.targetMonsterKey,
    classKey: input.classKey,
    gear: input.gear,
    konamiSkin: input.konamiSkin,
    assumeFieldgenDampening: input.assumeFieldgenDampening,
  };
}

/** G.monsters.*.escapist — server ports target on projectile commence unless dampened near fieldgen0. */
export function escapistApplies(G: CustomGData, ctx: EscapistContext): boolean {
  if (ctx.assumeFieldgenDampening) return false;
  return (
    targetIsEscapist(G, ctx.targetMonsterKey) &&
    playerAttackUsesProjectile(G, ctx)
  );
}

/**
 * G.monsters.*.escapist — unsimulated when escapist target but loadout cannot trigger ports.
 */
export function collectEscapistTargetEffects(
  G: CustomGData,
  ctx: EscapistContext,
): { key: string; label: string; reason: string }[] {
  if (!ctx.targetMonsterKey) return [];
  const def = G.monsters?.[ctx.targetMonsterKey as MonsterKey] as
    | { escapist?: boolean; name?: string }
    | undefined;
  if (!def?.escapist) return [];
  if (escapistApplies(G, ctx)) return [];
  return [
    {
      key: `monster:${ctx.targetMonsterKey}:escapist`,
      label: def.name ?? ctx.targetMonsterKey,
      reason:
        "Escapist — teleports on projectile commence unless dampened (fieldgen); not modeled for this loadout",
    },
  ];
}

/**
 * Sustained DPS multiplier from stacked chase downtime (warp_on_hit + escapist).
 * Warp rolls on surviving hits; escapist fires on every projectile commence.
 */
export function combinedCombatChaseUptimeMultiplier(args: {
  warpChance: number;
  escapistActive: boolean;
  hitFrequency: number;
  repositionMs?: number;
}): number {
  const repositionMs = args.repositionMs ?? WARP_ON_HIT_REPOSITION_MS;
  if (args.hitFrequency <= 0) return 1;
  const escapistChance = args.escapistActive ? 1 : 0;
  const downtimeFrac =
    (repositionMs / 1000) * args.hitFrequency * (args.warpChance + escapistChance);
  if (downtimeFrac <= 0) return 1;
  return 1 / (1 + downtimeFrac);
}

export function escapistAbilityLine(
  multiplier: number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
): { key: string; label: string; dps: number; detail: string } | null {
  if (multiplier >= 1) return null;
  return {
    key: "monster:escapist",
    label: "Escapist",
    dps: 0,
    detail: `100% on projectile commence · ~${(repositionMs / 1000).toFixed(
      1,
    )}s chase · ${multiplier.toFixed(3)}× sustained DPS`,
  };
}

/** Shared chase uptime for formulation, event sim, and unsimulated flags. */
export function resolveMonsterChaseUptime(input: MonsterChaseUptimeInput): MonsterChaseUptimeResult {
  const escapistCtx = escapistContextFromInput(input);
  const mergedMonsterAbilities = mergeMonsterAbilities(
    input.targetMonsterKey,
    input.monsterAbilities,
  );
  const warpChance = warpOnHitChance(mergedMonsterAbilities);
  const escapistActive = escapistApplies(input.G, escapistCtx);
  const unsimulatedEffects = collectEscapistTargetEffects(input.G, escapistCtx);
  if (escapistActive && input.targetMonsterKey) {
    const def = input.G.monsters?.[input.targetMonsterKey as MonsterKey] as
      | { name?: string }
      | undefined;
    unsimulatedEffects.push({
      key: `monster:${input.targetMonsterKey}:escapist_avoid`,
      label: def?.name ?? input.targetMonsterKey,
      reason:
        "Escapist magiport can avoid projectile hits (>72px from aim point); sim models chase downtime only",
    });
  }

  const debuffLines: MonsterChaseUptimeResult["debuffLines"] = [];
  if (input.assumeFieldgenDampening && targetIsEscapist(input.G, input.targetMonsterKey)) {
    debuffLines.push(
      conditionDebuffLine(input.G, "dampened", "fieldgen0 within 300 range — escapist port suppressed"),
    );
  }

  const abilityLines: MonsterChaseUptimeResult["abilityLines"] = [];
  let chaseUptimeMult = 1;
  const hitFrequency = input.hitFrequency ?? 0;
  if (hitFrequency > 0 && (warpChance > 0 || escapistActive)) {
    chaseUptimeMult = combinedCombatChaseUptimeMultiplier({
      warpChance,
      escapistActive,
      hitFrequency,
    });
    if (warpChance > 0 && chaseUptimeMult < 1) {
      const warpLine = warpOnHitAbilityLine(warpChance, chaseUptimeMult);
      if (warpLine) abilityLines.push(warpLine);
    }
    if (escapistActive && chaseUptimeMult < 1) {
      const escapistLine = escapistAbilityLine(chaseUptimeMult);
      if (escapistLine) abilityLines.push(escapistLine);
    }
  }

  return {
    warpChance,
    escapistActive,
    chaseUptimeMult,
    abilityLines,
    debuffLines,
    unsimulatedEffects,
  };
}

/** Event sim: escapist port at projectile commence (always, not kill-gated). */
export function applyEscapistAfterProjectileCommence(args: {
  escapistActive: boolean;
  tickState: Pick<TimelineTickState, "nextAttackAt" | "escapistDowntimeMs" | "escapistCount">;
  repositionMs?: number;
}): void {
  if (!args.escapistActive) return;
  const delay = args.repositionMs ?? WARP_ON_HIT_REPOSITION_MS;
  args.tickState.nextAttackAt += delay;
  args.tickState.escapistDowntimeMs += delay;
  args.tickState.escapistCount += 1;
}
