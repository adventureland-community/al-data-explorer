import type { CustomGData } from "../../GDataContext";
import {
  conditionApplyChance,
  conditionDebuffLine,
  conditionDurationMs,
  conditionDurationResistScale,
  conditionFrequencyMultiplier,
  conditionIncDmgAmp,
  conditionOutputFactor,
  playerOutgoingDebuffFromSchedules,
  type ConditionResistStats,
  type SkillUtilityDebuffSchedule,
} from "./gConditions";
import type { MonsterAbilityDef } from "./monsterAbilityIncoming";
import { mergeMonsterAbilities } from "./serverCombatOverrides";
import type { MonsterKey } from "./gIndexTypes";

/** G.monsters.abilities.putrid shape (server target.a.putrid). */
export type PutridAbilityDef = {
  curse?: boolean;
  poison?: boolean;
};

/**
 * Server monsters that apply putrid on proc hits when the G export omits the ability.
 * gpurplepro has putrid commented in design/data.json; live server still applies it on hit.
 */
function resolvePutridDef(
  abilities?: Record<string, MonsterAbilityDef & PutridAbilityDef>,
): PutridAbilityDef | undefined {
  return abilities?.putrid;
}

/** Condition keys applied to the player on each proc hit vs a putrid target. */
export function collectMonsterOnHitPlayerConditionKeys(
  abilities?: Record<string, MonsterAbilityDef & PutridAbilityDef>,
): string[] {
  if (!resolvePutridDef(abilities)) return [];
  // Server complete_attack: always both conditions when target.a.putrid exists (ignores G flags).
  return ["poisoned", "cursed"];
}

/**
 * G.monsters.*.poisonous — server sets permanent `s.poisonous` on spawn;
 * every monster attack pushes `poisoned` onto the player (server prepare_attack).
 */
export function monsterAppliesPoisonOnAttack(G: CustomGData, monsterKey?: string): boolean {
  if (!monsterKey) return false;
  const def = G.monsters?.[monsterKey as MonsterKey] as { poisonous?: boolean } | undefined;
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

export type PutridOnHitState = {
  conditionKeys: string[];
  poisonedUntil: number;
  cursedUntil: number;
};

/** Event-sim state for target.a.putrid on proc hits (complete_attack). */
export function createPutridOnHitState(
  targetMonsterKey: string | undefined,
  abilities?: Record<string, MonsterAbilityDef & PutridAbilityDef>,
): PutridOnHitState | null {
  const merged = mergeMonsterAbilities(targetMonsterKey, abilities);
  const keys = collectMonsterOnHitPlayerConditionKeys(merged);
  if (keys.length === 0) return null;
  return { conditionKeys: keys, poisonedUntil: 0, cursedUntil: 0 };
}

/** Server: info.procs && target.a.putrid → poisoned + cursed on attacker. */
export function applyPutridOnProcHit(
  G: CustomGData,
  state: PutridOnHitState,
  t: number,
  debuffProcCounts?: Record<string, number>,
  targetResist?: ConditionResistStats,
  rng: () => number = Math.random,
): void {
  // Cursed has no defense — always lands. Poisoned rolls pnresistance then duration scales.
  const curseMs =
    conditionDurationMs(G, "cursed") * conditionDurationResistScale(G, "cursed", targetResist);
  state.cursedUntil = Math.max(state.cursedUntil, t + curseMs);
  if (debuffProcCounts) {
    debuffProcCounts.cursed = (debuffProcCounts.cursed ?? 0) + 1;
  }

  const landChance = conditionApplyChance(G, "poisoned", targetResist);
  if (landChance <= 0 || rng() >= landChance) return;
  const poisonMs =
    conditionDurationMs(G, "poisoned") * conditionDurationResistScale(G, "poisoned", targetResist);
  if (poisonMs <= 0) return;
  state.poisonedUntil = Math.max(state.poisonedUntil, t + poisonMs);
  if (debuffProcCounts) {
    debuffProcCounts.poisoned = (debuffProcCounts.poisoned ?? 0) + 1;
  }
}

export type PoisonousAttackState = {
  poisonedUntil: number;
};

/** Event-sim state for G.monsters.*.poisonous auto-attacks → player poisoned. */
export function createPoisonousAttackState(
  G: CustomGData,
  monsterKey: string | undefined,
): PoisonousAttackState | null {
  if (!monsterAppliesPoisonOnAttack(G, monsterKey)) return null;
  return { poisonedUntil: 0 };
}

/** Server prepare_attack: poisonous monster hits refresh player poisoned. */
export function applyPoisonousMonsterHit(
  G: CustomGData,
  state: PoisonousAttackState,
  t: number,
  hitCounts?: Record<string, number>,
  targetResist?: ConditionResistStats,
  rng: () => number = Math.random,
): void {
  const landChance = conditionApplyChance(G, "poisoned", targetResist);
  if (landChance <= 0 || rng() >= landChance) return;
  const poisonMs =
    conditionDurationMs(G, "poisoned") * conditionDurationResistScale(G, "poisoned", targetResist);
  if (poisonMs <= 0) return;
  state.poisonedUntil = Math.max(state.poisonedUntil, t + poisonMs);
  if (hitCounts) {
    hitCounts.poisoned = (hitCounts.poisoned ?? 0) + 1;
  }
}

export function poisonousAttackOutgoingMultipliersAt(
  G: CustomGData,
  state: PoisonousAttackState | null,
  t: number,
): { frequencyMultiplier: number; attackMultiplier: number } {
  if (!state || t >= state.poisonedUntil) {
    return { frequencyMultiplier: 1, attackMultiplier: 1 };
  }
  return {
    frequencyMultiplier: conditionFrequencyMultiplier(G, "poisoned"),
    attackMultiplier: 1,
  };
}

export function putridOutgoingMultipliersAt(
  G: CustomGData,
  state: PutridOnHitState | null,
  t: number,
): { frequencyMultiplier: number; attackMultiplier: number } {
  if (!state) {
    return { frequencyMultiplier: 1, attackMultiplier: 1 };
  }
  let frequencyMultiplier = 1;
  let attackMultiplier = 1;
  if (t < state.poisonedUntil) {
    frequencyMultiplier *= conditionFrequencyMultiplier(G, "poisoned");
  }
  if (t < state.cursedUntil) {
    attackMultiplier *= conditionOutputFactor(G, "cursed");
  }
  return { frequencyMultiplier, attackMultiplier };
}

/** Player outgoing reduction from on-hit debuffs (putrid → poisoned + cursed). */
export function monsterOnHitPlayerOutgoingImpact(
  G: CustomGData,
  abilities: Record<string, MonsterAbilityDef> | undefined,
  playerHitFrequency: number,
  targetMonsterKey?: string,
  targetResist?: ConditionResistStats,
): ReturnType<typeof playerOutgoingDebuffFromSchedules> {
  const merged = mergeMonsterAbilities(targetMonsterKey, abilities);
  const keys = collectMonsterOnHitPlayerConditionKeys(merged);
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
  const merged = mergeMonsterAbilities(targetMonsterKey, abilities);
  const keys = collectMonsterOnHitPlayerConditionKeys(merged);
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
    (_schedule, uptime) => `poisonous monster attacks · ~${(uptime * 100).toFixed(0)}% uptime`,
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
  return schedulesIncomingImpact(G, schedules, "poisonous monster attacks", targetResist);
}
