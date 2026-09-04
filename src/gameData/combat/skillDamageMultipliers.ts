import type { CustomGData } from "../../GDataContext";
import { gSkill, type SkillEntry } from "./gIndexTypes";
import { skillHitsPerCast } from "./skillMpCost";

/** Server damage multiplier for skills with custom variance (complete_attack). */
export function rollSkillDamageMultiplier(
  skillKey: string,
  skill: SkillEntry,
  rng: () => number,
): number | null {
  if (skillKey === "cleave") {
    return 0.1 + rng() * 0.8;
  }
  if (skillKey === "shadowstrike") {
    const base = 0.2 + rng() * 1.2;
    const jackpot = rng() < 0.05 ? 12 : 1;
    return base * jackpot;
  }
  if (skill.damage_multiplier) return skill.damage_multiplier;
  return null;
}

/** Expected multiplier for formulation (no RNG). */
export function expectedSkillDamageMultiplier(skillKey: string, skill: SkillEntry): number | null {
  // Server: 0.1 + Math.random()*0.8 → E = 0.1 + 0.4 = 0.5 (not midpoint of [0.1,0.9]).
  if (skillKey === "cleave") return 0.5;
  if (skillKey === "shadowstrike") return 0.8 * (0.95 + 0.05 * 12);
  if (skill.damage_multiplier) return skill.damage_multiplier;
  return null;
}

/**
 * Server commence_attack overwrites `attack` from G.skills.damage or MP×ratio
 * after calculate_player_stats — output/fear/killbuff do not apply.
 */
export function skillCommenceOverwritesAttack(G: CustomGData, skillKey: string): boolean {
  const skill = gSkill(G, skillKey);
  if (!skill) return false;
  if ((skill.damage ?? 0) > 0) return true;
  if (skill.ratio) return true;
  return false;
}

/**
 * commence_attack i_attack base for a skill (pre-defense; complete_attack dreturn).
 * Returns 0 when the skill does not deal weapon-scaled physical damage.
 */
export function skillCommenceIAttack(
  G: CustomGData,
  skillKey: string,
  sourceAttack: number,
): number {
  const skill = gSkill(G, skillKey);
  if (!skill) return sourceAttack;
  const expected = expectedSkillDamageMultiplier(skillKey, skill);
  if (expected != null) return sourceAttack * expected;
  if (skill.damage_multiplier) return sourceAttack * skill.damage_multiplier;
  if (skill.damage && skill.damage > 0) return skill.damage;
  return sourceAttack;
}

/** Scale pre-mitigation auto i_attack to a skill's commence_attack base. */
export function skillScaledCommenceAttack(
  attackBeforeMitigation: number,
  sourceAttack: number,
  skillCommence: number,
): number {
  if (sourceAttack <= 0 || attackBeforeMitigation <= 0 || skillCommence <= 0) return 0;
  return attackBeforeMitigation * (skillCommence / sourceAttack);
}

/**
 * commence_attack base for reflection self-damage (complete_attack early return).
 * MP-ratio skills use channeled MP; weapon magical skills scale from auto i_attack.
 */
export function skillReflectionCommenceAttack(
  G: CustomGData,
  skillKey: string,
  attackBeforeMitigation: number,
  sourceAttack: number,
  options?: { channelMp?: number; splashTargetCount?: number },
): number {
  const skill = gSkill(G, skillKey);
  if (!skill) return attackBeforeMitigation;
  if (skillKey === "burst") {
    const mp = options?.channelMp ?? 0;
    return mp * (skill.ratio ?? 1);
  }
  if (skillKey === "cburst") {
    const channel = options?.channelMp ?? 0;
    const targets = skillHitsPerCast(G, skillKey, options?.splashTargetCount ?? 0);
    const perTargetMp = targets > 0 ? channel / targets : channel;
    return perTargetMp * (skill.ratio ?? 1);
  }
  if (skill.damage_type !== "magical") return 0;
  if (skill.damage && skill.damage > 0) return skill.damage;
  const commence = skillCommenceIAttack(G, skillKey, sourceAttack);
  return skillScaledCommenceAttack(attackBeforeMitigation, sourceAttack, commence);
}
