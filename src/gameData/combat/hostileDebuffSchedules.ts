import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  conditionAffectsIncomingDps,
  gearAbilityFrozenUptime,
  type ConditionResistStats,
} from "./gConditions";
import type { MapProcMultipliers } from "./mapProcMultipliers";
import type { GearAbility } from "./estimateAbilityDps";
import { resolveSkillCastMpCost } from "./skillMpCost";
import {
  skillConsumeRequirementsMet,
  skillSlotRequirementsMet,
  skillWtypeMatches,
} from "./skillRequirements";
import { resolveSkillDebuffCondition } from "./skillDebuffCondition";
import { type ConditionKey, type SkillEntry } from "./gIndexTypes";

export function listClassSkills(
  G: CustomGData,
  classKey: string,
  playerLevel: number,
): [string, SkillEntry][] {
  return Object.entries(G.skills).filter(
    ([, skill]) =>
      skill.type === "skill" &&
      (skill.class as readonly string[] | undefined)?.includes(classKey) &&
      skill.hostile &&
      (skill.level == null || skill.level <= playerLevel),
  ) as [string, SkillEntry][];
}

/** Skills that only apply conditions (stomp, entangle, heartwood tangle) — no direct damage. */
export function isUtilityOnlySkill(key: string, skill: SkillEntry): boolean {
  if (!skill.cooldown) return false;
  if (skill.damage && skill.damage > 0) return false;
  if (skill.ratio) return false;
  if (skill.damage_multiplier) return false;
  if (key === "cleave" || key === "shadowstrike") return false;
  if (skill.share === "attack" || skill.share === "quickpunch") return false;
  if (skill.multi || skill.max_targets) return false;
  if (!skill.hostile) return false;
  // G.skills.tangle omits condition; server still applies tangled.
  if (!skill.condition && key !== "tangle") return false;
  return true;
}

type UtilitySkillEligibility = {
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost: number;
  mpReduction: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  skipConditions?: Set<string>;
  gear?: { [slot in SlotType]?: ItemInfo };
};

export function* iterEligibleUtilitySkills(
  G: CustomGData,
  classKey: string,
  playerLevel: number,
  ctx: UtilitySkillEligibility,
): Generator<{ key: string; skill: SkillEntry; castMp: number; condKey: string }> {
  const classSkills = listClassSkills(G, classKey, playerLevel);
  const seen = new Set<string>();

  for (const [key, skill] of classSkills) {
    if (!isUtilityOnlySkill(key, skill)) continue;
    if (skill.monsters === false) continue;
    if (skill.target === "player" && skill.monsters !== true) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, ctx.mainhandWtype)) continue;
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables: ctx.assumeConsumables,
        inventory: ctx.inventory,
      })
    ) {
      continue;
    }
    const castMp = resolveSkillCastMpCost(key, skill, ctx.playerAttackMpCost, ctx.mpReduction);
    if (castMp > 0 && ctx.playerMp != null && castMp > ctx.playerMp) continue;

    const resolved = resolveSkillDebuffCondition(G, key, skill);
    if (!resolved) continue;
    if (seen.has(resolved.conditionKey) || ctx.skipConditions?.has(resolved.conditionKey)) continue;
    const cond = G.conditions?.[resolved.conditionKey as ConditionKey];
    if (cond?.buff) continue;
    seen.add(resolved.conditionKey);

    yield { key, skill, castMp, condKey: resolved.conditionKey };
  }

  // Classless slot skills (heartwood tangle).
  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (!isUtilityOnlySkill(key, skill)) continue;
    if (skill.class && skill.class.length > 0) continue;
    if (skill.monsters === false) continue;
    if (skill.target === "player" && skill.monsters !== true) continue;
    if (!skillSlotRequirementsMet(skill, ctx.gear)) continue;
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables: ctx.assumeConsumables,
        inventory: ctx.inventory,
      })
    ) {
      continue;
    }
    const castMp = resolveSkillCastMpCost(key, skill, ctx.playerAttackMpCost, ctx.mpReduction);
    if (castMp > 0 && ctx.playerMp != null && castMp > ctx.playerMp) continue;

    const resolved = resolveSkillDebuffCondition(G, key, skill);
    if (!resolved) continue;
    if (seen.has(resolved.conditionKey) || ctx.skipConditions?.has(resolved.conditionKey)) continue;
    const cond = G.conditions?.[resolved.conditionKey as ConditionKey];
    if (cond?.buff) continue;
    seen.add(resolved.conditionKey);

    yield { key, skill, castMp, condKey: resolved.conditionKey };
  }
}

/** Hostile skills that apply a debuff condition (huntersmark, curse, stomp, entangle, tangle). */
export function isHostileConditionSkill(skillKey: string, skill: SkillEntry): boolean {
  if (!skill.cooldown) return false;
  if (!skill.hostile) return false;
  if (skill.monsters === false) return false;
  if (skill.target === "player" && skill.monsters !== true) return false;
  if (skill.condition) return true;
  return skillKey === "tangle";
}

/**
 * Classless merchant_use skills that hit monsters and apply a condition
 * (e.g. snowball → frozen). Server treats these like hostile projectile skills.
 */
export function isMerchantUseConditionSkill(skill: SkillEntry): boolean {
  if (!skill.condition || !skill.cooldown) return false;
  if (!skill.merchant_use) return false;
  if (skill.class && skill.class.length > 0) return false;
  if (skill.monsters === false) return false;
  if (skill.target === "player" && skill.monsters !== true) return false;
  if (!((skill.damage ?? 0) > 0 || skill.damage_multiplier)) return false;
  return true;
}

export type HostileConditionSkillOptions = {
  classKey: string;
  playerLevel: number;
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  skipConditions?: Set<string>;
  gear?: { [slot in SlotType]?: ItemInfo };
};

function tryPushConditionSchedule(
  G: CustomGData,
  key: string,
  skill: SkillEntry,
  options: {
    playerMp?: number;
    playerAttackMpCost: number;
    mpReduction: number;
    assumeConsumables?: boolean;
    inventory?: string[];
    skipConditions?: Set<string>;
    seen: Set<string>;
    schedules: { key: string; cooldownMs: number; durationMs: number }[];
  },
): void {
  if (
    !skillConsumeRequirementsMet(skill, {
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
    })
  ) {
    return;
  }

  const castMp = resolveSkillCastMpCost(
    key,
    skill,
    options.playerAttackMpCost,
    options.mpReduction,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) return;

  const resolved = resolveSkillDebuffCondition(G, key, skill);
  if (!resolved) return;
  if (
    options.seen.has(resolved.conditionKey) ||
    options.skipConditions?.has(resolved.conditionKey)
  ) {
    return;
  }
  const cond = G.conditions?.[resolved.conditionKey as ConditionKey];
  if (cond?.buff) return;
  options.seen.add(resolved.conditionKey);

  const cooldownMs = skill.cooldown ?? 0;
  if (cooldownMs <= 0 || resolved.durationMs <= 0) return;
  options.schedules.push({
    key: resolved.conditionKey,
    cooldownMs,
    durationMs: resolved.durationMs,
  });
}

/** Cooldown/duration for hostile debuff skills in rotation (incdmgamp, incoming output, etc.). */
export function collectHostileDebuffSchedules(
  G: CustomGData,
  options: HostileConditionSkillOptions,
): { key: string; cooldownMs: number; durationMs: number }[] {
  const {
    classKey,
    playerLevel,
    mainhandWtype,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    assumeConsumables,
    inventory,
    skipConditions,
    gear,
  } = options;
  const classSkills = listClassSkills(G, classKey, playerLevel);
  const schedules: { key: string; cooldownMs: number; durationMs: number }[] = [];
  const seen = new Set<string>();
  const pushCtx = {
    playerMp,
    playerAttackMpCost,
    mpReduction,
    assumeConsumables,
    inventory,
    skipConditions,
    seen,
    schedules,
  };

  for (const [key, skill] of classSkills) {
    if (!isHostileConditionSkill(key, skill)) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    tryPushConditionSchedule(G, key, skill, pushCtx);
  }

  // snowball etc. — no class list, but merchant_use + damage + condition
  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (!isMerchantUseConditionSkill(skill)) continue;
    tryPushConditionSchedule(G, key, skill, pushCtx);
  }

  // Classless slot-gated utility (heartwood tangle).
  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (!isHostileConditionSkill(key, skill)) continue;
    if (skill.class && skill.class.length > 0) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    tryPushConditionSchedule(G, key, skill, pushCtx);
  }

  return schedules;
}

/** Expected tangled uptime from entangle/tangle in the current rotation (0 when unavailable). */
export function expectedTangledUptime(
  G: CustomGData,
  options: HostileConditionSkillOptions & { useSkillRotation?: boolean },
): number {
  if (options.useSkillRotation === false) return 0;
  if (!options.classKey) return 0;
  const tangled = collectHostileDebuffSchedules(G, options).find((s) => s.key === "tangled");
  if (!tangled || tangled.cooldownMs <= 0) return 0;
  return Math.min(1, tangled.durationMs / tangled.cooldownMs);
}

/**
 * Expected frozen uptime from snowball / freeze gear (independent sources, union).
 * Used for warp/escapist chase slow (G.conditions.frozen.speed).
 */
export function expectedFrozenUptime(
  G: CustomGData,
  options: HostileConditionSkillOptions & {
    useSkillRotation?: boolean;
    playerAbilities?: Record<string, GearAbility>;
    playerHitFrequency?: number;
    targetImmune?: boolean;
    targetResist?: ConditionResistStats;
    mapProc?: MapProcMultipliers;
  },
): number {
  let notFrozen = 1;
  if (options.useSkillRotation !== false && options.classKey) {
    const frozen = collectHostileDebuffSchedules(G, options).find((s) => s.key === "frozen");
    if (frozen && frozen.cooldownMs > 0 && frozen.durationMs > 0) {
      notFrozen *= 1 - Math.min(1, frozen.durationMs / frozen.cooldownMs);
    }
  }
  notFrozen *=
    1 -
    gearAbilityFrozenUptime(G, options.playerAbilities, options.playerHitFrequency ?? 0, {
      targetImmune: options.targetImmune,
      targetResist: options.targetResist,
      mapProc: options.mapProc,
    });
  return 1 - notFrozen;
}

/**
 * Expected cursed uptime from priest Curse in the current rotation (0 when unavailable).
 * Used for warp/escapist chase slow (G.conditions.cursed.speed).
 */
export function expectedCursedUptime(
  G: CustomGData,
  options: HostileConditionSkillOptions & { useSkillRotation?: boolean },
): number {
  if (options.useSkillRotation === false) return 0;
  if (!options.classKey) return 0;
  const cursed = collectHostileDebuffSchedules(G, options).find((s) => s.key === "cursed");
  if (!cursed || cursed.cooldownMs <= 0 || cursed.durationMs <= 0) return 0;
  return Math.min(1, cursed.durationMs / cursed.cooldownMs);
}

/** Condition debuffs from utility skills eligible in the current rotation. */
export function collectUtilitySkillDebuffs(
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
    skipConditions?: Set<string>;
    gear?: { [slot in SlotType]?: ItemInfo };
  },
): { key: string; label: string; detail: string }[] {
  const {
    classKey,
    playerLevel,
    mainhandWtype,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    assumeConsumables,
    inventory,
    skipConditions,
    gear,
  } = options;
  const out: { key: string; label: string; detail: string }[] = [];

  for (const { key, skill, condKey } of iterEligibleUtilitySkills(G, classKey, playerLevel, {
    mainhandWtype,
    playerMp,
    playerAttackMpCost,
    mpReduction,
    assumeConsumables,
    inventory,
    skipConditions,
    gear,
  })) {
    const cond = G.conditions?.[condKey as ConditionKey];
    const label = cond?.name ?? skill.name ?? condKey;
    const explanation = cond?.explanation ?? skill.explanation ?? `Applied by ${skill.name ?? key}`;
    const cdSec = ((skill.cooldown ?? 0) / 1000).toFixed(1);
    const resolved = resolveSkillDebuffCondition(G, key, skill);
    const durationMs = resolved?.durationMs ?? skill.duration ?? cond?.duration;
    const uptimeSuffix =
      durationMs && skill.cooldown && durationMs < skill.cooldown
        ? ` · ~${((durationMs / skill.cooldown) * 100).toFixed(0)}% uptime`
        : "";
    out.push({
      key: condKey,
      label,
      detail: `${explanation} · ${cdSec}s cd (skill rotation)${uptimeSuffix}`,
    });
  }

  return out;
}

/** Cooldown/duration pairs for rotation skills that reduce monster incoming DPS. */
export function collectSkillUtilityDebuffSchedules(
  G: CustomGData,
  options: HostileConditionSkillOptions,
): { key: string; cooldownMs: number; durationMs: number }[] {
  return collectHostileDebuffSchedules(G, options).filter((sched) =>
    conditionAffectsIncomingDps(G, sched.key),
  );
}
