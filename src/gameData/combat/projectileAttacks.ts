import type { ClassKey } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { gItem, gMonster, gSkill } from "./gIndexTypes";

export type ProjectileGear = { mainhand?: { name?: string } | null };

export type ProjectileLoadoutContext = {
  classKey?: string;
  gear?: ProjectileGear;
  konamiSkin?: boolean;
  assumeFieldgenDampening?: boolean;
};

export type EscapistContext = ProjectileLoadoutContext & {
  targetMonsterKey?: string;
};

/**
 * Mirror server commence_attack projectile resolution for player attackers.
 * @see adventureland_mongodb node/server.js PROJECTILE LOGIC
 */
export function resolvePlayerProjectileKey(
  G: CustomGData,
  args: ProjectileLoadoutContext & { atype?: string; attackerProjectile?: string },
): string | undefined {
  let projectile: string | null = null;
  if (args.classKey) {
    const classProjectile = (
      G.classes?.[args.classKey as ClassKey] as { projectile?: string } | undefined
    )?.projectile;
    if (classProjectile) projectile = classProjectile;
  }
  if (args.attackerProjectile) projectile = args.attackerProjectile;
  const mh = args.gear?.mainhand?.name;
  if (mh) {
    const itemProjectile = gItem(G, mh)?.projectile;
    if (itemProjectile) projectile = itemProjectile;
  }
  if (args.konamiSkin) projectile = "stone_k";
  const atype: string = args.atype ?? "attack";
  const skill = gSkill(G, atype);
  const isAttackAtype = atype === "attack";
  const isHealAtype = atype === "heal";
  if ((!isAttackAtype || !projectile || isHealAtype) && skill?.projectile) {
    projectile = skill.projectile;
  }
  return projectile ?? undefined;
}

export function playerAttackUsesProjectile(
  G: CustomGData,
  ctx: ProjectileLoadoutContext = {},
): boolean {
  return Boolean(resolvePlayerProjectileKey(G, { ...ctx, atype: "attack" }));
}

export function targetIsEscapist(G: CustomGData, targetMonsterKey?: string): boolean {
  if (!targetMonsterKey) return false;
  return Boolean(gMonster(G, targetMonsterKey)?.escapist);
}

/** Monsters with warpstomp — fieldgen0 dampening skips the stomp (server). */
export function targetHasWarpstomp(G: CustomGData, targetMonsterKey?: string): boolean {
  if (!targetMonsterKey) return false;
  const abilities = gMonster(G, targetMonsterKey)?.abilities as { warpstomp?: unknown } | undefined;
  return Boolean(abilities?.warpstomp);
}

/** Show fieldgen dampening toggle when escapist port or warpstomp can be suppressed. */
export function targetShowsFieldgenDampening(G: CustomGData, targetMonsterKey?: string): boolean {
  return targetIsEscapist(G, targetMonsterKey) || targetHasWarpstomp(G, targetMonsterKey);
}

/** Server port_monster self-magiport duration when monster ports itself. */
export const ESCAPIST_MAGIPORT_MS = 80;

/** Server complete_attack avoid threshold (px) when target moved from aim point. */
export const PROJECTILE_AVOID_DISTANCE = 72;

/**
 * Server complete_attack distance avoid when target moved from action aim point.
 * Stationary single-target sim assumes 0 movement (always false).
 * @see adventureland_mongodb node/server.js complete_attack
 */
export function projectileDistanceWouldAvoid(
  distanceFromAimPoint: number,
  options?: { heal?: boolean },
): boolean {
  const threshold = PROJECTILE_AVOID_DISTANCE * (options?.heal ? 1.5 : 1);
  return distanceFromAimPoint > threshold;
}

/**
 * Server: escapist port runs on projectile commence when def.projectile is set.
 * @see adventureland_mongodb node/server.js commence_attack
 */
export function attackUsesEscapistPort(
  G: CustomGData,
  ctx: EscapistContext,
  atype = "attack",
): boolean {
  if (ctx.assumeFieldgenDampening) return false;
  if (!targetIsEscapist(G, ctx.targetMonsterKey)) return false;
  return Boolean(resolvePlayerProjectileKey(G, { ...ctx, atype }));
}

/**
 * Server: port_monster increments target.m at commence; complete_attack avoids when target.m != action.m.
 * @see adventureland_mongodb node/server.js complete_attack
 */
export function escapistProjectileCommenceAvoids(
  G: CustomGData,
  ctx: EscapistContext,
  atype = "attack",
): boolean {
  return attackUsesEscapistPort(G, ctx, atype);
}

/** Land multiplier for a projectile hit vs escapist (0 = avoided, 1 = full damage). */
export function escapistProjectileLandMultiplier(
  G: CustomGData,
  ctx: EscapistContext,
  atype = "attack",
): number {
  return escapistProjectileCommenceAvoids(G, ctx, atype) ? 0 : 1;
}

export function projectileTravelMs(
  G: CustomGData,
  projectileKey: string | undefined,
  distance: number,
): number {
  if (!projectileKey) return 0;
  const def = G.projectiles?.[projectileKey as keyof typeof G.projectiles] as
    | { speed?: number; instant?: boolean }
    | undefined;
  if (!def || def.instant || !def.speed) return 0;
  return Math.floor((1000 * distance) / def.speed);
}
