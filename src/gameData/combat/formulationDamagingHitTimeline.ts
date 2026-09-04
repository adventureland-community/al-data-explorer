import type { CustomGData } from "../../GDataContext";
import {
  buildFormulationAutoCompleteAttack,
  formulationAutoHitWithStack,
  formulationSkillHitMode,
  FORMULATION_SKILL_HIT,
} from "./completeAttackDamage";
import type { HitDamageTarget } from "./estimateHitDamage";
import { collectMergedTimedSkills } from "./mergedTimedSkills";
import { nextAutoAttackAt, timelineStepMs } from "./combatTimelineSchedule";
import {
  onHitSustain,
  applyRogueStackHit,
  rogueStackMaxFromG,
  targetHasOneHp,
} from "./hitModifiers";
import { expectedMpAfterConsume } from "./restoreMp";
import { resolveAttackSwingMpConsumes } from "./skillMpCost";
import type { RotationProccingHitOptions } from "./rotationProccingHitOptions";
import type { CombatEntity, CombatSimOptions } from "./types";

export type DamagingHitScheduleTick = { atMs: number; hitDamage: number; procs: boolean };

/** Mid-roll for formulation skill hits with variance (cleave, shadowstrike). */
const formulationProcRng = () => 0.5;

export type FormulationDamagingHitTimelineOptions = RotationProccingHitOptions & {
  autoFrequency: number;
  autoHitDamage: number;
  simDurationMs: number;
  simOptions?: CombatSimOptions;
  restoreMpAttr0?: number;
  /** Attack-share skill replacing autos for consume_mp. */
  attackShareSkillKey?: string;
  humanoidSkillTarget?: boolean;
  /** commence_attack count per attack swing when attack-share is multi-target. */
  attackShareHitsPerSwing?: number;
  /** G.skills[attackShare].procs — false skips sustain/proc ticks. */
  attackShareProcs?: boolean;
  /** Mobbing / static combo for complete_attack when baking rogue stack into autos. */
  comboMult: number;
  mitigationMult: number;
};

/**
 * MP-aware damaging hits for formulation proc/stack sims (mirrors event timeline ordering).
 * Includes non-proccing skills that still advance rogue stack when they land.
 */
export function buildDamagingHitTimeline(
  G: CustomGData,
  source: CombatEntity,
  target: HitDamageTarget,
  options: FormulationDamagingHitTimelineOptions,
): DamagingHitScheduleTick[] {
  const { autoFrequency, autoHitDamage, simDurationMs, comboMult, mitigationMult } = options;
  const ticks: DamagingHitScheduleTick[] = [];
  const mpReduction = options.mpReduction ?? 0;
  const attackMpCost = options.playerAttackMpCost ?? 1;
  const mpState =
    options.playerMp != null ? { current: options.playerMp, max: options.playerMp } : undefined;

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
  const applyRogueStack = options.classKey === "rogue" && !targetHasOneHp(target);
  const stackMax = rogueStackMaxFromG(G);
  let rogueHitIndex = 0;
  let rogueStackUntil = 0;
  // autoHitDamage is pre-combo; bake combo (and rogue stack) through complete_attack.
  const autoCompleteAttack =
    applyRogueStack || comboMult !== 1
      ? buildFormulationAutoCompleteAttack({
          source,
          target,
          comboMult,
          mitigationMult,
          autoHitDamage,
          expectedCrit: options.simOptions?.expectedCrit,
        })
      : null;

  const peekStackBonus = (): number => {
    if (!applyRogueStack) return 0;
    const base = t >= rogueStackUntil ? 0 : rogueHitIndex;
    return Math.min(stackMax, base + 1);
  };

  const commitStackIfLanded = (hitDamage: number) => {
    if (!applyRogueStack || hitDamage <= 0) return;
    const stacked = applyRogueStackHit({
      rogueHitIndex,
      rogueStackUntil,
      tMs: t,
      stackMax,
    });
    rogueHitIndex = stacked.rogueHitIndex;
    rogueStackUntil = stacked.rogueStackUntil;
  };

  const spendAttackMp = () => {
    if (!mpState) return;
    const bills = resolveAttackSwingMpConsumes(G, attackMpCost, options.attackShareSkillKey);
    const humanoid = Boolean(options.humanoidSkillTarget);
    for (let i = 0; i < bills.length; i++) {
      const bill = bills[i];
      if (!bill || bill.rawMp <= 0) continue;
      mpState.current = expectedMpAfterConsume({
        currentMp: mpState.current,
        rawMp: bill.rawMp,
        maxMp: mpState.max,
        attr0: options.restoreMpAttr0 ?? 0,
        mpReduction,
        humanoidSkillTarget: bill.useTargetHumanoid && humanoid,
      });
    }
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
        skill.rollDamage(source, target, FORMULATION_SKILL_HIT, formulationProcRng);
        nextSkillAt[skill.key] = t + skill.cooldownMs;
        continue;
      }

      const castMp = "castMp" in skill ? skill.castMp ?? 0 : 0;
      if (mpState && castMp > 0 && castMp > mpState.current) continue;

      const stackBonus = peekStackBonus();
      const hitDamage = skill.rollDamage(
        source,
        target,
        formulationSkillHitMode({
          comboMult,
          rogueStackBonus: stackBonus,
          procs: skill.procs,
        }),
        formulationProcRng,
      );
      // rollDamage mutates mpState when castMp > 0 (same as event skill casts).
      if (hitDamage > 0) {
        commitStackIfLanded(hitDamage);
        ticks.push({ atMs: t, hitDamage, procs: skill.procs });
        applyHitSustain(hitDamage);
      }
      nextSkillAt[skill.key] = t + skill.cooldownMs;
    }

    if (autoFrequency > 0 && autoHitDamage > 0 && t >= nextAutoAt) {
      const stackBonus = peekStackBonus();
      const hitDamage = autoCompleteAttack
        ? formulationAutoHitWithStack(autoCompleteAttack, stackBonus)
        : autoHitDamage;
      commitStackIfLanded(hitDamage);
      const swingProcs = options.attackShareProcs !== false;
      const hitsPerSwing = Math.max(1, options.attackShareHitsPerSwing ?? 1);
      const perTarget = hitDamage / hitsPerSwing;
      if (swingProcs) {
        for (let i = 0; i < hitsPerSwing; i++) {
          ticks.push({ atMs: t, hitDamage: perTarget, procs: true });
          applyHitSustain(perTarget);
        }
      }
      spendAttackMp();
      nextAutoAt = nextAutoAttackAt(t, autoFrequency);
    }

    const nextSkillTimes = Object.values(nextSkillAt).filter((at) => at > t);
    const nextEvent = Math.min(nextAutoAt, ...nextSkillTimes, simDurationMs);
    const step = timelineStepMs(t, simDurationMs, nextEvent);
    t += step;
  }

  return ticks;
}
