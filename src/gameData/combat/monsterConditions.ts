import type { CustomGData } from "../../GDataContext";
import { applyPlayerConditionStats } from "./playerConditions";
import type { PlayerStatBucket } from "./applyItemStats";
import { conditionDebuffLine } from "./gConditions";
import { monsterToCombatEntity } from "./resolveCombatStats";
import type { CombatEntity } from "./types";
import type { ConditionKey, MapKey } from "./gIndexTypes";

export type MonsterSpawnDef = {
  attack?: number;
  frequency?: number;
  damage_type?: string;
  armor?: number;
  resistance?: number;
  hp?: number;
  for?: number;
  evasion?: number;
  firesistance?: number;
  pnresistance?: number;
  fzresistance?: number;
  phresistance?: number;
  stresistance?: number;
  reflection?: number;
  dreturn?: number;
  apiercing?: number;
  rpiercing?: number;
  crit?: number;
  critdamage?: number;
  avoidance?: number;
  miss?: number;
  lifesteal?: number;
  manasteal?: number;
  range?: number;
  "1hp"?: boolean;
  immune?: boolean;
  s?: Record<string, unknown>;
};

/** G.monsters.*.s keys that map to G.conditions (fullguard, fullguardx, etc.). */
export function collectMonsterSpawnConditionKeys(
  G: CustomGData,
  monsterDef: MonsterSpawnDef,
): string[] {
  if (!monsterDef.s) return [];
  return Object.keys(monsterDef.s).filter((key) => Boolean(G.conditions?.[key as ConditionKey]));
}

function mergeConditionStatsOntoEntity(
  entity: CombatEntity,
  bucket: PlayerStatBucket,
): CombatEntity {
  return {
    ...entity,
    armor: bucket.armor ?? entity.armor,
    resistance: bucket.resistance ?? entity.resistance,
    avoidance: bucket.avoidance ?? entity.avoidance,
    evasion: bucket.evasion ?? entity.evasion,
    attack: entity.attack + (bucket.a_attack ?? 0),
    frequency: bucket.frequency ?? entity.frequency,
    reflection: bucket.reflection ?? entity.reflection,
    dreturn: bucket.dreturn ?? entity.dreturn,
    incdmgamp: bucket.incdmgamp ?? entity.incdmgamp,
  };
}

/** Build combat entity from G monster def, applying spawn-time G.conditions from monster.s. */
export function monsterToCombatEntityFromG(
  G: CustomGData,
  monsterDef: MonsterSpawnDef,
  options?: { level?: number; mapKey?: string; grow?: boolean },
): CombatEntity & { "1hp"?: boolean } {
  const grow =
    options?.grow ??
    Boolean(
      options?.mapKey &&
        (G.maps?.[options.mapKey as MapKey] as { grow?: boolean } | undefined)?.grow,
    );
  const entity = monsterToCombatEntity(monsterDef, {
    level: options?.level ?? 1,
    grow,
  });
  const keys = collectMonsterSpawnConditionKeys(G, monsterDef);
  if (keys.length === 0) return entity;

  const bucket = { ...entity, a_attack: 0 } as unknown as PlayerStatBucket;
  applyPlayerConditionStats(bucket, G, keys);
  const merged = mergeConditionStatsOntoEntity(entity, bucket);
  if (keys.includes("invincible")) {
    return { ...merged, invincible: true };
  }
  return merged;
}

export function monsterSpawnConditionLines(
  G: CustomGData,
  monsterDef: MonsterSpawnDef,
): { key: string; label: string; detail: string }[] {
  return collectMonsterSpawnConditionKeys(G, monsterDef).map((key) =>
    conditionDebuffLine(G, key, "spawn condition on target"),
  );
}
