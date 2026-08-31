import type { CustomGData } from "../../GDataContext";
import {
  conditionDebuffLine,
  conditionDurationMs,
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

function hitProcDebuffSchedules(
  G: CustomGData,
  conditionKeys: string[],
  playerHitFrequency: number,
): SkillUtilityDebuffSchedule[] {
  if (playerHitFrequency <= 0 || conditionKeys.length === 0) return [];
  const cooldownMs = 1000 / playerHitFrequency;
  return conditionKeys.map((key) => ({
    key,
    cooldownMs,
    durationMs: conditionDurationMs(G, key),
  }));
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
): {
  incdmgampBonus: number;
  poisonedUptime: number;
  lines: { key: string; label: string; detail: string }[];
} {
  const keys = collectMonsterOnHitPlayerConditionKeys(abilities, targetMonsterKey);
  const schedules = hitProcDebuffSchedules(G, keys, playerHitFrequency);
  const lines: { key: string; label: string; detail: string }[] = [];
  let incdmgampBonus = 0;
  let poisonedUptime = 0;

  for (const schedule of schedules) {
    if (schedule.cooldownMs <= 0 || schedule.durationMs <= 0) continue;
    const uptime = Math.min(1, schedule.durationMs / schedule.cooldownMs);
    if (uptime <= 0) continue;

    const detail = `on hit from target · ~${(uptime * 100).toFixed(0)}% uptime`;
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
