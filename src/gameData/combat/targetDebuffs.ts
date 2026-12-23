import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import { conditionIncDmgAmp } from "./gConditions";
import { estimatePoisonousBuffUptime } from "./classBuffDps";
import { collectMonsterSpawnConditionKeys } from "./monsterConditions";
import {
  collectHostileDebuffSchedules,
  collectUtilitySkillDebuffs,
} from "./hostileDebuffSchedules";
import type { CombatEntity, CombatSimOptions } from "./types";
import { gSkill, type ConditionKey, type MonsterKey } from "./gIndexTypes";
import type { SkillUtilityDebuffSchedule } from "./gConditions";

type TargetWithAmp = { incdmgamp?: number };

type TargetDebuffOptions = Pick<
  CombatSimOptions,
  | "assumeMarked"
  | "useSkillRotation"
  | "assumeConsumables"
  | "inventory"
  | "playerMp"
  | "playerAttackMpCost"
  | "mpReduction"
  | "playerLevel"
  | "mainhandWtype"
> & {
  classKey?: string;
  gear?: { [slot in SlotType]?: ItemInfo };
};

export type ModeledTargetDebuffOptions = TargetDebuffOptions & {
  targetMonsterKey?: MonsterKey;
};

function hostileDebuffScheduleOptions(
  options: ModeledTargetDebuffOptions,
  skipConditions?: Set<string>,
) {
  return {
    classKey: options.classKey!,
    playerLevel: options.playerLevel ?? 80,
    mainhandWtype: options.mainhandWtype,
    playerMp: options.playerMp,
    playerAttackMpCost: options.playerAttackMpCost,
    mpReduction: options.mpReduction,
    assumeConsumables: options.assumeConsumables,
    inventory: options.inventory,
    gear: options.gear,
    skipConditions,
  };
}

/** Apply assumed target debuffs (hunter's mark, etc.) for outgoing DPS. */
export function markedFromSkillRotation(
  options?: Pick<CombatSimOptions, "useSkillRotation"> & { classKey?: string },
): boolean {
  return Boolean(options?.useSkillRotation && options.classKey === "ranger");
}

/** Condition keys modeled as present on the target (spawn buffs, marked, rotation debuffs). */
export function collectModeledTargetConditionKeys(
  G: CustomGData,
  options?: ModeledTargetDebuffOptions,
): string[] {
  const keys = new Set<string>();

  if (options?.targetMonsterKey) {
    const monsterDef = G.monsters?.[options.targetMonsterKey];
    if (monsterDef) {
      for (const key of collectMonsterSpawnConditionKeys(G, monsterDef)) {
        keys.add(key);
      }
    }
  }

  if (options?.assumeMarked) {
    keys.add("marked");
  }

  if (options?.useSkillRotation && options.classKey) {
    const skipConditions = new Set<string>();
    if (options.assumeMarked) skipConditions.add("marked");
    const rotOpts = hostileDebuffScheduleOptions(options, skipConditions);
    for (const sched of collectHostileDebuffSchedules(G, rotOpts)) {
      keys.add(sched.key);
    }
    for (const line of collectUtilitySkillDebuffs(G, rotOpts)) {
      keys.add(line.key);
    }
    if (markedFromSkillRotation(options) && !options.assumeMarked) {
      keys.add("marked");
    }
  }

  return [...keys];
}

/** Hostile debuff skill schedules from the active rotation (stomp, curse, etc.). */
export function collectRotationDebuffSchedules(
  G: CustomGData,
  options: TargetDebuffOptions | undefined,
): SkillUtilityDebuffSchedule[] {
  if (!options?.useSkillRotation || !options.classKey) return [];
  const skipConditions = new Set<string>();
  if (options.assumeMarked) skipConditions.add("marked");
  if (markedFromSkillRotation(options)) skipConditions.add("marked");
  return collectHostileDebuffSchedules(G, hostileDebuffScheduleOptions(options, skipConditions));
}

/** Debuff line when rogue pcoat poisonous buff is active in rotation. */
export function poisonousDebuffLine(
  G: CustomGData,
  options?: TargetDebuffOptions,
): { key: string; label: string; detail: string } | null {
  const uptime = estimatePoisonousBuffUptime(G, {
    classKey: options?.classKey,
    playerLevel: options?.playerLevel,
    playerMp: options?.playerMp,
    playerAttackMpCost: options?.playerAttackMpCost,
    mpReduction: options?.mpReduction,
    assumeConsumables: options?.assumeConsumables,
    inventory: options?.inventory,
    useSkillRotation: options?.useSkillRotation,
  });
  if (uptime <= 0) return null;
  const cond = G.conditions?.poisonous;
  const skill = G.skills.pcoat;
  const durationMs = cond?.duration ?? skill?.duration ?? 5000;
  const cooldownMs = skill?.cooldown ?? 50000;
  return {
    key: "poisonous",
    label: cond?.name ?? "Poisonous",
    detail: `Attacks apply poison · ${(uptime * 100).toFixed(0)}% uptime (${(
      durationMs / 1000
    ).toFixed(0)}s / ${(cooldownMs / 1000).toFixed(0)}s, pcoat)`,
  };
}

/** Debuff lines for conditions applied by skills in the active rotation. */
export function collectSkillConditionDebuffs(
  G: CustomGData,
  skillLines: { key: string; label?: string }[] | undefined,
): { key: string; label: string; detail: string }[] {
  if (!skillLines?.length) return [];
  const out: { key: string; label: string; detail: string }[] = [];
  const seen = new Set<string>();
  for (const line of skillLines) {
    if (!line.key.startsWith("skill:")) continue;
    const skillKey = line.key.slice("skill:".length);
    const skill = gSkill(G, skillKey);
    const condKey = skill?.condition;
    if (!condKey || seen.has(condKey)) continue;
    seen.add(condKey);
    const cond = G.conditions?.[condKey as ConditionKey];
    const label = cond?.name ?? condKey;
    const explanation = cond?.explanation ?? `Applied by ${skill?.name ?? skillKey}`;
    out.push({ key: condKey, label, detail: `${explanation} (skill rotation)` });
  }
  return out;
}

/** +% damage taken from marked, curse, and other debuff conditions in rotation (uptime-weighted). */
export function targetIncDmgAmpBonus(G: CustomGData, options?: TargetDebuffOptions): number {
  let amp = 0;
  const markedAmp = conditionIncDmgAmp(G, "marked") || 10;

  if (options?.assumeMarked) {
    amp += markedAmp;
  }

  if (!options?.useSkillRotation || !options?.classKey) return amp;

  const skipConditions = new Set<string>();
  if (options?.assumeMarked) skipConditions.add("marked");

  const schedules = collectHostileDebuffSchedules(
    G,
    hostileDebuffScheduleOptions(options ?? {}, skipConditions),
  );

  const seen = new Set<string>();
  for (const sched of schedules) {
    if (seen.has(sched.key)) continue;
    seen.add(sched.key);
    const incdmg = conditionIncDmgAmp(G, sched.key);
    if (incdmg <= 0) continue;
    const uptime = Math.min(1, sched.durationMs / sched.cooldownMs);
    amp += incdmg * uptime;
  }

  return amp;
}

/** Apply assumed target debuffs (hunter's mark, curse, etc.) for outgoing DPS. */
export function withAssumedTargetDebuffs<T extends TargetWithAmp>(
  target: T,
  G: CustomGData,
  options?: TargetDebuffOptions,
): T {
  const amp = targetIncDmgAmpBonus(G, options);
  if (amp <= 0) return target;
  return { ...target, incdmgamp: (target.incdmgamp ?? 0) + amp };
}

export function collectRotationDebuffLines(
  G: CustomGData,
  source: Pick<CombatEntity, "stun" | "damage_type">,
  options: TargetDebuffOptions | undefined,
  skillLines: { key: string }[] | undefined,
  stunDebuffLine: (
    source: Pick<CombatEntity, "stun" | "damage_type">,
  ) => { key: string; label: string; detail: string } | null,
): { key: string; label: string; detail: string }[] {
  const stunLine = stunDebuffLine(source);
  const markedAmp = conditionIncDmgAmp(G, "marked") || 10;
  const markedFromRotation = markedFromSkillRotation(options) && !options?.assumeMarked;
  const huntersmarkUptime =
    markedFromRotation && options?.useSkillRotation && options.classKey
      ? collectHostileDebuffSchedules(G, {
          classKey: options.classKey,
          playerLevel: options.playerLevel ?? 80,
          mainhandWtype: options.mainhandWtype,
          playerMp: options.playerMp,
          playerAttackMpCost: options.playerAttackMpCost,
          mpReduction: options.mpReduction,
          assumeConsumables: options.assumeConsumables,
          inventory: options.inventory,
          gear: options.gear,
        }).find((s) => s.key === "marked")
      : undefined;
  const markedUptimePct = huntersmarkUptime
    ? Math.round(Math.min(1, huntersmarkUptime.durationMs / huntersmarkUptime.cooldownMs) * 100)
    : 100;
  const markedLine = options?.assumeMarked
    ? {
        key: "marked",
        label: "Marked",
        detail: `+${markedAmp}% damage taken (hunter's mark assumed)`,
      }
    : markedFromRotation
    ? {
        key: "marked",
        label: "Hunter's Mark",
        detail: `+${markedAmp}% damage taken · ~${markedUptimePct}% uptime (skill rotation)`,
      }
    : null;

  const skipConditions = new Set<string>();
  if (markedFromSkillRotation(options)) skipConditions.add("marked");

  const utilityDebuffs =
    options?.useSkillRotation && options.classKey
      ? collectUtilitySkillDebuffs(G, {
          classKey: options.classKey,
          playerLevel: options.playerLevel ?? 80,
          mainhandWtype: options.mainhandWtype,
          playerMp: options.playerMp,
          playerAttackMpCost: options.playerAttackMpCost,
          mpReduction: options.mpReduction,
          assumeConsumables: options.assumeConsumables,
          inventory: options.inventory,
          gear: options.gear,
          skipConditions,
        })
      : [];

  const poisonousLine = poisonousDebuffLine(G, options);

  return [
    ...(stunLine ? [stunLine] : []),
    ...(markedLine ? [markedLine] : []),
    ...utilityDebuffs,
    ...collectSkillConditionDebuffs(G, skillLines),
    ...(poisonousLine ? [poisonousLine] : []),
  ];
}

/** Merge debuff lines with the same condition key (utility + skill rotation overlap). */
export function dedupeDebuffLines(
  lines: { key: string; label: string; detail: string }[],
): { key: string; label: string; detail: string }[] {
  const byKey = new Map<string, { key: string; label: string; detail: string }>();
  for (const line of lines) {
    const existing = byKey.get(line.key);
    if (!existing) {
      byKey.set(line.key, line);
      continue;
    }
    if (existing.detail.includes(line.detail)) continue;
    if (line.detail.includes(existing.detail)) {
      byKey.set(line.key, line);
      continue;
    }
    byKey.set(line.key, {
      ...existing,
      detail: `${existing.detail} · ${line.detail}`,
    });
  }
  return [...byKey.values()];
}
