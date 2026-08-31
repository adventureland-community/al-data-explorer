import type { CustomGData } from "../../GDataContext";

/** Server target.s.invincible — all damage to target becomes 0 (complete_attack). */
export function targetIsInvincible(target: { invincible?: boolean }): boolean {
  return Boolean(target.invincible);
}

export function invincibleTargetDebuffLine(G: CustomGData): { key: string; label: string; detail: string } {
  const cond = G.conditions?.invincible;
  return {
    key: "invincible",
    label: cond?.name ?? "Invincible",
    detail:
      cond?.explanation ??
      "Cannot receive damage — auto-attacks and skills deal 0 to this target",
  };
}
