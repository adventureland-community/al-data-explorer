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
      cond?.explanation ??
      "Direct hits deal 0 — pure skills and burn DoT still apply",
  };
}

/** Ability line keys that still contribute DPS vs invincible (pure skills + condition DoT ticks). */
export function invincibleKeepsAbilityLine(G: CustomGData, key: string): boolean {
  if (key === "burn" || key === "eburn") return true;
  if (key === "reflection_return" || key === "dreturn_return") return false;
  if (!key.startsWith("skill:")) return false;
  const skillKey = key.slice("skill:".length);
  return gSkill(G, skillKey)?.damage_type === "pure";
}

/** Collapse breakdown vs invincible: zero direct hit/auto/splash; keep pure skills + DoT. */
export function collapseInvincibleBreakdown(
  G: CustomGData,
  target: { invincible?: boolean },
  breakdown: DpsBreakdown,
): DpsBreakdown {
  if (!targetIsInvincible(target)) {
    return breakdown;
  }

  const keptAbilityLines = (breakdown.abilityLines ?? []).filter((line) =>
    invincibleKeepsAbilityLine(G, line.key),
  );
  const keptAbilityDps = keptAbilityLines.reduce((sum, line) => sum + line.dps, 0);
  const debuffLines = [...(breakdown.debuffLines ?? [])];
  if (!debuffLines.some((line) => line.key === "invincible")) {
    debuffLines.push(invincibleTargetDebuffLine(G));
  }

  const monsterHeal = breakdown.monsterHealPerSecond ?? 0;

  return {
    ...breakdown,
    hitDamage: 0,
    autoAttackDps: 0,
    abilityDps: keptAbilityDps,
    abilityLines: keptAbilityLines.length > 0 ? keptAbilityLines : undefined,
    splashDps: undefined,
    splashLines: undefined,
    totalDps: keptAbilityDps - monsterHeal,
    hitsToKill: null,
    debuffLines: debuffLines.length > 0 ? debuffLines : undefined,
  };
}
