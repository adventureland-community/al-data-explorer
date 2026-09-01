import type { CustomGData } from "../../GDataContext";
import { targetIsInvincible } from "./targetInvincible";
import type { SkillKey } from "./gIndexTypes";

/** Server target.immune — blocks hostile skills unless pierces_immunity; autos still land. */
export function targetIsImmune(target: { immune?: boolean }): boolean {
  return Boolean(target.immune);
}

/**
 * Mirrors server commence_attack:
 * `atype != "attack" && target.immune && (!G.skills[atype] || !G.skills[atype].pierces_immunity)`
 */
export function hostileSkillBlockedByImmunity(
  G: CustomGData,
  skillKey: string,
  target: { immune?: boolean },
): boolean {
  if (!targetIsImmune(target)) return false;
  if (skillKey === "attack") return false;
  const skill = G.skills[skillKey as SkillKey];
  if (!skill) return true;
  return !skill.pierces_immunity;
}

/** On-hit gear conditions (burned, frozen, poisoned, etc.) are not applied to immune/invincible targets. */
export function gearConditionProcsBlocked(target: {
  immune?: boolean;
  invincible?: boolean;
}): boolean {
  return targetIsImmune(target) || targetIsInvincible(target);
}

export function immuneTargetDebuffLine(): { key: string; label: string; detail: string } {
  return {
    key: "immune",
    label: "Immune",
    detail: "Hostile skills blocked unless pierces_immunity — auto-attacks only",
  };
}
