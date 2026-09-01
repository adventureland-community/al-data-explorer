import type { ItemKey } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { GConditionEntry } from "./gConditions";

/** Typed keys for G.skills / G.conditions / G.maps / G.monsters / G.items indexing. */
export type SkillKey = keyof CustomGData["skills"];
export type ConditionKey = keyof CustomGData["conditions"];
export type MapKey = keyof CustomGData["maps"];
export type MonsterKey = keyof CustomGData["monsters"];
export type GItemKey = keyof CustomGData["items"];

export type SkillEntry = CustomGData["skills"][SkillKey] & { max_targets?: number };

export function gSkill(G: CustomGData, key: string): CustomGData["skills"][SkillKey] | undefined {
  return G.skills[key as SkillKey];
}

export function gConditionEntry(G: CustomGData, key: string): GConditionEntry | undefined {
  return G.conditions?.[key as ConditionKey] as GConditionEntry | undefined;
}

export function gMonster(
  G: CustomGData,
  key: string,
): CustomGData["monsters"][MonsterKey] | undefined {
  return G.monsters[key as MonsterKey];
}

export function gMap(G: CustomGData, key: string): CustomGData["maps"][MapKey] | undefined {
  return G.maps[key as MapKey];
}

export function gItem(G: CustomGData, key: string): CustomGData["items"][GItemKey] | undefined {
  return G.items[key as GItemKey];
}

/** Re-export for call sites that already use typed-adventureland ItemKey. */
export type { ItemKey };
