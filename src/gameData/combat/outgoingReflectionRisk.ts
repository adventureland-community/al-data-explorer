import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";
import { channelMpForSkillCast } from "./skillMpChannel";
import { skillHitsPerCast } from "./skillMpCost";
import { skillReflectionCommenceAttack } from "./skillDamageMultipliers";
import {
  expectedOutgoingReflectionSelfDamage,
  type ReflectionSelfDamageMonster,
  type ReflectionSelfDamagePlayer,
} from "./reflectionSelfDamage";
import type { CombatEntity } from "./types";

/** Expected self-damage per second when magical attacks reflect off target. */
export function outgoingReflectionRisk(
  source: Pick<CombatEntity, "damage_type"> & ReflectionSelfDamagePlayer,
  target: { reflection?: number } & ReflectionSelfDamageMonster,
  commenceAttack: number,
  frequency: number,
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "magical" || !target.reflection || target.reflection <= 0) {
    return null;
  }
  const chance = Math.min(100, target.reflection) / 100;
  const selfHit = expectedOutgoingReflectionSelfDamage(commenceAttack, source, target);
  const perSecond = selfHit * frequency * chance;
  if (perSecond <= 0) return null;
  return {
    perSecond,
    detail: `${target.reflection}% of magical hits reflect (~${selfHit.toFixed(0)} dmg after mit)`,
  };
}

/**
 * Reflection risk with per-skill commence_attack (cburst channel MP, weapon magical skills, …).
 * Uses pre-combo commence; second complete_attack mitigates vs player resistance.
 */
export function outgoingReflectionRiskBlended(
  G: CustomGData,
  source: Pick<CombatEntity, "damage_type" | "attack"> & ReflectionSelfDamagePlayer,
  target: { reflection?: number } & ReflectionSelfDamageMonster,
  attackBeforeMitigation: number,
  autoFrequency: number,
  skillLines?: { key: string; dps: number }[],
  splashTargetCount = 0,
  playerMp?: number,
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "magical" || !target.reflection || target.reflection <= 0) {
    return null;
  }
  const chance = Math.min(100, target.reflection) / 100;
  let perSecond = 0;
  let sampleHit = 0;
  if (autoFrequency > 0 && attackBeforeMitigation > 0) {
    sampleHit = expectedOutgoingReflectionSelfDamage(attackBeforeMitigation, source, target);
    perSecond += sampleHit * autoFrequency * chance;
  }

  if (skillLines) {
    for (const line of skillLines) {
      if (!line.key.startsWith("skill:") || line.dps <= 0) continue;
      const skillKey = line.key.slice("skill:".length);
      const skill = gSkill(G, skillKey);
      if (!skill || skill.share === "attack" || skill.share === "quickpunch") continue;
      if (skill.damage_type !== "magical") continue;
      const cooldownMs = skill.cooldown;
      if (!cooldownMs || cooldownMs <= 0) continue;
      const channelMp = playerMp != null ? channelMpForSkillCast(skillKey, playerMp) : undefined;
      const commence = skillReflectionCommenceAttack(
        G,
        skillKey,
        attackBeforeMitigation,
        source.attack ?? attackBeforeMitigation,
        { channelMp, splashTargetCount },
      );
      if (commence <= 0) continue;
      const selfHit = expectedOutgoingReflectionSelfDamage(commence, source, target);
      const freq = (1000 / cooldownMs) * skillHitsPerCast(G, skillKey, splashTargetCount);
      perSecond += selfHit * freq * chance;
      if (sampleHit <= 0) sampleHit = selfHit;
    }
  }

  if (perSecond <= 0) return null;
  return {
    perSecond,
    detail: `${target.reflection}% reflect · ~${sampleHit.toFixed(
      0,
    )}/hit after mit (auto + magical skills)`,
  };
}
