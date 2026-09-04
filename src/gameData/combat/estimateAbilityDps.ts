import { GItem, ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { getItemClassList } from "../itemMeta";
import { resolveItemInstanceStats } from "../itemProperties";
import { skillSlotRequirementsMet } from "./skillRequirements";
import {
  burnTotalDamageFromProc,
  classifyAbilityProc,
  effectiveFrequencyWithSugarrush,
  onHitConditionAppliesForKey,
  SUGARRUSH_DURATION_MS,
  SUGARRUSH_FREQUENCY_BONUS,
} from "./conditionModel";
import {
  sugarrushAttackMpCostDelta,
  sugarrushDurationMs,
  sugarrushFrequencyGUnits,
} from "./gConditions";
import {
  abilityProcRateOnMap,
  mapProcMultipliers,
  type MapProcMultipliers,
} from "./mapProcMultipliers";
import {
  blendedPoisonProcRate,
  expectedStackedBurnDps,
  expectedStackedBurnDpsFromSchedule,
} from "./abilityProc";
import type { ProccingHitTick } from "./rotationProccingHits";
import { gearConditionProcsBlocked } from "./targetImmunity";
import type { CombatEntity } from "./types";
import type { HitDamageTarget } from "./estimateHitDamage";
import { gSkill, type ConditionKey } from "./gIndexTypes";
import { GEAR_PROC_ABILITIES, type GearAbility } from "./gearAbilityTypes";

export type { GearAbility } from "./gearAbilityTypes";

/** Gather stacked ability attrs from equipped gear (mirrors server player.a merge). */
export function collectGearAbilities(
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  classKey?: string,
): Record<string, GearAbility> {
  const abilities: Record<string, GearAbility> = {};

  for (const itemInfo of Object.values(gear)) {
    if (!itemInfo) continue;
    const gItem = G.items[itemInfo.name] as GItem | undefined;
    if (!gItem?.ability) continue;

    const prop = resolveItemInstanceStats({
      def: gItem,
      itemInfo,
      G,
      classKey,
    });

    const key = gItem.ability;
    const prev = abilities[key];
    abilities[key] = {
      key,
      attr0: (prev?.attr0 ?? 0) + ((prop as { attr0?: number }).attr0 ?? 0),
      attr1: (prev?.attr1 ?? 0) + ((prop as { attr1?: number }).attr1 ?? 0),
      unlimited: prev?.unlimited || Boolean((gItem as { unlimited?: boolean }).unlimited),
    };
  }

  return abilities;
}

/**
 * Ability DPS uplift from on-hit procs (burn DoT, sugarrush attack-speed buff).
 * Poison/freeze are debuffs on the target — listed separately, not counted in DPS.
 */
export function estimateAbilityDps(
  source: CombatEntity,
  target: HitDamageTarget,
  abilities: Record<string, GearAbility>,
  options?: {
    simDurationMs?: number;
    G?: CustomGData;
    mapProc?: MapProcMultipliers;
    /**
     * Mitigated expected hit (server complete_attack → burned intensity).
     * Defaults to raw `source.attack` when omitted.
     */
    hitDamage?: number;
    /** Rogue pcoat poisonous buff uptime — guarantees poison on proccing hits while active. */
    poisonousBuffUptime?: number;
    /**
     * Proccing hits per second (autos + G.skills[key].procs).
     * Defaults to auto frequency when omitted.
     */
    procHitFrequency?: number;
    /** Per-hit schedule for stacked gear proc sims (autos + rotation skills). */
    proccingHitSchedule?: ProccingHitTick[];
  },
): {
  abilityDps: number;
  lines: { key: string; label: string; dps: number; detail?: string }[];
  debuffLines: { key: string; label: string; detail: string }[];
} {
  const autoFreq = source.frequency ?? 0;
  const procFreq = options?.procHitFrequency ?? autoFreq;
  const simDurationMs = options?.simDurationMs ?? 30_000;
  const hitDamage = options?.hitDamage ?? source.attack;
  if (procFreq <= 0 || hitDamage <= 0) {
    return { abilityDps: 0, lines: [], debuffLines: [] };
  }

  const lines: { key: string; label: string; detail?: string; dps: number }[] = [];
  const debuffLines: { key: string; label: string; detail: string }[] = [];
  let abilityDps = 0;
  const procsBlocked = gearConditionProcsBlocked(target);
  const mapProc = options?.mapProc;

  for (const ability of Object.values(abilities)) {
    if (ability.attr0 <= 0 && ability.key !== "weave") continue;
    if (!GEAR_PROC_ABILITIES.has(ability.key)) continue;

    const procRate =
      ability.key === "weave" ? 1 : abilityProcRateOnMap(ability, mapProc ?? undefined);
    const outcome = classifyAbilityProc(ability, hitDamage, options?.G);
    if (!outcome) continue;

    switch (outcome.kind) {
      case "burn": {
        if (procsBlocked) break;
        const perProc = burnTotalDamageFromProc(hitDamage, {
          unlimited: ability.unlimited,
          target,
          G: options?.G,
        });
        const independent = procFreq * procRate * perProc;
        const schedule = options?.proccingHitSchedule;
        const hasSchedule = (schedule?.length ?? 0) > 0;
        const stacked =
          options?.G != null
            ? hasSchedule
              ? expectedStackedBurnDpsFromSchedule(schedule!, ability, simDurationMs, {
                  target,
                  G: options.G,
                  mapProc: mapProc ?? undefined,
                })
              : expectedStackedBurnDps(hitDamage, procFreq, ability, simDurationMs, {
                  target,
                  G: options.G,
                  mapProc: mapProc ?? undefined,
                })
            : independent;
        const dps = hasSchedule ? stacked : Math.max(independent, stacked);
        if (dps > 0) {
          lines.push({
            key: ability.key,
            label: ability.key,
            dps,
            detail: `${ability.attr0}% proc · ~${perProc.toFixed(0)} dmg/proc (stacked DoT)`,
          });
          abilityDps += dps;
        }
        break;
      }
      case "sugarrush": {
        const boostedFreq = effectiveFrequencyWithSugarrush(
          procFreq,
          ability.attr0,
          simDurationMs,
          options?.G,
        );
        const extraAutoDps = hitDamage * (boostedFreq - procFreq);
        const sugarrushDuration = options?.G
          ? sugarrushDurationMs(options.G)
          : SUGARRUSH_DURATION_MS;
        const sugarrushFreqG = options?.G
          ? sugarrushFrequencyGUnits(options.G)
          : SUGARRUSH_FREQUENCY_BONUS * 100;
        const mpDelta = options?.G ? sugarrushAttackMpCostDelta(options.G) : 0;
        const mpDetail =
          mpDelta !== 0 ? ` · ${mpDelta > 0 ? "+" : ""}${mpDelta} attack mp_cost while up` : "";
        if (extraAutoDps > 0) {
          lines.push({
            key: ability.key,
            label: "sugarrush",
            dps: extraAutoDps,
            detail: `${ability.attr0}% proc · +${
              sugarrushDuration / 1000
            }s @ +${sugarrushFreqG} frequency${mpDetail}`,
          });
          abilityDps += extraAutoDps;
        }
        break;
      }
      case "debuff":
        if (procsBlocked || !onHitConditionAppliesForKey(outcome.key, hitDamage, target.hp)) break;
        if (outcome.key === "poisoned" && ability.key === "poison") {
          const blended = blendedPoisonProcRate(procRate, options?.poisonousBuffUptime ?? 0);
          if (blended <= 0) break;
          debuffLines.push({
            key: outcome.key,
            label: outcome.label,
            detail: `${(blended * 100).toFixed(0)}% proc · ${outcome.detail}`,
          });
          break;
        }
        debuffLines.push({
          key: outcome.key,
          label: outcome.label,
          detail:
            ability.key === "weave" ? outcome.detail : `${ability.attr0}% proc · ${outcome.detail}`,
        });
        break;
      default:
        break;
    }
  }

  const poisonousBuffUptime = options?.poisonousBuffUptime ?? 0;
  if (
    poisonousBuffUptime > 0 &&
    !procsBlocked &&
    !abilities.poison &&
    onHitConditionAppliesForKey("poisoned", hitDamage, target.hp) &&
    !debuffLines.some((line) => line.key === "poisoned")
  ) {
    const cond = options?.G?.conditions?.poisoned;
    debuffLines.push({
      key: "poisoned",
      label: cond?.name ?? "Poisoned",
      detail: `${(poisonousBuffUptime * 100).toFixed(0)}% proc · pcoat poisonous buff`,
    });
  }

  return { abilityDps, lines, debuffLines };
}

export type GearProcDebuffEstimateOptions = {
  simDurationMs: number;
  G: CustomGData;
  mapKey?: string;
  hitDamage: number;
  poisonousBuffUptime?: number;
  procHitFrequency?: number;
};

/** Gear on-hit proc debuff lines — shared by formulation and event sim breakdown. */
export function gearProcDebuffLines(
  source: CombatEntity,
  target: HitDamageTarget,
  abilities: Record<string, GearAbility>,
  params: GearProcDebuffEstimateOptions,
): { key: string; label: string; detail: string }[] {
  const { debuffLines } = estimateAbilityDps(source, target, abilities, {
    simDurationMs: params.simDurationMs,
    G: params.G,
    mapProc: mapProcMultipliers(params.G, params.mapKey),
    hitDamage: params.hitDamage,
    poisonousBuffUptime: params.poisonousBuffUptime,
    procHitFrequency: params.procHitFrequency,
  });
  return debuffLines;
}

/** Splash stats on gear — intensities for multi-target sim. */
export function collectSplashIntensities(
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  classKey?: string,
  damageType?: string,
): { key: string; label: string; intensity: number }[] {
  const rows: { key: string; label: string; intensity: number }[] = [];

  for (const itemInfo of Object.values(gear)) {
    if (!itemInfo) continue;
    const gItem = G.items[itemInfo.name] as GItem | undefined;
    if (!gItem) continue;

    const prop = resolveItemInstanceStats({
      def: gItem,
      itemInfo,
      G,
      classKey,
    });

    const allowed = getItemClassList(gItem);
    if (allowed.length > 0 && classKey && !allowed.includes(classKey)) continue;

    const statProp = prop as Partial<Record<string, number>>;

    if (statProp.explosion && damageType === "physical") {
      rows.push({
        key: `explosion-${itemInfo.name}`,
        label: `Explosion ${statProp.explosion}%`,
        intensity: statProp.explosion,
      });
    }
    if (statProp.blast && damageType === "magical") {
      rows.push({
        key: `blast-${itemInfo.name}`,
        label: `Blast ${statProp.blast}%`,
        intensity: statProp.blast,
      });
    }
  }

  return rows;
}

const UNSIMULATED_ABILITY_REASONS: Record<string, string> = {
  power: "Charge ability (+360 frequency 4s) — activate in combat, not passive DPS",
  xpower: "Charge ability (+480 frequency 6s) — activate in combat, not passive DPS",
  warp: "Movement ability — not DPS",
  poke: "Utility ability — not DPS",
  restore_mp: "MP restore on consume_mp — modeled as sustain when equipped",
  tangle: "Heartwood Tangle — modeled when equipped and skill rotation is on",
  zapperzap: "Slot skill — modeled when Zapper ring is equipped and skill rotation is on",
  temporalsurge: "Hastens nearby monster respawns — not gear DPS",
  charm: "Crowd control — not DPS",
  scare: "Crowd control — not DPS",
  shelter: "Defensive buff — modeled when Lantern Shield equipped and skill rotation is on",
  fanofknives: "Skill attack — not auto-attack DPS",
};

/** Gear abilities and splash not counted in single-target DPS. */
export function collectUnsimulatedOnHitEffects(
  gear: { [slot in SlotType]?: ItemInfo },
  G: CustomGData,
  classKey?: string,
  damageType?: string,
  splashTargetCount = 0,
  assumeChargeBuffs = false,
  useSkillRotation = false,
): { key: string; label: string; reason: string }[] {
  const rows: { key: string; label: string; reason: string }[] = [];
  const seen = new Set<string>();

  for (const itemInfo of Object.values(gear)) {
    if (!itemInfo) continue;
    const gItem = G.items[itemInfo.name] as GItem | undefined;
    if (!gItem?.ability) continue;

    const allowed = getItemClassList(gItem);
    if (allowed.length > 0 && classKey && !allowed.includes(classKey)) continue;

    const key = gItem.ability;
    if (GEAR_PROC_ABILITIES.has(key) || seen.has(key)) continue;
    if (key === "restore_mp" || key === "secondchance") continue;
    if (assumeChargeBuffs && (key === "power" || key === "xpower")) continue;
    const abilitySkill = gSkill(G, key);
    if (useSkillRotation && abilitySkill?.share === "attack") continue;
    // Slot-gated cast skills (zapperzap) are modeled in gearSkillDps when rotation is on.
    if (
      abilitySkill?.hostile &&
      abilitySkill.slot &&
      abilitySkill.damage &&
      abilitySkill.cooldown &&
      (!abilitySkill.class || abilitySkill.class.length === 0)
    ) {
      continue;
    }
    // Heartwood tangle — utility condition skill modeled in rotation when equipped.
    if (
      useSkillRotation &&
      key === "tangle" &&
      abilitySkill &&
      skillSlotRequirementsMet(abilitySkill, gear)
    ) {
      continue;
    }
    // Slot-gated defensive buffs (shelter) are modeled in incomingPlayerModifiers when rotation is on.
    if (
      useSkillRotation &&
      abilitySkill &&
      !abilitySkill.hostile &&
      abilitySkill.condition &&
      abilitySkill.slot &&
      abilitySkill.cooldown &&
      G.conditions?.[abilitySkill.condition as ConditionKey]?.buff &&
      skillSlotRequirementsMet(abilitySkill, gear)
    ) {
      continue;
    }
    seen.add(key);

    rows.push({
      key: `ability-${key}`,
      label: key,
      reason: UNSIMULATED_ABILITY_REASONS[key] ?? "Gear ability not yet modeled in DPS sim",
    });
  }

  if (splashTargetCount <= 0) {
    for (const row of collectSplashIntensities(gear, G, classKey, damageType)) {
      rows.push({
        key: row.key,
        label: row.label,
        reason: "Splash damage to nearby targets — set nearby count > 0 to include.",
      });
    }
  }

  return rows;
}
