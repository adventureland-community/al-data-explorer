import type { CustomGData } from "../../GDataContext";

/** Typed keys for G.skills / G.conditions / G.maps / G.monsters indexing. */
export type SkillKey = keyof CustomGData["skills"];
export type ConditionKey = keyof CustomGData["conditions"];
export type MapKey = keyof CustomGData["maps"];
export type MonsterKey = keyof CustomGData["monsters"];

export type SkillEntry = CustomGData["skills"][SkillKey] & { max_targets?: number };
