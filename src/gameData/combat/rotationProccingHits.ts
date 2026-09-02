import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import {
  proccingPlayerHitFrequency,
  rogueStackBonusAtHit,
  rogueStackMaxFromG,
} from "./hitModifiers";
import type { CombatEntity, CombatSimOptions } from "./types";

export type RotationProccingHitOptions = {
  classKey: string;
  playerLevel?: number;
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  gear?: { [slot in SlotType]?: ItemInfo };
  throwItem?: string;
  targetImmune?: boolean;
  splashTargetCount?: number;
};

type ProccingSkillLine = { key: string; dps: number };

export type ProccingHitTick = { atMs: number; hitDamage: number };

type ScheduleTick = ProccingHitTick & { procs: boolean };

/** Mid-roll for formulation skill hits with variance (cleave, shadowstrike). */
const formulationProcRng = () => 0.5;

function applyRogueStackToSchedule(
  ticks: ScheduleTick[],
  options: {
    classKey: string;
    rogueStackHitMult: number;
    G: CustomGData;
  },
): ScheduleTick[] {
  if (options.classKey !== "rogue" || ticks.length === 0 || options.rogueStackHitMult <= 0) {
    return ticks;
  }

  const hitMult = options.rogueStackHitMult;
  const stackMax = rogueStackMaxFromG(options.G);
  let rogueHitIndex = 0;

  return ticks.map((tick) => {
    if (tick.hitDamage <= 0) return tick;
    rogueHitIndex += 1;
    const stackBonus = rogueStackBonusAtHit(rogueHitIndex, stackMax) * hitMult;
    return { ...tick, hitDamage: tick.hitDamage + stackBonus };
  });
}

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
  options: RotationProccingHitOptions,
): number {
  const lines = collectRotationProccingSkillLines(G, source, target, options);
  return proccingPlayerHitFrequency(G, autoFrequency, lines, options.splashTargetCount ?? 0);
}

/**
 * Chronological proccing hits for formulation gear proc sims (autos + G.skills.procs).
 * Skill hit damage uses each timed skill's rollDamage at formulation mid-roll.
 */
export function buildProccingHitSchedule(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: RotationProccingHitOptions & {
    autoFrequency: number;
    autoHitDamage: number;
    simDurationMs: number;
    simOptions?: CombatSimOptions;
    /** Event sim hitMult for rogue stack bonus (`baseHit / source.attack`). */
    rogueStackHitMult?: number;
  },
): ProccingHitTick[] {
  const { autoFrequency, autoHitDamage, simDurationMs } = options;
  const ticks: ScheduleTick[] = [];

  if (autoFrequency > 0 && autoHitDamage > 0) {
    const autoIntervalMs = 1000 / autoFrequency;
    for (let at = 0; at < simDurationMs; at += autoIntervalMs) {
      ticks.push({ atMs: at, hitDamage: autoHitDamage, procs: true });
    }
  }

  const merged = collectMergedTimedSkills(G, source, target, options.gear ?? {}, {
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
    autoHitDamage: options.autoHitDamage,
    autoFrequency: options.autoFrequency,
    simDurationMs,
    simOptions: options.simOptions,
  });

  for (const skill of merged) {
    if (!skill.procs) continue;
    if ("conditionOnly" in skill && skill.conditionOnly) continue;
    const hitDamage = skill.rollDamage(source, target, options.simOptions, formulationProcRng);
    if (hitDamage <= 0) continue;
    for (let at = 0; at < simDurationMs; at += skill.cooldownMs) {
      ticks.push({ atMs: at, hitDamage, procs: true });
    }
  }

  ticks.sort((a, b) => a.atMs - b.atMs);
  const stacked = applyRogueStackToSchedule(ticks, {
    classKey: options.classKey,
    rogueStackHitMult: options.rogueStackHitMult ?? 0,
    G,
  });
  return stacked.map(({ atMs, hitDamage }) => ({ atMs, hitDamage }));
}
