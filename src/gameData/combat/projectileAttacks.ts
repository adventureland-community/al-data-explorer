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
