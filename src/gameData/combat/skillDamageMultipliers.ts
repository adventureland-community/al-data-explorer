import type { SkillEntry } from "./gIndexTypes";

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
  if (skillKey === "cleave") return 0.45;
  if (skillKey === "shadowstrike") return 0.8 * (0.95 + 0.05 * 12);
  if (skill.damage_multiplier) return skill.damage_multiplier;
  return null;
}
