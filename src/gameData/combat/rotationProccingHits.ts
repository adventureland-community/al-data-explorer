import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import {
  buildDamagingHitTimeline,
  type FormulationDamagingHitTimelineOptions,
} from "./formulationDamagingHitTimeline";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { proccingPlayerHitFrequency } from "./hitModifiers";
import type { RotationProccingHitOptions } from "./rotationProccingHitOptions";
import type { CombatEntity } from "./types";

export type { RotationProccingHitOptions } from "./rotationProccingHitOptions";

type ProccingSkillLine = { key: string; dps: number };

export type ProccingHitTick = { atMs: number; hitDamage: number };

function timedSkillsToProccingLines(
  skills: Array<{ key: string; conditionOnly?: boolean }>,
): ProccingSkillLine[] {
  return skills
    .filter((skill) => !("conditionOnly" in skill && skill.conditionOnly))
    .map((skill) => ({ key: `skill:${skill.key}`, dps: 1 }));
}

/** Skill lines for proccing hit-rate math (autos + G.skills[key].procs), mirroring event timeline skill fan-in. */
export function collectRotationProccingSkillLines(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: RotationProccingHitOptions,
): ProccingSkillLine[] {
  const gear = options.gear ?? {};
  const merged = collectMergedTimedSkills(G, source, target, gear, {
    classKey: options.classKey,
    playerLevel: options.playerLevel,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    throwItem: options.throwItem,
    targetImmune: options.targetImmune,
  });
  return timedSkillsToProccingLines(merged);
}

export function rotationProccingHitFrequency(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  autoFrequency: number,
  options: RotationProccingHitOptions & { attackShareSkillKey?: string },
): number {
  const lines = collectRotationProccingSkillLines(G, source, target, options);
  return proccingPlayerHitFrequency(
    G,
    autoFrequency,
    lines,
    options.splashTargetCount ?? 0,
    options.attackShareSkillKey,
  );
}

/**
 * Chronological proccing hits for formulation gear proc sims (autos + G.skills.procs).
 * Skill hit damage uses each timed skill's rollDamage at formulation mid-roll.
 */
export function buildProccingHitSchedule(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: FormulationDamagingHitTimelineOptions,
): ProccingHitTick[] {
  return buildDamagingHitTimeline(G, source, target, options)
    .filter((tick) => tick.procs)
    .map(({ atMs, hitDamage }) => ({ atMs, hitDamage }));
}

export { buildDamagingHitTimeline } from "./formulationDamagingHitTimeline";
