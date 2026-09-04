import {
  completeAttackMitigatedDamage,
  expectedCompleteAttackMitigatedDamage,
  expectedOverCompleteAttackVariance,
  rollCompleteAttackVariance,
} from "./completeAttackDamage";
import { damageMultiplier } from "./damageMultiplier";
import type { CombatEntity } from "./types";

export type ReflectionSelfDamagePlayer = Pick<
  CombatEntity,
  "resistance" | "rpiercing" | "avoidance" | "incdmgamp"
> & { "1hp"?: boolean };

export type ReflectionSelfDamageMonster = Pick<CombatEntity, "rpiercing">;

function avoidanceFactor(player: Pick<CombatEntity, "avoidance">): number {
  const avoid = player.avoidance ?? 0;
  if (avoid <= 0) return 1;
  return 1 - Math.min(100, avoid) / 100;
}

function ampMult(player: Pick<CombatEntity, "incdmgamp">): number {
  const amp = player.incdmgamp ?? 0;
  if (!amp) return 1;
  return (100 + amp) / 100;
}

/**
 * Server: after reflection rewrite, second complete_attack vs the original attacker.
 * defense = player.resistance − monster.rpiercing − player.rpiercing (info pierce from commence).
 */
export function reflectionSelfDamageMitigationMult(
  player: ReflectionSelfDamagePlayer,
  monster: ReflectionSelfDamageMonster,
): number {
  const defense = (player.resistance ?? 0) - (monster.rpiercing ?? 0) - (player.rpiercing ?? 0);
  return damageMultiplier(defense);
}

/**
 * Expected HP loss when a magical commence reflects onto the player.
 * Rewrite ceil(commence×U[0.9,1.1]), then E[complete_attack] vs player resistance (combo 1).
 */
export function expectedOutgoingReflectionSelfDamage(
  commenceAttack: number,
  player: ReflectionSelfDamagePlayer,
  monster: ReflectionSelfDamageMonster,
): number {
  if (commenceAttack <= 0) return 0;
  if (player["1hp"]) return 1;

  const mit = reflectionSelfDamageMitigationMult(player, monster);
  const landed = expectedOverCompleteAttackVariance((rewriteVariance) => {
    const rewritten = Math.ceil(commenceAttack * rewriteVariance) || 0;
    return expectedCompleteAttackMitigatedDamage({
      preComboAttack: rewritten,
      comboMult: 1,
      mitigationMult: mit,
      forMult: 1,
      ampMult: ampMult(player),
    });
  });
  return landed * avoidanceFactor(player);
}

/**
 * Event-sim reflection self-hit: rewrite variance, then second complete_attack variance + mit.
 */
export function rollOutgoingReflectionSelfDamage(
  commenceAttack: number,
  rng: () => number,
  player: ReflectionSelfDamagePlayer,
  monster: ReflectionSelfDamageMonster,
): number {
  if (commenceAttack <= 0) return 0;
  if (player["1hp"]) return 1;

  const rewritten = Math.ceil(commenceAttack * (0.9 + rng() * 0.2)) || 0;
  const mit = reflectionSelfDamageMitigationMult(player, monster);
  const avoid = player.avoidance ?? 0;
  if (avoid > 0 && rng() * 100 < avoid) return 0;
  return completeAttackMitigatedDamage({
    preComboAttack: rewritten,
    comboMult: 1,
    variance: rollCompleteAttackVariance(rng),
    mitigationMult: mit,
    forMult: 1,
    ampMult: ampMult(player),
  });
}
