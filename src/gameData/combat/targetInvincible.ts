import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";
import type { DpsBreakdown } from "./types";

/** Server target.s.invincible — all damage to target becomes 0 (complete_attack). */
export function targetIsInvincible(target: { invincible?: boolean }): boolean {
  return Boolean(target.invincible);
}

/** Non-pure hits deal 0 damage vs invincible targets; pure skills bypass. */
export function invincibleBlocksHit(
  target: { invincible?: boolean },
  damageType?: string,
): boolean {
  return targetIsInvincible(target) && damageType !== "pure";
}

export function invincibleTargetDebuffLine(G: CustomGData): {
  key: string;
  label: string;
  detail: string;
} {
  const cond = G.conditions?.invincible;
  return {
    key: "invincible",
    label: cond?.name ?? "Invincible",
    detail:
      cond?.explanation ?? "Cannot receive damage — auto-attacks and skills deal 0 to this target",
  };
}

/** Collapse event/formulation breakdown to pure-skill DPS only vs invincible targets. */
export function collapseInvincibleBreakdown(
  G: CustomGData,
  target: { invincible?: boolean },
  breakdown: DpsBreakdown,
): DpsBreakdown {
  if (!targetIsInvincible(target)) {
    return breakdown;
  }

  const pureSkillLines = (breakdown.abilityLines ?? []).filter((line) => {
    if (line.key === "reflection_return" || line.key === "dreturn_return") return false;
    if (!line.key.startsWith("skill:")) return false;
    const skillKey = line.key.slice("skill:".length);
    return gSkill(G, skillKey)?.damage_type === "pure";
  });
  const pureSkillDps = pureSkillLines.reduce((sum, line) => sum + line.dps, 0);
  const debuffLines = [...(breakdown.debuffLines ?? [])];
  if (!debuffLines.some((line) => line.key === "invincible")) {
    debuffLines.push(invincibleTargetDebuffLine(G));
  }

  return {
    ...breakdown,
    hitDamage: 0,
    autoAttackDps: 0,
    abilityDps: pureSkillDps,
    abilityLines: pureSkillLines.length > 0 ? pureSkillLines : undefined,
    splashDps: undefined,
    splashLines: undefined,
    totalDps: pureSkillDps,
    hitsToKill: null,
    debuffLines: debuffLines.length > 0 ? debuffLines : undefined,
  };
}
