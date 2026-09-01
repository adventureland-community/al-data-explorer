import { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { expectedSkillDamageMultiplier } from "./skillDamageMultipliers";
import { skillConsumeRequirementsMet } from "./skillRequirements";
import { resolveSkillCastMpCost } from "./skillMpCost";
import type { CombatEntity, CombatSimOptions } from "./types";
import { gSkill } from "./gIndexTypes";

export type SkillSustainLine = {
  key: string;
  label: string;
  perSecond: number;
  detail: string;
};

/**
 * Server complete_attack on kill: attacker.mp += net where net is damage dealt
 * (capped by target HP before the hit).
 */
export function mentalburstKillMpGain(hitDamage: number, targetHpBeforeHit: number): number | null {
  if (hitDamage <= 0 || targetHpBeforeHit <= 0) return null;
  if (hitDamage < targetHpBeforeHit) return null;
  return Math.min(hitDamage, targetHpBeforeHit);
}

export function mentalburstSustainLine(args: {
  mpPerSecond: number;
  mpPerKill?: number;
  mpTotal?: number;
  cooldownMs?: number;
  mode: "formulation" | "event";
}): SkillSustainLine {
  const cdNote =
    args.mode === "formulation" && args.cooldownMs
      ? ` · ${(args.cooldownMs / 1000).toFixed(1)}s cd`
      : args.mode === "event"
      ? " · event sim"
      : "";
  const detail =
    args.mode === "event"
      ? `+${(args.mpTotal ?? args.mpPerKill ?? 0).toFixed(0)} MP total${cdNote}`
      : `+${(args.mpPerKill ?? 0).toFixed(0)} MP on kill${cdNote}`;
  return {
    key: "mentalburst",
    label: "Mental Burst",
    perSecond: args.mpPerSecond,
    detail,
  };
}

/** Apply kill-refund MP during event sim (updates pool when tracked). */
export function applySkillKillMpGain(
  mpGain: number,
  mpState?: { current: number; max: number },
): void {
  if (mpGain <= 0 || !mpState) return;
  mpState.current = Math.min(mpState.max, mpState.current + mpGain);
}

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
    /** Average window for one-shot kill MP refund (single-target, no respawn). */
    sustainWindowSeconds?: number;
  },
): SkillSustainLine[] {
  if (!options.useSkillRotation || !options.classKey) return [];

  const lines: SkillSustainLine[] = [];
  const targetHp = target.hp ?? 0;
  if (targetHp <= 0) return lines;

  if (options.classKey === "rogue") {
    const skill = gSkill(G, "mentalburst");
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
        const mpGain = mentalburstKillMpGain(perCast, targetHp);
        if (mpGain != null && skill.cooldown) {
          const sustainWindowSec = options.sustainWindowSeconds ?? 60;
          const mpPerSecond =
            perCast >= targetHp
              ? mpGain / sustainWindowSec
              : (mpGain * 1000) / skill.cooldown;
          lines.push(
            mentalburstSustainLine({
              mpPerSecond,
              mpPerKill: mpGain,
              cooldownMs: skill.cooldown,
              mode: "formulation",
            }),
          );
        }
      }
    }
  }

  return lines;
}
