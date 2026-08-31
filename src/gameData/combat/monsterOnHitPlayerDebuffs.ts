import type { CustomGData } from "../../GDataContext";
import {
  conditionApplyChance,
  conditionDebuffLine,
  conditionDurationMs,
  conditionDurationResistScale,
  conditionIncDmgAmp,
  playerOutgoingDebuffFromSchedules,
  type ConditionResistStats,
  type SkillUtilityDebuffSchedule,
} from "./gConditions";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";

/** G.monsters.abilities.putrid shape (server target.a.putrid). */
export type PutridAbilityDef = {
  curse?: boolean;
  poison?: boolean;
};

/**
 * Server monsters that apply putrid on proc hits when the G export omits the ability.
 * gpurplepro has putrid commented in design/data.json; live server still applies it on hit.
 */
const SERVER_PUTRID_MONSTERS: Record<string, PutridAbilityDef> = {
  gpurplepro: { curse: true, poison: true },
};

function resolvePutridDef(
  abilities?: Record<string, MonsterAbilityDef & PutridAbilityDef>,
  targetMonsterKey?: string,
): PutridAbilityDef | undefined {
  if (abilities?.putrid) return abilities.putrid;
  if (targetMonsterKey && SERVER_PUTRID_MONSTERS[targetMonsterKey]) {
    return SERVER_PUTRID_MONSTERS[targetMonsterKey];
  }
  return undefined;
}

/** Condition keys applied to the player on each proc hit vs a putrid target. */
export function collectMonsterOnHitPlayerConditionKeys(
  abilities?: Record<string, MonsterAbilityDef & PutridAbilityDef>,
  targetMonsterKey?: string,
): string[] {
  const putrid = resolvePutridDef(abilities, targetMonsterKey);
  if (!putrid) return [];
  const keys: string[] = [];
  if (putrid.poison) keys.push("poisoned");
  if (putrid.curse) keys.push("cursed");
  return keys;
}

/**
 * G.monsters.*.poisonous — server sets permanent `s.poisonous` on spawn;
 * every monster attack pushes `poisoned` onto the player (server prepare_attack).
 */
export function monsterAppliesPoisonOnAttack(
  G: CustomGData,
  monsterKey?: string,
): boolean {
  if (!monsterKey) return false;
  const def = G.monsters?.[monsterKey] as { poisonous?: boolean } | undefined;
  return Boolean(def?.poisonous);
}

function hitProcDebuffSchedules(
  G: CustomGData,
  conditionKeys: string[],
  hitFrequency: number,
): SkillUtilityDebuffSchedule[] {
  if (hitFrequency <= 0 || conditionKeys.length === 0) return [];
  const cooldownMs = 1000 / hitFrequency;
  return conditionKeys.map((key) => ({
    key,
    cooldownMs,
    durationMs: conditionDurationMs(G, key),
  }));
}

function schedulesIncomingImpact(
  G: CustomGData,
  schedules: SkillUtilityDebuffSchedule[],
  detailPrefix: string,
  targetResist?: ConditionResistStats,
): {
  incdmgampBonus: number;
  poisonedUptime: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const lines: { key: string; label: string; detail: string }[] = [];
  let incdmgampBonus = 0;
  let poisonedUptime = 0;

  for (const schedule of schedules) {
    if (schedule.cooldownMs <= 0 || schedule.durationMs <= 0) continue;
    const applyChance = conditionApplyChance(G, schedule.key, targetResist);
    if (applyChance <= 0) continue;
    const durationMs =
      schedule.durationMs * conditionDurationResistScale(G, schedule.key, targetResist);
    const uptime = Math.min(1, (durationMs / schedule.cooldownMs) * applyChance);
    if (uptime <= 0) continue;

    const detail = `${detailPrefix} · ~${(uptime * 100).toFixed(0)}% uptime`;
    const amp = conditionIncDmgAmp(G, schedule.key);
    if (amp > 0) {
      incdmgampBonus += amp * uptime;
    }
    if (schedule.key === "poisoned") {
      poisonedUptime = Math.max(poisonedUptime, uptime);
    }
    lines.push(conditionDebuffLine(G, schedule.key, detail));
  }

  return { incdmgampBonus, poisonedUptime, lines };
}

/** Player outgoing reduction from on-hit debuffs (putrid → poisoned + cursed). */
export function monsterOnHitPlayerOutgoingImpact(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  playerHitFrequency: number,
  targetMonsterKey?: string,
  targetResist?: ConditionResistStats,
): ReturnType<typeof playerOutgoingDebuffFromSchedules> {
  const keys = collectMonsterOnHitPlayerConditionKeys(abilities, targetMonsterKey);
  const schedules = hitProcDebuffSchedules(G, keys, playerHitFrequency);
  return playerOutgoingDebuffFromSchedules(
    G,
    schedules,
    (_schedule, uptime) => `on hit from target · ~${(uptime * 100).toFixed(0)}% uptime`,
    targetResist,
  );
}

/** Player incoming amplification from on-hit debuffs (cursed incdmgamp). */
export function monsterOnHitPlayerIncomingImpact(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  playerHitFrequency: number,
  targetMonsterKey?: string,
  targetResist?: ConditionResistStats,
): {
  incdmgampBonus: number;
  poisonedUptime: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const keys = collectMonsterOnHitPlayerConditionKeys(abilities, targetMonsterKey);
  const schedules = hitProcDebuffSchedules(G, keys, playerHitFrequency);
  return schedulesIncomingImpact(G, schedules, "on hit from target", targetResist);
}

/**
 * Player outgoing reduction when a poisonous monster's attacks keep the player poisoned.
 * Uptime uses monster attack frequency (server applies on each monster hit).
 */
export function monsterPoisonousAttackOutgoingImpact(
  G: CustomGData,
  monsterKey: string | undefined,
  monsterAttackFrequency: number,
  targetResist?: ConditionResistStats,
): ReturnType<typeof playerOutgoingDebuffFromSchedules> {
  if (!monsterAppliesPoisonOnAttack(G, monsterKey)) {
    return {
      frequencyMultiplier: 1,
      attackMultiplier: 1,
      skillBlockMultiplier: 1,
      lines: [],
    };
  }
  const schedules = hitProcDebuffSchedules(G, ["poisoned"], monsterAttackFrequency);
  return playerOutgoingDebuffFromSchedules(
    G,
    schedules,
    (_schedule, uptime) =>
      `poisonous monster attacks · ~${(uptime * 100).toFixed(0)}% uptime`,
    targetResist,
  );
}

/** Incoming potion/heal efficacy from poisonous monster attacks → poisoned. */
export function monsterPoisonousAttackIncomingImpact(
  G: CustomGData,
  monsterKey: string | undefined,
  monsterAttackFrequency: number,
  targetResist?: ConditionResistStats,
): {
  incdmgampBonus: number;
  poisonedUptime: number;
  lines: { key: string; label: string; detail: string }[];
} {
  if (!monsterAppliesPoisonOnAttack(G, monsterKey)) {
    return { incdmgampBonus: 0, poisonedUptime: 0, lines: [] };
  }
  const schedules = hitProcDebuffSchedules(G, ["poisoned"], monsterAttackFrequency);
  return schedulesIncomingImpact(
    G,
    schedules,
    "poisonous monster attacks",
    targetResist,
  );
}
