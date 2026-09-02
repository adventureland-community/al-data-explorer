import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { nextAutoAttackAt, timelineStepMs } from "./combatTimelineSchedule";
import {
  onHitSustain,
  proccingPlayerHitFrequency,
  rogueStackBonusAtHit,
  rogueStackMaxFromG,
} from "./hitModifiers";
import { expectedMpAfterConsume } from "./restoreMp";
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
 * MP-aware damaging hits for rogue stack indexing (mirrors event timeline skill/auto ordering).
 * Includes non-proccing skills that still advance stack when they land.
 */
export function buildDamagingHitTimeline(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: RotationProccingHitOptions & {
    autoFrequency: number;
    autoHitDamage: number;
    simDurationMs: number;
    simOptions?: CombatSimOptions;
    restoreMpAttr0?: number;
  },
): ScheduleTick[] {
  const { autoFrequency, autoHitDamage, simDurationMs } = options;
  const ticks: ScheduleTick[] = [];
  const mpReduction = options.mpReduction ?? 0;
  const attackMpCost = options.playerAttackMpCost ?? 1;
  const mpState =
    options.playerMp != null
      ? { current: options.playerMp, max: options.playerMp }
      : undefined;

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
    mpState,
    restoreMpAttr0: options.restoreMpAttr0,
  });

  const nextSkillAt: Record<string, number> = {};
  for (const skill of merged) {
    nextSkillAt[skill.key] = 0;
  }

  let nextAutoAt = 0;
  let t = 0;

  const spendAttackMp = () => {
    if (!mpState || attackMpCost <= 0) return;
    mpState.current = expectedMpAfterConsume({
      currentMp: mpState.current,
      rawMp: attackMpCost,
      maxMp: mpState.max,
      attr0: options.restoreMpAttr0 ?? 0,
      mpReduction,
      humanoidSkillTarget: false,
    });
  };

  const applyHitSustain = (hitDamage: number) => {
    if (!mpState || hitDamage <= 0) return;
    const sustain = onHitSustain(source, hitDamage, target.hp, target.mp);
    if (sustain.manastealMp > 0) {
      mpState.current = Math.min(mpState.max, mpState.current + sustain.manastealMp);
    }
  };

  while (t < simDurationMs) {
    for (const skill of merged) {
      if (t < nextSkillAt[skill.key]) continue;

      if ("conditionOnly" in skill && skill.conditionOnly) {
        const castMp = skill.castMp ?? 0;
        if (mpState && castMp > mpState.current) continue;
        skill.rollDamage(source, target, options.simOptions, formulationProcRng);
        nextSkillAt[skill.key] = t + skill.cooldownMs;
        continue;
      }

      const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
      if (mpState && castMp > 0 && castMp > mpState.current) continue;

      const hitDamage = skill.rollDamage(source, target, options.simOptions, formulationProcRng);
      // rollDamage mutates mpState when castMp > 0 (same as event skill casts).
      if (hitDamage > 0) {
        ticks.push({ atMs: t, hitDamage, procs: skill.procs });
        applyHitSustain(hitDamage);
      }
      nextSkillAt[skill.key] = t + skill.cooldownMs;
    }

    if (autoFrequency > 0 && autoHitDamage > 0 && t >= nextAutoAt) {
      ticks.push({ atMs: t, hitDamage: autoHitDamage, procs: true });
      spendAttackMp();
      applyHitSustain(autoHitDamage);
      nextAutoAt = nextAutoAttackAt(t, autoFrequency);
    }

    const nextSkillTimes = Object.values(nextSkillAt).filter((at) => at > t);
    const nextEvent = Math.min(nextAutoAt, ...nextSkillTimes, simDurationMs);
    const step = timelineStepMs(t, simDurationMs, nextEvent);
    t += step;
  }

  return ticks;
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
    restoreMpAttr0?: number;
  },
): ProccingHitTick[] {
  const timeline = buildDamagingHitTimeline(G, source, target, options);
  const stacked = applyRogueStackToSchedule(timeline, {
    classKey: options.classKey,
    rogueStackHitMult: options.rogueStackHitMult ?? 0,
    G,
  });
  return stacked.filter((tick) => tick.procs).map(({ atMs, hitDamage }) => ({ atMs, hitDamage }));
}
