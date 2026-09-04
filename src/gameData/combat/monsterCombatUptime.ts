import type { CustomGData } from "../../GDataContext";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import type { TimelineTickState } from "./combatTimelineTickState";
import {
  conditionDebuffLine,
  applyExpectedCursedSpeed,
  applyExpectedFrozenSpeed,
  applyExpectedTangledSpeed,
  effectiveMonsterSpeedAfterWoven,
  wovenStacksFromAbilities,
} from "./gConditions";
import type { GearAbility } from "./gearAbilityTypes";
import { gMonster, type MonsterKey } from "./gIndexTypes";
import {
  targetIsEscapist,
  attackUsesEscapistPort,
  type EscapistContext,
  type ProjectileGear,
} from "./projectileAttacks";
import {
  mergeMonsterAbilities,
  SERVER_FIELDGEN_DAMPENED_MS,
  applyServerNightMonsterSpeed,
  scaleMonsterSpeedByLevel,
  serverMonsterChargeSpeed,
} from "./serverCombatOverrides";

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
  /** Formulation: server is_disabled uptime on target suppresses warp_on_hit. */
  disabledUptime?: number;
  /** Average woven stacks (100% weave proc). Slows monster charge-back after warp/escapist. */
  wovenStacks?: number;
  /**
   * Expected tangled uptime (0–1) from entangle/tangle rotation.
   * Server calculate_common_stats: speed = min(speed, G.conditions.tangled.set_speed || 24).
   */
  tangledUptime?: number;
  /**
   * Expected frozen uptime (0–1) from freeze gear + snowball/rotation.
   * Server calculate_monster_stats apply_stats: G.conditions.frozen.speed (−40).
   */
  frozenUptime?: number;
  /**
   * Expected cursed uptime (0–1) from priest Curse rotation.
   * Server calculate_monster_stats apply_stats: G.conditions.cursed.speed (−20).
   */
  cursedUptime?: number;
  /** Hit rate for weave stacking; defaults to hitFrequency (proccing hits when known). */
  weaveHitFrequency?: number;
  playerAbilities?: Record<string, GearAbility>;
  targetImmune?: boolean;
  /**
   * Server E.schedule.night: monster.speed = ceil(speed * 0.7) after charge/level.
   * Lengthens warp/escapist chase (day charge remains the reposition baseline).
   */
  assumeNightSchedule?: boolean;
  /** Monster instance level for calculate_monster_stats speed += mlevel * speed_mult. */
  monsterLevel?: number;
  /** Soft grow-pack speed_mult (server map_def.grow). */
  monsterGrow?: boolean;
};

export type MonsterChaseUptimeResult = {
  warpChance: number;
  escapistActive: boolean;
  chaseUptimeMult: number;
  /** Warp/escapist re-engage ms after woven charge-speed scaling. */
  repositionMs: number;
  abilityLines: { key: string; label: string; dps: number; detail?: string }[];
  debuffLines: { key: string; label: string; detail: string }[];
  unsimulatedEffects: { key: string; label: string; reason: string }[];
};

/** Server calculate_monster_stats: when targeting, monster.speed = G.monsters.*.charge. */
export function monsterCombatChargeSpeed(G: CustomGData, monsterKey?: string): number {
  if (!monsterKey) return 0;
  const def = gMonster(G, monsterKey) as { speed?: number; charge?: number } | undefined;
  return serverMonsterChargeSpeed(def);
}

/**
 * Re-engage time scales with charge speed: slower monster takes longer to close after warp/port.
 * Distance is the existing 2s estimate at base charge; woven apply_stats reduces speed.
 */
export function scaleChaseRepositionMs(args: {
  baseRepositionMs: number;
  baseSpeed: number;
  effectiveSpeed: number;
}): number {
  if (args.baseSpeed <= 0 || args.effectiveSpeed <= 0) return args.baseRepositionMs;
  return args.baseRepositionMs * (args.baseSpeed / args.effectiveSpeed);
}

export function resolveChaseRepositionMs(
  G: CustomGData,
  monsterKey: string | undefined,
  wovenStacks: number,
  tangledUptime = 0,
  options?: {
    assumeNightSchedule?: boolean;
    monsterLevel?: number;
    monsterGrow?: boolean;
    /** Expected frozen uptime (0–1); apply_stats before night. */
    frozenUptime?: number;
    /** Expected cursed uptime (0–1); apply_stats before night. */
    cursedUptime?: number;
  },
): number {
  // Day L1 charge: WARP_ON_HIT_REPOSITION_MS calibration baseline.
  const baseSpeed = monsterCombatChargeSpeed(G, monsterKey);
  if (baseSpeed <= 0) return WARP_ON_HIT_REPOSITION_MS;
  const level = options?.monsterLevel ?? 1;
  const frozenUptime = Math.min(1, Math.max(0, options?.frozenUptime ?? 0));
  const cursedUptime = Math.min(1, Math.max(0, options?.cursedUptime ?? 0));
  // Server calculate_monster_stats: charge → conditions(woven, frozen, cursed) → level → night → common(tangled).
  // Condition deltas and level add commute; tangled must run after night (min cap).
  let effectiveSpeed = scaleMonsterSpeedByLevel(baseSpeed, level, { grow: options?.monsterGrow });
  effectiveSpeed = effectiveMonsterSpeedAfterWoven(effectiveSpeed, wovenStacks, G);
  effectiveSpeed = applyExpectedFrozenSpeed(effectiveSpeed, frozenUptime, G);
  effectiveSpeed = applyExpectedCursedSpeed(effectiveSpeed, cursedUptime, G);
  if (options?.assumeNightSchedule) {
    effectiveSpeed = applyServerNightMonsterSpeed(effectiveSpeed);
  }
  effectiveSpeed = applyExpectedTangledSpeed(effectiveSpeed, tangledUptime, G);
  if (
    wovenStacks <= 0 &&
    tangledUptime <= 0 &&
    frozenUptime <= 0 &&
    cursedUptime <= 0 &&
    !options?.assumeNightSchedule &&
    !(level > 1)
  ) {
    return WARP_ON_HIT_REPOSITION_MS;
  }
  if (!(effectiveSpeed > 0) || effectiveSpeed === baseSpeed) {
    return WARP_ON_HIT_REPOSITION_MS;
  }
  return scaleChaseRepositionMs({
    baseRepositionMs: WARP_ON_HIT_REPOSITION_MS,
    baseSpeed,
    effectiveSpeed,
  });
}

/** Server: Math.random() < target.a.warp_on_hit.attr0 on surviving hits. */
export function warpOnHitChance(abilities: Record<string, MonsterAbilityDef> | undefined): number {
  const attr0 = abilities?.warp_on_hit?.attr0;
  if (attr0 == null || attr0 <= 0) return 0;
  return attr0;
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

/** Formulation overlay only — needs sustained-DPS multiplier < 1. Event sim builds measured lines in buildCombatTimelineBreakdown. */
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

/** Event sim: roll warp after a surviving hit that did not kill the target. */
export function rollWarpOnHitDowntime(
  warpChance: number,
  hitDamage: number,
  hpBefore: number,
  rng: () => number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
  disabled = false,
): number {
  if (disabled || warpChance <= 0 || hitDamage <= 0 || hpBefore <= hitDamage) return 0;
  return rng() < warpChance ? repositionMs : 0;
}

export function applyWarpOnHitAfterHit(args: {
  warpChance: number;
  hitDamage: number;
  hpBefore: number;
  tickState: Pick<TimelineTickState, "nextAttackAt" | "warpOnHitDowntimeMs" | "warpOnHitCount">;
  rng: () => number;
  repositionMs?: number;
  disabled?: boolean;
}): void {
  const delay = rollWarpOnHitDowntime(
    args.warpChance,
    args.hitDamage,
    args.hpBefore,
    args.rng,
    args.repositionMs,
    args.disabled,
  );
  if (delay <= 0) return;
  args.tickState.nextAttackAt += delay;
  args.tickState.warpOnHitDowntimeMs += delay;
  args.tickState.warpOnHitCount += 1;
}

/** Shared escapist / projectile context for formulation and event sim. */
export function buildEscapistContext(
  options: Pick<
    MonsterChaseUptimeInput,
    "targetMonsterKey" | "classKey" | "gear" | "konamiSkin" | "assumeFieldgenDampening"
  >,
): EscapistContext {
  return {
    targetMonsterKey: options.targetMonsterKey,
    classKey: options.classKey,
    gear: options.gear,
    konamiSkin: options.konamiSkin,
    assumeFieldgenDampening: options.assumeFieldgenDampening,
  };
}

function escapistContextFromInput(input: MonsterChaseUptimeInput): EscapistContext {
  return buildEscapistContext(input);
}

/** Build chase uptime input from combat sim options (formulation + event sim). */
export function buildMonsterChaseUptimeInput(
  G: CustomGData,
  options: Pick<
    MonsterChaseUptimeInput,
    | "targetMonsterKey"
    | "monsterAbilities"
    | "classKey"
    | "gear"
    | "konamiSkin"
    | "assumeFieldgenDampening"
    | "hitFrequency"
    | "disabledUptime"
    | "wovenStacks"
    | "tangledUptime"
    | "frozenUptime"
    | "cursedUptime"
    | "weaveHitFrequency"
    | "playerAbilities"
    | "targetImmune"
    | "assumeNightSchedule"
    | "monsterLevel"
    | "monsterGrow"
  >,
): MonsterChaseUptimeInput {
  return {
    G,
    targetMonsterKey: options.targetMonsterKey,
    monsterAbilities: options.monsterAbilities,
    classKey: options.classKey,
    gear: options.gear,
    konamiSkin: options.konamiSkin,
    assumeFieldgenDampening: options.assumeFieldgenDampening,
    hitFrequency: options.hitFrequency,
    disabledUptime: options.disabledUptime,
    wovenStacks: options.wovenStacks,
    tangledUptime: options.tangledUptime,
    frozenUptime: options.frozenUptime,
    cursedUptime: options.cursedUptime,
    weaveHitFrequency: options.weaveHitFrequency,
    playerAbilities: options.playerAbilities,
    targetImmune: options.targetImmune,
    assumeNightSchedule: options.assumeNightSchedule,
    monsterLevel: options.monsterLevel,
    monsterGrow: options.monsterGrow,
  };
}

/** G.monsters.*.escapist — server ports target on projectile commence unless dampened near fieldgen0. */
export function escapistApplies(G: CustomGData, ctx: EscapistContext): boolean {
  return attackUsesEscapistPort(G, ctx, "attack");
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

/** Formulation overlay only — needs sustained-DPS multiplier < 1. Event sim builds measured lines in buildCombatTimelineBreakdown. */
export function escapistAbilityLine(
  multiplier: number,
  repositionMs = WARP_ON_HIT_REPOSITION_MS,
): { key: string; label: string; dps: number; detail: string } | null {
  if (multiplier >= 1) return null;
  return {
    key: "monster:escapist",
    label: "Escapist",
    dps: 0,
    detail: `100% on projectile commence · triggering hit avoided (m++) · ~${(
      repositionMs / 1000
    ).toFixed(1)}s chase · ${multiplier.toFixed(3)}× sustained DPS`,
  };
}

/** Shared chase uptime for formulation, event sim, and unsimulated flags. */
export function resolveMonsterChaseUptime(
  input: MonsterChaseUptimeInput,
): MonsterChaseUptimeResult {
  const escapistCtx = escapistContextFromInput(input);
  const mergedMonsterAbilities = mergeMonsterAbilities(
    input.targetMonsterKey,
    input.monsterAbilities,
  );
  const warpChance = warpOnHitChance(mergedMonsterAbilities);
  const disabledUptime = Math.min(1, Math.max(0, input.disabledUptime ?? 0));
  const effectiveWarpChance = warpChance * (1 - disabledUptime);
  const escapistActive = escapistApplies(input.G, escapistCtx);
  const unsimulatedEffects = collectEscapistTargetEffects(input.G, escapistCtx);

  const debuffLines: MonsterChaseUptimeResult["debuffLines"] = [];
  if (input.assumeFieldgenDampening) {
    const pulseDetail = `${(SERVER_FIELDGEN_DAMPENED_MS / 1000).toFixed(
      1,
    )}s pulse (server; G.dampened is ${(
      (input.G.conditions?.dampened?.duration ?? 300) / 1000
    ).toFixed(1)}s)`;
    if (targetIsEscapist(input.G, input.targetMonsterKey)) {
      debuffLines.push(
        conditionDebuffLine(
          input.G,
          "dampened",
          `fieldgen0 within 300 range — escapist port suppressed · ${pulseDetail}`,
        ),
      );
    } else if (mergedMonsterAbilities?.warpstomp) {
      debuffLines.push(
        conditionDebuffLine(
          input.G,
          "dampened",
          `fieldgen0 within 300 range — warpstomp suppressed · ${pulseDetail}`,
        ),
      );
    }
  }

  const abilityLines: MonsterChaseUptimeResult["abilityLines"] = [];
  let chaseUptimeMult = 1;
  const hitFrequency = input.hitFrequency ?? 0;
  const wovenStacks =
    input.wovenStacks ??
    wovenStacksFromAbilities(
      input.G,
      input.playerAbilities,
      input.weaveHitFrequency ?? hitFrequency,
      input.targetImmune,
      true,
    );
  const tangledUptime = Math.min(1, Math.max(0, input.tangledUptime ?? 0));
  const frozenUptime = Math.min(1, Math.max(0, input.frozenUptime ?? 0));
  const cursedUptime = Math.min(1, Math.max(0, input.cursedUptime ?? 0));
  const repositionMs = resolveChaseRepositionMs(
    input.G,
    input.targetMonsterKey,
    wovenStacks,
    tangledUptime,
    {
      assumeNightSchedule: input.assumeNightSchedule,
      monsterLevel: input.monsterLevel,
      monsterGrow: input.monsterGrow,
      frozenUptime,
      cursedUptime,
    },
  );
  if (hitFrequency > 0 && (effectiveWarpChance > 0 || escapistActive)) {
    chaseUptimeMult = combinedCombatChaseUptimeMultiplier({
      warpChance: effectiveWarpChance,
      escapistActive,
      hitFrequency,
      repositionMs,
    });
    if (effectiveWarpChance > 0 && chaseUptimeMult < 1) {
      const warpLine = warpOnHitAbilityLine(effectiveWarpChance, chaseUptimeMult, repositionMs);
      if (warpLine) {
        const detail =
          disabledUptime > 0
            ? `${warpLine.detail} · ${(disabledUptime * 100).toFixed(0)}% disabled uptime on target`
            : warpLine.detail;
        abilityLines.push({ ...warpLine, detail });
      }
    }
    if (escapistActive && chaseUptimeMult < 1) {
      const escapistLine = escapistAbilityLine(chaseUptimeMult, repositionMs);
      if (escapistLine) abilityLines.push(escapistLine);
    }
  }

  return {
    warpChance,
    escapistActive,
    chaseUptimeMult,
    repositionMs,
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
