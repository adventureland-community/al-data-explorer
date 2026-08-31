import type { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { type HitDamageTarget } from "./estimateHitDamage";
import {
  estimateTimedSkillsDps,
  isUtilityOnlySkill,
  collectUtilitySkillDebuffs,
} from "./timedSkillRotation";
import { isAttackShareMultiTargetSkill } from "./attackShareDps";
import { skillConsumeRequirementsMet } from "./skillRequirements";
import { markedFromSkillRotation } from "./targetDebuffs";
import type { CombatEntity, CombatSimOptions } from "./types";

type SkillEntry = CustomGData["skills"][string];

function skillWtypeMatches(
  skillWtype: string | string[] | undefined,
  weaponWtype: string | undefined,
): boolean {
  if (!skillWtype) return true;
  if (!weaponWtype) return false;
  if (Array.isArray(skillWtype)) return skillWtype.includes(weaponWtype);
  return skillWtype === weaponWtype;
}

/** Expected DPS from class skills (quickstab, cleave, shadowstrike, burst, etc.). */
export function estimateSkillRotationDps(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    splashTargetCount?: number;
    manasteal?: number;
    autoHitDamage?: number;
    autoFrequency?: number;
    targetHp?: number;
    targetMp?: number;
    simDurationMs?: number;
    simOptions?: CombatSimOptions;
    gear?: { [slot in SlotType]?: ItemInfo };
    restoreMpAttr0?: number;
    humanoidSkillTarget?: boolean;
    assumeConsumables?: boolean;
    inventory?: string[];
  },
): {
  skillDps: number;
  lines: { key: string; label: string; dps: number; detail?: string }[];
  debuffLines: { key: string; label: string; detail: string }[];
  unsimulated: { key: string; label: string; reason: string }[];
} {
  const { classKey, playerLevel, mainhandWtype } = options;
  const humanoidSkillTarget =
    options.humanoidSkillTarget ?? Boolean((target as { humanoid?: boolean }).humanoid);
  const { skillDps, lines } = estimateTimedSkillsDps(source, target, G, {
    ...options,
    humanoidSkillTarget,
  });
  const unsimulated: { key: string; label: string; reason: string }[] = [];
  const skipConditions = new Set<string>();
  if (markedFromSkillRotation({ useSkillRotation: true, classKey })) {
    skipConditions.add("marked");
  }
  const debuffLines = collectUtilitySkillDebuffs(G, {
    classKey,
    playerLevel,
    mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables ?? options.simOptions?.assumeConsumables,
    inventory: options.inventory ?? options.simOptions?.inventory,
    skipConditions,
  });

  const classSkills = Object.entries(G.skills).filter(
    ([, skill]) =>
      skill.type === "skill" &&
      skill.class?.includes(classKey) &&
      skill.hostile &&
      (skill.level == null || skill.level <= playerLevel),
  ) as [string, SkillEntry][];

  for (const [key, skill] of classSkills) {
    if (skill.share === "attack" || skill.share === "quickpunch") continue;
    if (skill.ratio && skill.cooldown) continue;
    if (isUtilityOnlySkill(key, skill)) continue;
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables: options.assumeConsumables ?? options.simOptions?.assumeConsumables,
        inventory: options.inventory ?? options.simOptions?.inventory,
      })
    ) {
      continue;
    }

    if (skill.multi || skill.max_targets) {
      if (isAttackShareMultiTargetSkill(skill)) continue;
      unsimulated.push({
        key: `skill:${key}`,
        label: skill.name ?? key,
        reason: "Multi-target skill — single-target DPS not modeled",
      });
      continue;
    }

    if (skill.apiercing && skill.share !== "attack") {
      unsimulated.push({
        key: `skill:${key}`,
        label: skill.name ?? key,
        reason: "Armor-piercing attack skill — use attack-share rotation (not modeled)",
      });
      continue;
    }

    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;

    const cooldownMs = skill.cooldown;
    if (!cooldownMs || cooldownMs <= 0) continue;
    if (lines.some((line) => line.key === `skill:${key}`)) continue;

    if (!skill.damage_multiplier && !skill.damage && key !== "cleave" && key !== "shadowstrike") {
      // Non-damage hostile skills (taunt redirect, agitate, throw, etc.) — not gear DPS.
      continue;
    }
  }

  return { skillDps, lines, debuffLines, unsimulated };
}
