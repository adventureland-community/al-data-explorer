import type { CustomGData } from "../../GDataContext";
import { SERVER_INVINCIBLE_ATTACK_MULT } from "./serverCombatOverrides";

/** Server calculate_player_stats: round(attack × 0.45) while s.invincible. */
export function applyPlayerInvincibleAttackMult(attack: number): number {
  if (!(attack > 0)) return attack;
  return Math.round(attack * SERVER_INVINCIBLE_ATTACK_MULT);
}

/** Buff line when modeling player invincible (spawn / toggle). */
export function playerInvincibleBuffLine(G: CustomGData): {
  key: string;
  label: string;
  dps: number;
  detail: string;
} {
  const cond = G.conditions?.invincible as { name?: string } | undefined;
  return {
    key: "player_invincible",
    label: cond?.name ?? "Invincible",
    dps: 0,
    detail: `player attack ×${SERVER_INVINCIBLE_ATTACK_MULT} · immune to incoming hits`,
  };
}
