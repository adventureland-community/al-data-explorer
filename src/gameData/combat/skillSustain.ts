import { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { expectedSkillDamageMultiplier } from "./timedSkillRotation";
import { skillConsumeRequirementsMet } from "./skillRequirements";
import { resolveSkillCastMpCost } from "./skillMpCost";
import type { CombatEntity, CombatSimOptions } from "./types";
import type { SkillEntry } from "./gIndexTypes";

/** Sustain from skills (mentalburst MP on kill, etc.) — not counted in DPS. */
export function estimateSkillSustainLines(
  source: CombatEntity,
  target: HitDamageTarget & Pick<CombatEntity, "hp">,
  G: CustomGData,
  options: {
    classKey?: string;
    playerLevel?: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    useSkillRotation?: boolean;
    assumeConsumables?: boolean;
    inventory?: string[];
    mainhandWtype?: string;
    simOptions?: CombatSimOptions;
  },
): { key: string; label: string; perSecond: number; detail: string }[] {
  if (!options.useSkillRotation || !options.classKey) return [];

  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  const targetHp = target.hp ?? 0;
  if (targetHp <= 0) return lines;

  if (options.classKey === "rogue") {
    const skill = G.skills.mentalburst as SkillEntry | undefined;
    if (
      skill &&
      (skill.level == null || skill.level <= (options.playerLevel ?? 80)) &&
      skillConsumeRequirementsMet(skill, {
        assumeConsumables: options.assumeConsumables,
        inventory: options.inventory,
      })
    ) {
      const castMp = resolveSkillCastMpCost(
        "mentalburst",
        skill,
        options.playerAttackMpCost ?? 1,
        options.mpReduction ?? 0,
      );
      if (!(castMp > 0 && options.playerMp != null && castMp > options.playerMp)) {
        const mult =
          expectedSkillDamageMultiplier("mentalburst", skill) ?? skill.damage_multiplier ?? 1;
        const skillSource: CombatEntity = {
          ...source,
          damage_type: (skill.damage_type ?? source.damage_type) as CombatEntity["damage_type"],
        };
        const perCast =
          estimateHitDamage(skillSource, target, {
            ...options.simOptions,
            expectedCrit: false,
            expectedEvasion: false,
          }).damage * mult;
        if (perCast >= targetHp && skill.cooldown) {
          const mpPerSecond = (perCast * 1000) / skill.cooldown;
          lines.push({
            key: "mentalburst",
            label: "Mental Burst",
            perSecond: mpPerSecond,
            detail: `+${perCast.toFixed(0)} MP on kill · ${(skill.cooldown / 1000).toFixed(1)}s cd`,
          });
        }
      }
    }
  }

  return lines;
}
