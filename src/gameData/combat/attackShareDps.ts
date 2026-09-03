import type { ItemInfo, SlotType } from "typed-adventureland";
import { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { gSkill, type SkillEntry, type SkillKey } from "./gIndexTypes";
import { skillHitsPerCast } from "./skillMpCost";
import { skillSlotRequirementsMet, skillWtypeMatches } from "./skillRequirements";
import { hostileSkillBlockedByImmunity } from "./targetImmunity";
import type { CombatEntity, CombatSimOptions } from "./types";

export function attackShareTargetCount(
  skillKey: string,
  skill: SkillEntry,
  splashTargetCount: number,
): number {
  const maxTargets = skill.max_targets ?? (skillKey === "3shot" ? 3 : skillKey === "5shot" ? 5 : 1);
  if (maxTargets <= 1) return 1;
  return 1 + Math.min(maxTargets - 1, Math.max(0, splashTargetCount));
}

function swingDamageForSkill(
  skillKey: string,
  skill: SkillEntry,
  source: CombatEntity,
  target: HitDamageTarget,
  splashTargetCount: number,
  simOptions?: CombatSimOptions,
): { damage: number; damageBeforeReflection: number; mitigationMult: number; targets: number } {
  const mult = skill.damage_multiplier ?? 1;
  const skillSource: CombatEntity = { ...source };

  if (skill.damage_type) {
    skillSource.damage_type = skill.damage_type as CombatEntity["damage_type"];
  }

  const {
    damage: baseHit,
    damageBeforeReflection,
    mitigationMult,
  } = estimateHitDamage(skillSource, target, {
    ...simOptions,
    extraPiercing: skill.apiercing ?? 0,
    // Server only attaches crit when G.skills[atype].procs is set (fanofknives has no procs).
    expectedCrit: Boolean(skill.procs) && simOptions?.expectedCrit !== false,
  });
  const targets = attackShareTargetCount(skillKey, skill, splashTargetCount);
  return {
    damage: baseHit * mult * targets,
    damageBeforeReflection: damageBeforeReflection * mult * targets,
    mitigationMult,
    targets,
  };
}

/** Attack-share skills (3shot, 5shot, fanofknives) model multi-target via splash slider. */
export function isAttackShareMultiTargetSkill(skill: SkillEntry): boolean {
  if (skill.share !== "attack") return false;
  return Boolean(skill.multi || skill.max_targets);
}

/**
 * complete_attack count per attack-cooldown swing when an attack-share skill replaces autos.
 * Plain autos → 1. Proccing multi-shot → N (each target is its own commence).
 */
export function attackShareHitsPerSwing(
  G: CustomGData,
  skillKey: string | undefined,
  splashTargetCount = 0,
): number {
  if (!skillKey) return 1;
  return Math.max(1, skillHitsPerCast(G, skillKey, splashTargetCount));
}

/** Whether the attack-share swing copies info.procs (lifesteal, burn, explosion, …). */
export function attackShareSwingProcs(G: CustomGData, skillKey: string | undefined): boolean {
  if (!skillKey) return true;
  return Boolean(gSkill(G, skillKey)?.procs);
}

export type ResolvedAutoSwing = {
  perSwingDamage: number;
  damageBeforeReflection: number;
  mitigationMult: number;
  skillKey?: string;
  skillLabel?: string;
  skillDetail?: string;
  /** commence_attack resolutions per swing (3shot → up to 3). */
  hitsPerSwing?: number;
  /** G.skills[skill].procs — false for fanofknives. */
  procs?: boolean;
};

/**
 * Pick the best damage per attack swing: plain auto or an attack-share skill
 * (piercingshot, 3shot, fanofknives, etc.) that shares the attack cooldown.
 */
export function resolveBestAutoSwing(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    splashTargetCount?: number;
    gear?: { [slot in SlotType]?: ItemInfo };
    simOptions?: CombatSimOptions;
  },
): ResolvedAutoSwing {
  const { classKey, playerLevel, mainhandWtype, splashTargetCount = 0, gear, simOptions } = options;
  const plain = estimateHitDamage(source, target, simOptions);

  let best: ResolvedAutoSwing = {
    perSwingDamage: plain.damage,
    damageBeforeReflection: plain.damageBeforeReflection,
    mitigationMult: plain.mitigationMult,
    hitsPerSwing: 1,
    procs: true,
  };

  for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
    if (skill.share !== "attack") continue;
    if (skill.heal) continue;
    if (!(skill.class as readonly string[] | undefined)?.includes(classKey)) continue;
    if (skill.level != null && skill.level > playerLevel) continue;
    if (!skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    if (hostileSkillBlockedByImmunity(G, key, target)) continue;
    if (!skill.damage_multiplier && !skill.apiercing) continue;

    const swing = swingDamageForSkill(key, skill, source, target, splashTargetCount, simOptions);
    if (swing.damage <= best.perSwingDamage) continue;

    const { targets } = swing;
    const mult = skill.damage_multiplier ?? 1;
    const targetNote = targets > 1 ? ` · ${targets} targets` : "";
    const pierceNote = skill.apiercing ? ` · +${skill.apiercing} AP` : "";

    best = {
      perSwingDamage: swing.damage,
      damageBeforeReflection: swing.damageBeforeReflection,
      mitigationMult: swing.mitigationMult,
      skillKey: key,
      skillLabel: skill.name ?? key,
      skillDetail: `${mult}× attack${pierceNote}${targetNote} (replaces autos)`,
      hitsPerSwing: targets,
      procs: Boolean(skill.procs),
    };
  }

  return best;
}
