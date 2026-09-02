import type { MonsterKey } from "typed-adventureland";

import type { CombatSimOptions } from "./types";

/** Server: konami tskin blocks all hostile skills except plain attack. */
export function konamiBlocksSkills(options?: Pick<CombatSimOptions, "konamiSkin">): boolean {
  return Boolean(options?.konamiSkin);
}

/** Server complete_attack: konami zeros damage unless target.type === p.target_lock. */
export function konamiDamageAllowed(
  options?: Pick<CombatSimOptions, "konamiSkin" | "konamiTargetLock">,
  targetMonsterKey?: MonsterKey,
): boolean {
  if (!options?.konamiSkin) return true;
  if (!options.konamiTargetLock || !targetMonsterKey) return false;
  return options.konamiTargetLock === targetMonsterKey;
}

export function effectiveUseSkillRotation(
  options?: Pick<CombatSimOptions, "useSkillRotation" | "konamiSkin"> & { classKey?: string },
): boolean {
  return Boolean(options?.useSkillRotation && options.classKey && !konamiBlocksSkills(options));
}

export function konamiOverlayLine(
  options?: Pick<CombatSimOptions, "konamiSkin" | "konamiTargetLock">,
  targetMonsterKey?: MonsterKey,
): { key: string; label: string; dps: number; detail: string } | null {
  if (!options?.konamiSkin) return null;
  const locked = !konamiDamageAllowed(options, targetMonsterKey);
  const lock = options.konamiTargetLock ?? "unset";
  return {
    key: "konami",
    label: "Konami skin",
    dps: 0,
    detail: locked
      ? `Auto-attack only · damage blocked (target lock: ${lock})`
      : `Auto-attack only · hostile skills blocked (target lock: ${lock})`,
  };
}

/** Server complete_attack: konami zeros dealt damage when target lock mismatches. */
export function applyKonamiDamageGate(damage: number, konamiLocked: boolean): number {
  return konamiLocked ? 0 : damage;
}
