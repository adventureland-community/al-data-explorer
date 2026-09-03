import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { expectedOverCompleteAttackVariance } from "./completeAttackDamage";
import { damageMultiplier } from "./damageMultiplier";
import { SERVER_HEAL_MULTIPLIER, serverConditionDef } from "./serverCombatOverrides";
import type { CombatEntity } from "./types";

export { SERVER_HEAL_MULTIPLIER };

/**
 * Server complete_attack: `target.type == "ghost"` (monster key).
 * G.monsters.ghost is the only live ghost type.
 */
export function isGhostMonsterTarget(G: CustomGData, monsterKey: string | undefined): boolean {
  if (!monsterKey) return false;
  if (monsterKey === "ghost") return true;
  const def = G.monsters[monsterKey as keyof CustomGData["monsters"]] as
    | { type?: string }
    | undefined;
  return def?.type === "ghost";
}

/** Ability-line for first heal vs ghost (server-only `healed` condition). */
export function ghostFirstHealLine(): {
  key: string;
  label: string;
  dps: number;
  detail: string;
} {
  const cond = serverConditionDef("healed");
  return {
    key: "healed",
    label: cond?.name ?? "Healed",
    dps: 0,
    detail: cond?.explanation ?? "First heal on a ghost drops essenceoflife (complete_attack).",
  };
}

/**
 * Mainhand forces heal attacks: G.items.*.damage_type === "heal" (cupid)
 * or server hardcodes cupid by name.
 */
export function isHealAttackWeapon(
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
): boolean {
  const main = gear.mainhand;
  if (!main) return false;
  if (main.name === "cupid") return true;
  return G.items[main.name]?.damage_type === "heal";
}

/**
 * Expected heal amount per hit (positive HP restored).
 * Server: ceil(0.6 * attack * variance * damage_multiplier((armor - apierce) / 2)),
 * then ×0.25 when target.s.poisoned (G.conditions.poisoned.healm).
 * Self-target (`target === attacker`) nulls defense/pierce → damage_multiplier(0).
 */
export function estimateHealHitAmount(
  source: Pick<CombatEntity, "attack" | "apiercing">,
  target: Pick<CombatEntity, "armor">,
  options?: { targetPoisoned?: boolean; healm?: number; selfTarget?: boolean },
): number {
  const defense = options?.selfTarget ? 0 : (target.armor ?? 0) - (source.apiercing ?? 0);
  const mult = damageMultiplier(defense / 2);
  const preVariance = SERVER_HEAL_MULTIPLIER * source.attack * mult;
  let heal = expectedOverCompleteAttackVariance((variance) => Math.ceil(preVariance * variance));
  if (options?.targetPoisoned) {
    const healm = options.healm ?? 0.25;
    heal = Math.round(heal * healm);
  }
  return Math.max(0, heal);
}
