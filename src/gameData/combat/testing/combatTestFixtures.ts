import { readFileSync } from "fs";
import { join } from "path";
import type { MonsterKey } from "typed-adventureland";

import type { CustomGData } from "../../../GDataContext";
import type { LoadoutClassDef } from "../../loadoutStats";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";
import {
  monsterToCombatEntityFromG,
  type MonsterSpawnDef,
} from "../monsterConditions";
import { monsterToCombatEntity } from "../resolveCombatStats";
import type { CombatEntity } from "../types";

/** High HP so on-hit burn/condition procs are not suppressed by lethal-hit guard. */
export const DEFAULT_COMBAT_TEST_HP = 50_000;

let cachedCombatTestG: CustomGData | undefined;

/** Typed G export for combat unit tests (public/data.json). */
export function loadCombatTestG(): CustomGData {
  if (!cachedCombatTestG) {
    cachedCombatTestG = JSON.parse(
      readFileSync(join(process.cwd(), "public/data.json"), "utf8"),
    ) as CustomGData;
  }
  return cachedCombatTestG;
}

/** Loadout class def with stats/lstats from G.classes. */
export function combatTestClass(G: CustomGData, classKey: string): LoadoutClassDef {
  const def = G.classes[classKey as keyof typeof G.classes];
  return { className: classKey, ...(def as object) } as LoadoutClassDef;
}

type MonsterDefWithAbilities = MonsterSpawnDef & {
  abilities?: Record<string, MonsterAbilityDef>;
};

/** Raw G.monsters entry for a type key. */
export function combatTestMonsterDef(
  G: CustomGData,
  monsterKey: string,
): MonsterDefWithAbilities {
  return G.monsters[monsterKey as MonsterKey] as MonsterDefWithAbilities;
}

export function combatTestMonsterAbilities(
  G: CustomGData,
  monsterKey: string,
): Record<string, MonsterAbilityDef> | undefined {
  return combatTestMonsterDef(G, monsterKey).abilities;
}

/** Combat entity with spawn G.conditions applied (fullguard, etc.). */
export function combatTestMonsterEntity(
  G: CustomGData,
  monsterKey: string,
): CombatEntity & { "1hp"?: boolean } {
  return monsterToCombatEntityFromG(G, combatTestMonsterDef(G, monsterKey));
}

/** Combat entity without spawn condition overlay (legacy tests). */
export function combatTestMonsterEntityPlain(
  G: CustomGData,
  monsterKey: string,
): CombatEntity & { "1hp"?: boolean } {
  return monsterToCombatEntity(combatTestMonsterDef(G, monsterKey));
}

/** Target entity with enough HP for non-lethal proc formulation tests. */
export function tankyTarget<T extends object>(
  entity: T,
  hp = DEFAULT_COMBAT_TEST_HP,
): T & { hp: number } {
  return { ...entity, hp };
}

/** Player combat entity with enough HP for incoming/outgoing proc tests. */
export function tankyPlayer<T extends { hp?: number }>(
  player: T,
  hp = DEFAULT_COMBAT_TEST_HP,
): T {
  return { ...player, hp };
}
