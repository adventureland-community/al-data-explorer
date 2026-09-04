import { GItem, ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { getItemClassList } from "../itemMeta";
import { resolveItemInstanceStats } from "../itemProperties";
import { applyItemStats, type PlayerStatBucket } from "./applyItemStats";
import { elixirWithdrawalKey } from "./potionsAndElixirs";
import type { ConditionKey, MonsterKey } from "./gIndexTypes";

/** Apply G.conditions stat modifiers (withdrawal, etc.) before derived stat formulas. */
export function applyPlayerConditionStats(
  stats: PlayerStatBucket,
  G: CustomGData,
  conditionKeys: string[],
): void {
  for (const key of conditionKeys) {
    const cond = G.conditions?.[key as ConditionKey] as unknown as
      | Partial<Record<string, number>>
      | undefined;
    if (!cond) continue;
    applyItemStats(stats, cond);
  }
}

/**
 * Gear auras (G.items.*.aura) assumed self-applied at full uptime for solo DPS.
 * Server aura_loop sets player.s[aura][G.conditions[aura].attr0] = item.attr0, then
 * calculate_player_stats apply_stats(player, player.s[aura]).
 */
export function applyGearAuraConditionStats(
  stats: PlayerStatBucket,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  classKey?: string,
): void {
  for (const itemInfo of Object.values(gear)) {
    if (!itemInfo) continue;
    const gItem = G.items[itemInfo.name] as (GItem & { aura?: string }) | undefined;
    if (!gItem?.aura) continue;

    const allowed = getItemClassList(gItem);
    if (allowed.length > 0 && classKey && !allowed.includes(classKey)) continue;

    const condKey = gItem.aura;
    const cond = G.conditions?.[condKey as ConditionKey] as unknown as
      | (Partial<Record<string, number | string>> & { attr0?: string })
      | undefined;
    if (!cond) continue;

    const prop = resolveItemInstanceStats({
      def: gItem,
      itemInfo,
      G,
      classKey,
    }) as Partial<Record<string, number>>;

    const attrStat = cond.attr0;
    if (typeof attrStat === "string" && typeof prop.attr0 === "number" && prop.attr0 !== 0) {
      applyItemStats(stats, { [attrStat]: prop.attr0 });
    }
    // Static numeric fields on the condition def (server also apply_stats(player, prop)).
    applyPlayerConditionStats(stats, G, [condKey]);
  }
}

/**
 * Server issue_monster_award: `player.s[monster.rbuff] = { ms: G.conditions[rbuff].duration }`.
 * Returns the condition key when G defines both the monster rbuff and the condition.
 */
export function resolveMonsterRbuffConditionKey(
  G: CustomGData,
  monsterKey?: string,
): string | null {
  if (!monsterKey) return null;
  const rbuff = (G.monsters?.[monsterKey as MonsterKey] as { rbuff?: string } | undefined)?.rbuff;
  if (!rbuff || !G.conditions?.[rbuff as ConditionKey]) return null;
  return rbuff;
}

export function resolvePlayerConditionKeys(
  G: CustomGData,
  gear: { elixir?: ItemInfo },
  assumeWithdrawal?: boolean,
  extras?: {
    /** When true (default), include G.monsters[target].rbuff if present. */
    assumeMonsterRbuff?: boolean;
    targetMonsterKey?: string;
    /** Warrior Hard Shell active (server player.s.hardshell → speed clamp + armor). */
    assumeHardshell?: boolean;
    /** Mage Reflective Shield active (server player.s.reflection → +reflection, cap 50). */
    assumeReflection?: boolean;
  },
): string[] {
  const keys: string[] = [];
  if (assumeWithdrawal) {
    keys.push(elixirWithdrawalKey(G, gear.elixir?.name) ?? "withdrawal");
  }
  if (extras?.assumeHardshell && G.conditions?.hardshell) {
    keys.push("hardshell");
  }
  if (extras?.assumeReflection && G.conditions?.reflection) {
    keys.push("reflection");
  }
  const assumeRbuff = extras?.assumeMonsterRbuff !== false;
  if (assumeRbuff && extras?.targetMonsterKey) {
    const rbuff = resolveMonsterRbuffConditionKey(G, extras.targetMonsterKey);
    if (rbuff) keys.push(rbuff);
  }
  return keys;
}
