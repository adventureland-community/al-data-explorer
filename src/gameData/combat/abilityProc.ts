import { damageMultiplier } from "./damageMultiplier";
import type { CustomGData } from "../../GDataContext";
import {
  applyBurnProc,
  burnTotalDamageFromProc,
  classifyAbilityProc,
  onHitConditionAppliesForKey,
  tickBurnDoTs,
  type ActiveBurn,
} from "./conditionModel";
import type { HitDamageTarget } from "./estimateHitDamage";
import type { CombatEntity } from "./types";
import type { GearAbility } from "./estimateAbilityDps";
import { abilityProcRateOnMap, type MapProcMultipliers } from "./mapProcMultipliers";
import type { ProccingHitTick } from "./rotationProccingHits";

const PROC_ABILITIES = new Set(["burn", "poison", "freeze", "bash", "sugarrush", "weave"]);

/** Base proc rate without map multipliers (attr0 / 100, capped). */
export function abilityProcRate(ability: GearAbility): number {
  return abilityProcRateOnMap(ability);
}

/** @deprecated Use burnTotalDamageFromProc from conditionModel. */
export function abilityBonusOnProc(
  ability: GearAbility,
  hitDamage: number,
  G?: import("../../GDataContext").CustomGData,
): number {
  if (ability.key === "burn") {
    return burnTotalDamageFromProc(hitDamage, { unlimited: ability.unlimited, G });
  }
  return 0;
}

export type ProcRollResult = {
  total: number;
  byKey: Record<string, number>;
  sugarrushProcs: number;
  debuffProcs: Record<string, number>;
};

/** Roll on-hit procs for one attack. */
export type ProcRollOptions = {
  /** Rogue pcoat — guaranteed poison on proccing hits while poisonous buff is active. */
  forcePoison?: boolean;
  G?: import("../../GDataContext").CustomGData;
  mapProc?: MapProcMultipliers;
  /** Target HP for lethal-hit condition guard (complete_attack). */
  target?: Pick<CombatEntity, "hp">;
};

export function rollAbilityProcsOnHit(
  hitDamage: number,
  abilities: Record<string, GearAbility>,
  rng: () => number = Math.random,
  procOptions?: ProcRollOptions,
): ProcRollResult {
  const byKey: Record<string, number> = {};
  const debuffProcs: Record<string, number> = {};
  let total = 0;
  let sugarrushProcs = 0;
  const mapProc = procOptions?.mapProc;
  const targetHp = procOptions?.target?.hp;

  for (const ability of Object.values(abilities)) {
    if (!PROC_ABILITIES.has(ability.key)) continue;
    if (ability.key !== "weave" && ability.attr0 <= 0) continue;
    if (ability.key !== "weave" && rng() >= abilityProcRateOnMap(ability, mapProc)) continue;

    const outcome = classifyAbilityProc(ability, hitDamage, procOptions?.G);
    if (!outcome) continue;

    switch (outcome.kind) {
      case "burn": {
        const bonus = burnTotalDamageFromProc(hitDamage, {
          unlimited: ability.unlimited,
          target: procOptions?.target,
          G: procOptions?.G,
        });
        byKey[ability.key] = (byKey[ability.key] ?? 0) + bonus;
        total += bonus;
        break;
      }
      case "sugarrush":
        sugarrushProcs += 1;
        break;
      case "debuff":
        if (onHitConditionAppliesForKey(outcome.key, hitDamage, targetHp)) {
          debuffProcs[outcome.key] = (debuffProcs[outcome.key] ?? 0) + 1;
        }
        break;
      default:
        break;
    }
  }

  if (procOptions?.forcePoison && onHitConditionAppliesForKey("poisoned", hitDamage, targetHp)) {
    debuffProcs.poisoned = (debuffProcs.poisoned ?? 0) + 1;
  }

  return { total, byKey, sugarrushProcs, debuffProcs };
}

/**
 * Server commence_attack: attacker.s.poisonous guarantees poisoned on info.procs hits;
 * gear poison still rolls when the buff is down.
 */
export function blendedPoisonProcRate(
  gearPoisonProcRate: number,
  poisonousBuffUptime: number,
): number {
  const gear = Math.min(1, Math.max(0, gearPoisonProcRate));
  const uptime = Math.min(1, Math.max(0, poisonousBuffUptime));
  return uptime + (1 - uptime) * gear;
}

/**
 * Roll gear burn on a landed hit (autos always; skills when G.skills[atype].procs).
 * Server commence_attack pushes burned via complete_attack when info.procs.
 */
export function tryRollBurnProcOnHit(
  burns: ActiveBurn[],
  hitDamage: number,
  burnAbility: GearAbility | undefined,
  target: HitDamageTarget,
  G: CustomGData,
  rng: () => number,
  mapProc?: MapProcMultipliers,
): ActiveBurn[] {
  if (!burnAbility || burnAbility.attr0 <= 0 || hitDamage <= 0) return burns;
  if (rng() >= abilityProcRateOnMap(burnAbility, mapProc)) return burns;
  return applyBurnProc(burns, hitDamage, burnAbility.unlimited, target, G, rng);
}

/** Server commence_attack: attacker.stun on proccing physical hits. */
export function tryRollStunStatProc(
  hitDamage: number,
  source: Pick<CombatEntity, "stun" | "damage_type">,
  procTarget: HitDamageTarget,
  debuffProcCounts: Record<string, number>,
  rng: () => number,
): void {
  if (!source.stun || source.stun <= 0 || source.damage_type !== "physical" || hitDamage <= 0) {
    return;
  }
  if (rng() >= source.stun / 100) return;
  if (!onHitConditionAppliesForKey("stunned", hitDamage, procTarget.hp)) return;
  debuffProcCounts.stunned = (debuffProcCounts.stunned ?? 0) + 1;
}

export type SplashHitStats = {
  key: string;
  label: string;
  intensity: number;
  /** Server complete_attack: radius = intensity / 3.6 */
  radius: number;
  damagePerTarget: number;
};

/** Server splash AoE radius from blast/explosion intensity. */
export function splashRadiusFromIntensity(intensity: number): number {
  return intensity / 3.6;
}

/** Splash per nearby target — server: ceil(primaryHit × damage_multiplier(defense) × intensity / 100).
 *  Splash secondaries reuse o_attack with first=false — no extra dreturn/reflection risk. */
export function collectSplashHitStats(
  source: Pick<CombatEntity, "damage_type">,
  target: Pick<CombatEntity, "armor" | "resistance">,
  intensities: { key: string; label: string; intensity: number }[],
  primaryHitDamage: number,
): SplashHitStats[] {
  const defense = source.damage_type === "physical" ? target.armor ?? 0 : target.resistance ?? 0;
  const defenseMult = damageMultiplier(defense);

  return intensities.map(({ key, label, intensity }) => ({
    key,
    label,
    intensity,
    radius: splashRadiusFromIntensity(intensity),
    damagePerTarget: (primaryHitDamage * defenseMult * intensity) / 100,
  }));
}

export function totalSplashPerHit(stats: SplashHitStats[]): number {
  return stats.reduce((sum, row) => sum + row.damagePerTarget, 0);
}

const DEFAULT_BURN_SIM_SEED = 0xb0a7daed;

function defaultBurnSimRng(): () => number {
  let state = DEFAULT_BURN_SIM_SEED >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function simulateStackedBurnFromHits(
  hits: ProccingHitTick[],
  burnAbility: GearAbility,
  simDurationMs: number,
  options: {
    target?: HitDamageTarget;
    G: CustomGData;
    rng?: () => number;
    mapProc?: MapProcMultipliers;
  },
): number {
  if (burnAbility.attr0 <= 0 || simDurationMs <= 0 || hits.length === 0) {
    return 0;
  }

  const rng = options.rng ?? defaultBurnSimRng();
  const target = options.target ?? {};
  const G = options.G;
  let burns: ActiveBurn[] = [];
  let totalDamage = 0;
  let lastMs = 0;
  let hitIdx = 0;

  while (lastMs < simDurationMs) {
    const nextHitAt = hitIdx < hits.length ? hits[hitIdx].atMs : Infinity;
    const stepEnd = Math.min(simDurationMs, nextHitAt);
    if (stepEnd > lastMs) {
      const tick = tickBurnDoTs(burns, stepEnd - lastMs);
      burns = tick.burns;
      totalDamage += tick.damage;
      lastMs = stepEnd;
    }
    while (hitIdx < hits.length && hits[hitIdx].atMs <= lastMs) {
      const { hitDamage } = hits[hitIdx];
      if (hitDamage > 0) {
        burns = tryRollBurnProcOnHit(
          burns,
          hitDamage,
          burnAbility,
          target,
          G,
          rng,
          options.mapProc,
        );
      }
      hitIdx += 1;
    }
  }

  return totalDamage / (simDurationMs / 1000);
}

/**
 * Formulation burn DPS via stacked DoT micro-sim (applyBurnProc + tickBurnDoTs, same as event sim).
 * Proccing hits are evenly spaced at procHitFrequency.
 */
export function simulateStackedBurnDps(
  hitDamage: number,
  procHitFrequency: number,
  burnAbility: GearAbility,
  simDurationMs: number,
  options: {
    target?: HitDamageTarget;
    G: CustomGData;
    rng?: () => number;
    mapProc?: MapProcMultipliers;
  },
): number {
  if (hitDamage <= 0 || procHitFrequency <= 0 || burnAbility.attr0 <= 0 || simDurationMs <= 0) {
    return 0;
  }

  const hitIntervalMs = 1000 / procHitFrequency;
  const hits: ProccingHitTick[] = [];
  for (let at = 0; at < simDurationMs; at += hitIntervalMs) {
    hits.push({ atMs: at, hitDamage });
  }
  return simulateStackedBurnFromHits(hits, burnAbility, simDurationMs, options);
}

/** Stacked burn DPS from an explicit proccing hit schedule (per-skill damage + cooldown). */
export function simulateStackedBurnDpsFromSchedule(
  hits: ProccingHitTick[],
  burnAbility: GearAbility,
  simDurationMs: number,
  options: {
    target?: HitDamageTarget;
    G: CustomGData;
    rng?: () => number;
    mapProc?: MapProcMultipliers;
  },
): number {
  return simulateStackedBurnFromHits(hits, burnAbility, simDurationMs, options);
}

/** Deterministic expected burn DPS — averages stacked micro-sims over fixed seeds. */
export function expectedStackedBurnDps(
  hitDamage: number,
  procHitFrequency: number,
  burnAbility: GearAbility,
  simDurationMs: number,
  options: {
    target?: HitDamageTarget;
    G: CustomGData;
    samples?: number;
    mapProc?: MapProcMultipliers;
  },
): number {
  const samples = options.samples ?? 16;
  let total = 0;
  for (let i = 0; i < samples; i++) {
    let state = (0xb0000000 + i * 0x9e3779b9) >>> 0;
    const rng = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    total += simulateStackedBurnDps(hitDamage, procHitFrequency, burnAbility, simDurationMs, {
      target: options.target,
      G: options.G,
      rng,
      mapProc: options.mapProc,
    });
  }
  return total / samples;
}

export function expectedStackedBurnDpsFromSchedule(
  hits: ProccingHitTick[],
  burnAbility: GearAbility,
  simDurationMs: number,
  options: {
    target?: HitDamageTarget;
    G: CustomGData;
    samples?: number;
    mapProc?: MapProcMultipliers;
  },
): number {
  const samples = options.samples ?? 16;
  let total = 0;
  for (let i = 0; i < samples; i++) {
    let state = (0xb0000000 + i * 0x9e3779b9) >>> 0;
    const rng = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    total += simulateStackedBurnDpsFromSchedule(hits, burnAbility, simDurationMs, {
      target: options.target,
      G: options.G,
      rng,
      mapProc: options.mapProc,
    });
  }
  return total / samples;
}

export { applyBurnProc, tickBurnDoTs, type ActiveBurn };
