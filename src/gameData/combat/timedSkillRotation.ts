import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import { conditionAffectsIncomingDps } from "./gConditions";
import { collectGearAbilities } from "./estimateAbilityDps";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import {
  burstCastsInDuration,
  cburstCastsInDuration,
  cburstChannelMp,
  cburstTargetCount,
  effectiveBurstChannelMp,
} from "./mpPoolModel";
import { rollMpAfterConsume } from "./restoreMp";
import { cleaveAoeTargetMultiplier, isRangeAoeSkill, resolveSkillCastMpCost } from "./skillMpCost";
import { expectedSkillDamageMultiplier, rollSkillDamageMultiplier } from "./skillDamageMultipliers";
import {
  skillConsumeRequirementsMet,
  skillSlotRequirementsMet,
  skillWtypeMatches,
} from "./skillRequirements";
import { hostileSkillBlockedByImmunity } from "./targetImmunity";
import { mentalburstKillMpGain } from "./skillSustain";
import type { CombatEntity, CombatSimOptions, DamageType } from "./types";
import { gSkill, type ConditionKey, type SkillEntry } from "./gIndexTypes";

export type TimedClassSkill = {
  key: string;
  label: string;
  cooldownMs: number;
  procs: boolean;
  rollDamage: (
    source: CombatEntity,
    target: HitDamageTarget,
    simOptions: CombatSimOptions | undefined,
    rng: () => number,
  ) => number;
  /** MP refunded on kill (e.g. mentalburst). */
  killMpGain?: (hitDamage: number, targetHpBeforeHit: number) => number | null;
  /** Optional post-roll damage cap (e.g. merchant throw non-lethal). */
  capDealtDamage?: (rolledDamage: number, ctx: { remainingHp: number; oneHp: boolean }) => number;
  /** Zero-damage utility cast (stomp, curse, entangle). */
  conditionOnly?: boolean;
  /** MP consumed per cast (utility skills). */
  castMp?: number;
};

function skillSourceFor(source: CombatEntity, skill: SkillEntry): CombatEntity {
  if (!skill.damage_type) return source;
  return { ...source, damage_type: skill.damage_type as DamageType };
}

function mitigatedSkillHit(
  mult: number,
  source: CombatEntity,
  target: HitDamageTarget,
  skill: SkillEntry,
  simOptions: CombatSimOptions | undefined,
  useCrit: boolean,
): number {
  const skillSource = skillSourceFor(source, skill);
  const { damage } = estimateHitDamage(skillSource, target, {
    ...simOptions,
    expectedCrit: useCrit,
    expectedEvasion: !useCrit ? false : simOptions?.expectedEvasion,
  });
  return damage * mult;
}

function listClassSkills(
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

function pickQuickFillerSkill(
  skills: [string, SkillEntry][],
  mainhandWtype: string | undefined,
): [string, SkillEntry] | null {
  const fillers = skills.filter(
    ([, s]) => s.share === "quickpunch" && (s.damage_multiplier || s.cooldown) && s.cooldown,
  );
  if (fillers.length === 0) return null;
  const match = fillers.find(([, s]) => skillWtypeMatches(s.wtype, mainhandWtype));
  return match ?? null;
}

export type TimedSkillContext = {
  playerMp?: number;
  attackMpCost: number;
  mpReduction: number;
  splashTargetCount: number;
  mpState?: { current: number; max: number };
  manasteal?: number;
  autoHitDamage?: number;
  autoFrequency?: number;
  targetHp?: number;
  /** Finite monster MP pool for manasteal drain (server spawn). */
  targetMp?: number;
  simDurationMs?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  simOptions?: CombatSimOptions;
  /** Freeze ability attr0 from gear (snowball bonus damage vs monsters). */
  freezeAttr0?: number;
  assumeMpPotions?: boolean;
  G?: CustomGData;
  restoreMpAttr0?: number;
  /** Target is G.monsters.*.humanoid — skill consume_mp ×5. */
  humanoidSkillTarget?: boolean;
};

function ratioChannelMp(key: string, skill: SkillEntry, ctx: TimedSkillContext): number {
  const pool = ctx.playerMp ?? 0;
  if (key === "cburst") return cburstChannelMp(pool);
  if (key === "burst" && pool > 0 && ctx.autoFrequency && ctx.autoHitDamage) {
    return effectiveBurstChannelMp({
      maxMp: pool,
      manasteal: ctx.manasteal,
      hitDamage: ctx.autoHitDamage,
      frequency: ctx.autoFrequency,
      cooldownMs: skill.cooldown ?? 6000,
      targetHp: ctx.targetHp,
      targetMp: ctx.targetMp,
      assumeMpPotions: ctx.assumeMpPotions ?? ctx.simOptions?.assumeMpPotions,
      potionSim: ctx.simOptions?.potionSim,
      G: ctx.G,
      restoreMpAttr0: ctx.restoreMpAttr0,
      attackMpCost: ctx.attackMpCost,
      mpReduction: ctx.mpReduction,
    });
  }
  return pool;
}

function skillToTimed(
  key: string,
  skill: SkillEntry,
  ctx: TimedSkillContext,
): TimedClassSkill | null {
  const { playerMp, attackMpCost, mpReduction, splashTargetCount, mpState } = ctx;
  const cooldownMs = skill.cooldown;
  if (!cooldownMs || cooldownMs <= 0) return null;

  if (
    !skillConsumeRequirementsMet(skill, {
      assumeConsumables: ctx.assumeConsumables,
      inventory: ctx.inventory,
    })
  ) {
    return null;
  }

  const castMp = resolveSkillCastMpCost(key, skill, attackMpCost, mpReduction);
  if (key === "cburst" && playerMp != null && cburstChannelMp(playerMp) <= 0) return null;
  if (castMp > 0 && playerMp != null && castMp > playerMp) return null;

  const aoeMult = isRangeAoeSkill(key) ? cleaveAoeTargetMultiplier(splashTargetCount) : 1;

  if (skill.damage && skill.damage > 0) {
    const stripCount = key === "purify" ? ctx.simOptions?.targetStripConditionCount ?? 0 : 0;
    let fixedAttack = skill.damage + stripCount * 400;
    if (key === "snowball" && ctx.freezeAttr0 && ctx.freezeAttr0 > 0) {
      fixedAttack += 10 * ctx.freezeAttr0 * ctx.freezeAttr0;
    }
    return {
      key,
      label: skill.name ?? key,
      cooldownMs,
      procs: Boolean(skill.procs),
      rollDamage: (_source, tgt, opts) => {
        const attacker: CombatEntity = {
          attack: fixedAttack,
          frequency: 0,
          damage_type: (skill.damage_type ?? "physical") as DamageType,
        };
        return estimateHitDamage(attacker, tgt, {
          ...opts,
          expectedCrit: false,
          expectedEvasion: false,
        }).damage;
      },
    };
  }

  if (skill.ratio && playerMp != null && playerMp > 0) {
    const { ratio } = skill;
    const channelMp = ratioChannelMp(key, skill, ctx);
    return {
      key,
      label: skill.name ?? key,
      cooldownMs,
      procs: false,
      rollDamage: (_source, tgt, opts, rng) => {
        const channel =
          mpState && key === "cburst"
            ? cburstChannelMp(mpState.current)
            : mpState
            ? Math.max(1, mpState.current)
            : channelMp;
        if (key === "cburst" && channel <= 0) return 0;
        const attacker: CombatEntity = {
          attack: channel * ratio,
          frequency: 0,
          damage_type: (skill.damage_type ?? "pure") as DamageType,
        };
        const { damage } = estimateHitDamage(attacker, tgt, {
          ...opts,
          expectedCrit: false,
          expectedEvasion: false,
        });
        if (mpState) {
          const attr0 = ctx.restoreMpAttr0 ?? 0;
          const humanoid = Boolean(ctx.humanoidSkillTarget);
          if (key === "cburst") {
            mpState.current = rollMpAfterConsume(
              {
                currentMp: mpState.current,
                rawMp: 80,
                maxMp: mpState.max,
                attr0,
                mpReduction: ctx.mpReduction,
                humanoidSkillTarget: false,
              },
              rng,
            );
            mpState.current = rollMpAfterConsume(
              {
                currentMp: mpState.current,
                rawMp: channel,
                maxMp: mpState.max,
                attr0,
                mpReduction: ctx.mpReduction,
                humanoidSkillTarget: humanoid,
              },
              rng,
            );
          } else {
            mpState.current = rollMpAfterConsume(
              {
                currentMp: mpState.current,
                rawMp: mpState.current,
                maxMp: mpState.max,
                attr0,
                mpReduction: ctx.mpReduction,
                humanoidSkillTarget: humanoid,
              },
              rng,
            );
          }
        }
        return damage;
      },
    };
  }

  const mult = expectedSkillDamageMultiplier(key, skill);
  if (mult == null) return null;

  return {
    key,
    label: skill.name ?? key,
    cooldownMs,
    procs: Boolean(skill.procs),
    killMpGain: key === "mentalburst" ? mentalburstKillMpGain : undefined,
    rollDamage: (src, tgt, opts, rng) => {
      const rolledMult = rollSkillDamageMultiplier(key, skill, rng) ?? mult;
      let hit = mitigatedSkillHit(rolledMult, src, tgt, skill, opts, false) * aoeMult;
      // Server only copies crit onto info when G.skills[atype].procs is set.
      if (skill.procs && src.crit && rng() < (src.crit ?? 0) / 100) {
        const critMult = 2 + (src.critdamage ?? 0) / 100;
        hit *= critMult;
      }
      return hit;
    },
  };
}

/** Cooldown-based class skills for event simulation (quickstab, cleave, burst, etc.). */
export function collectTimedClassSkills(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    splashTargetCount?: number;
    mpState?: { current: number; max: number };
    manasteal?: number;
    autoHitDamage?: number;
    autoFrequency?: number;
    targetHp?: number;
    targetMp?: number;
    simDurationMs?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
    simOptions?: CombatSimOptions;
    gear?: { [slot in SlotType]?: ItemInfo };
    assumeMpPotions?: boolean;
    restoreMpAttr0?: number;
    humanoidSkillTarget?: boolean;
  },
): TimedClassSkill[] {
  const {
    classKey,
    playerLevel,
    mainhandWtype,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    splashTargetCount = 0,
    mpState,
    manasteal,
    autoHitDamage,
    autoFrequency,
    targetHp,
    targetMp,
    simDurationMs,
    assumeConsumables,
    inventory,
    simOptions,
    gear,
    restoreMpAttr0,
    assumeMpPotions,
    humanoidSkillTarget,
  } = options;
  const freezeAttr0 = gear ? collectGearAbilities(gear, G, classKey).freeze?.attr0 ?? 0 : 0;
  const skillCtx: TimedSkillContext = {
    playerMp,
    attackMpCost: playerAttackMpCost,
    mpReduction,
    splashTargetCount,
    mpState,
    manasteal,
    autoHitDamage,
    autoFrequency,
    targetHp,
    targetMp,
    simDurationMs,
    assumeConsumables,
    inventory,
    simOptions,
    freezeAttr0,
    assumeMpPotions: assumeMpPotions ?? simOptions?.assumeMpPotions,
    G,
    restoreMpAttr0,
    humanoidSkillTarget,
  };
  const classSkills = listClassSkills(G, classKey, playerLevel);
  const skills: TimedClassSkill[] = [];
  const handledShare = new Set<string>();

  const quickFiller = pickQuickFillerSkill(classSkills, mainhandWtype);
  if (quickFiller) {
    handledShare.add("quickpunch");
    if (!hostileSkillBlockedByImmunity(G, quickFiller[0], target)) {
      const timed = skillToTimed(quickFiller[0], quickFiller[1], skillCtx);
      if (timed) skills.push(timed);
    }
  }

  for (const [key, skill] of classSkills) {
    if (skill.share === "quickpunch") continue;
    if (skill.share === "attack") continue;
    if (skill.share && handledShare.has(skill.share)) continue;
    if (skill.multi || skill.max_targets) continue;
    if (hostileSkillBlockedByImmunity(G, key, target)) continue;

    const timed = skillToTimed(key, skill, skillCtx);
    if (!timed) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    skills.push(timed);
  }

  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    const hostileLike =
      skill.hostile ||
      Boolean(skill.merchant_use && ((skill.damage ?? 0) > 0 || skill.damage_multiplier));
    if (!hostileLike) continue;
    if (skill.class && skill.class.length > 0) continue;
    if (skills.some((s) => s.key === key)) continue;
    if (skill.multi || skill.max_targets) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    if (hostileSkillBlockedByImmunity(G, key, target)) continue;
    const timed = skillToTimed(key, skill, skillCtx);
    if (timed) skills.push(timed);
  }

  return skills;
}

function utilitySkillToTimed(
  key: string,
  skill: SkillEntry,
  ctx: TimedSkillContext,
): TimedClassSkill | null {
  if (!isUtilityOnlySkill(key, skill)) return null;
  const cooldownMs = skill.cooldown;
  if (!cooldownMs || cooldownMs <= 0) return null;
  if (
    !skillConsumeRequirementsMet(skill, {
      assumeConsumables: ctx.assumeConsumables,
      inventory: ctx.inventory,
    })
  ) {
    return null;
  }

  const castMp = resolveSkillCastMpCost(key, skill, ctx.attackMpCost, ctx.mpReduction);
  if (castMp > 0 && ctx.playerMp != null && castMp > ctx.playerMp) return null;

  return {
    key,
    label: skill.name ?? key,
    cooldownMs,
    procs: false,
    conditionOnly: true,
    castMp,
    rollDamage: (_source, _target, _opts, rng) => {
      if (ctx.mpState && castMp > 0) {
        ctx.mpState.current = rollMpAfterConsume(
          {
            currentMp: ctx.mpState.current,
            rawMp: castMp,
            maxMp: ctx.mpState.max,
            attr0: ctx.restoreMpAttr0 ?? 0,
            mpReduction: ctx.mpReduction,
            humanoidSkillTarget: Boolean(ctx.humanoidSkillTarget),
          },
          rng,
        );
      }
      return 0;
    },
  };
}

/** Zero-damage hostile utility skills for event simulation (stomp, curse, entangle). */
export function collectTimedUtilitySkills(
  target: HitDamageTarget,
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    mpState?: { current: number; max: number };
    assumeConsumables?: boolean;
    inventory?: string[];
    restoreMpAttr0?: number;
    humanoidSkillTarget?: boolean;
  },
): TimedClassSkill[] {
  const {
    classKey,
    playerLevel,
    mainhandWtype,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    mpState,
    assumeConsumables,
    inventory,
    restoreMpAttr0,
    humanoidSkillTarget,
  } = options;
  const skillCtx: TimedSkillContext = {
    playerMp,
    attackMpCost: playerAttackMpCost,
    mpReduction,
    splashTargetCount: 0,
    mpState,
    assumeConsumables,
    inventory,
    restoreMpAttr0,
    humanoidSkillTarget,
  };
  const classSkills = listClassSkills(G, classKey, playerLevel);
  const skills: TimedClassSkill[] = [];

  for (const [key, skill] of classSkills) {
    if (!isUtilityOnlySkill(key, skill)) continue;
    if (skill.monsters === false) continue;
    if (skill.target === "player" && skill.monsters !== true) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    if (hostileSkillBlockedByImmunity(G, key, target)) continue;
    const timed = utilitySkillToTimed(key, skill, skillCtx);
    if (timed) skills.push(timed);
  }

  return skills;
}

/** Skills that only apply conditions (stomp, entangle) — no direct damage. */
export function isUtilityOnlySkill(key: string, skill: SkillEntry): boolean {
  if (!skill.condition || !skill.cooldown) return false;
  if (skill.damage && skill.damage > 0) return false;
  if (skill.ratio) return false;
  if (skill.damage_multiplier) return false;
  if (key === "cleave" || key === "shadowstrike") return false;
  if (skill.share === "attack" || skill.share === "quickpunch") return false;
  if (skill.multi || skill.max_targets) return false;
  if (!skill.hostile) return false;
  return true;
}

/** Hostile skills that apply a debuff condition (huntersmark, curse, stomp, entangle). */
export function isHostileConditionSkill(skill: SkillEntry): boolean {
  if (!skill.condition || !skill.cooldown) return false;
  if (!skill.hostile) return false;
  if (skill.monsters === false) return false;
  if (skill.target === "player" && skill.monsters !== true) return false;
  return true;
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

type HostileConditionSkillOptions = {
  classKey: string;
  playerLevel: number;
  mainhandWtype?: string;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  skipConditions?: Set<string>;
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

  const condKey = skill.condition as string;
  if (!condKey || options.seen.has(condKey) || options.skipConditions?.has(condKey)) return;
  const cond = G.conditions?.[condKey as ConditionKey];
  if (cond?.buff) return;
  options.seen.add(condKey);

  const cooldownMs = skill.cooldown ?? 0;
  const durationMs = skill.duration ?? cond?.duration ?? 0;
  if (cooldownMs <= 0 || durationMs <= 0) return;
  options.schedules.push({ key: condKey, cooldownMs, durationMs });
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
    if (!isHostileConditionSkill(skill)) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    tryPushConditionSchedule(G, key, skill, pushCtx);
  }

  // snowball etc. — no class list, but merchant_use + damage + condition
  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (!isMerchantUseConditionSkill(skill)) continue;
    tryPushConditionSchedule(G, key, skill, pushCtx);
  }

  return schedules;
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
  } = options;
  const classSkills = listClassSkills(G, classKey, playerLevel);
  const out: { key: string; label: string; detail: string }[] = [];
  const seen = new Set<string>();

  for (const [key, skill] of classSkills) {
    if (!isUtilityOnlySkill(key, skill)) continue;
    if (skill.monsters === false) continue;
    if (skill.target === "player" && skill.monsters !== true) continue;
    if (skill.wtype && !skillWtypeMatches(skill.wtype, mainhandWtype)) continue;
    if (
      !skillConsumeRequirementsMet(skill, {
        assumeConsumables,
        inventory,
      })
    ) {
      continue;
    }

    const castMp = resolveSkillCastMpCost(key, skill, playerAttackMpCost, mpReduction);
    if (castMp > 0 && playerMp != null && castMp > playerMp) continue;

    const condKey = skill.condition as string;
    if (!condKey || seen.has(condKey) || skipConditions?.has(condKey)) continue;
    const cond = G.conditions?.[condKey as ConditionKey];
    if (cond?.buff) continue;
    seen.add(condKey);

    const label = cond?.name ?? skill.name ?? condKey;
    const explanation = cond?.explanation ?? skill.explanation ?? `Applied by ${skill.name ?? key}`;
    const cdSec = ((skill.cooldown ?? 0) / 1000).toFixed(1);
    const durationMs = skill.duration ?? cond?.duration;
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

export function estimateTimedSkillsDps(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    mainhandWtype?: string;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    splashTargetCount?: number;
    manasteal?: number;
    autoHitDamage?: number;
    autoFrequency?: number;
    targetHp?: number;
    targetMp?: number;
    simDurationMs?: number;
    simOptions?: CombatSimOptions;
    gear?: { [slot in SlotType]?: ItemInfo };
    assumeMpPotions?: boolean;
    restoreMpAttr0?: number;
    humanoidSkillTarget?: boolean;
  },
): { skillDps: number; lines: { key: string; label: string; dps: number; detail?: string }[] } {
  const timed = collectTimedClassSkills(source, target, G, options);
  const splashTargetCount = options.splashTargetCount ?? 0;
  const simDurationMs = options.simDurationMs ?? options.simOptions?.durationMs ?? 30_000;
  const lines: { key: string; label: string; dps: number; detail?: string }[] = [];

  for (const skill of timed) {
    const entry = gSkill(G, skill.key);
    if (!entry) continue;
    const mult = expectedSkillDamageMultiplier(skill.key, entry) ?? 1;
    const aoeMult = isRangeAoeSkill(skill.key) ? cleaveAoeTargetMultiplier(splashTargetCount) : 1;
    let perHit = 0;
    if (entry?.damage && entry.damage > 0) {
      const stripCount =
        skill.key === "purify" ? options.simOptions?.targetStripConditionCount ?? 0 : 0;
      let fixedAttack = entry.damage + stripCount * 400;
      if (skill.key === "snowball" && options.gear) {
        const freezeAttr0 =
          collectGearAbilities(options.gear, G, options.classKey).freeze?.attr0 ?? 0;
        if (freezeAttr0 > 0) {
          fixedAttack += 10 * freezeAttr0 * freezeAttr0;
        }
      }
      perHit = estimateHitDamage(
        {
          attack: fixedAttack,
          frequency: 0,
          damage_type: (entry.damage_type ?? "physical") as DamageType,
        },
        target,
        {
          ...options.simOptions,
          expectedCrit: Boolean(entry.procs),
          expectedEvasion: false,
        },
      ).damage;
    } else if (entry?.ratio && options.playerMp) {
      const channelMp = ratioChannelMp(skill.key, entry, {
        playerMp: options.playerMp,
        attackMpCost: options.playerAttackMpCost ?? 1,
        mpReduction: options.mpReduction ?? 0,
        splashTargetCount,
        manasteal: options.manasteal,
        autoHitDamage: options.autoHitDamage,
        autoFrequency: options.autoFrequency,
        targetHp: options.targetHp,
        targetMp: options.targetMp,
        simDurationMs,
        restoreMpAttr0: options.restoreMpAttr0,
        G,
        simOptions: options.simOptions,
      });
      perHit = estimateHitDamage(
        {
          attack: channelMp * entry.ratio,
          frequency: 0,
          damage_type: (entry.damage_type ?? "pure") as DamageType,
        },
        target,
        {
          ...options.simOptions,
          expectedCrit: false,
          expectedEvasion: false,
        },
      ).damage;
    } else {
      perHit =
        mitigatedSkillHit(mult, source, target, entry, options.simOptions, Boolean(entry?.procs)) *
        aoeMult;
    }

    let dps = (perHit * 1000) / skill.cooldownMs;
    if (
      skill.key === "burst" &&
      options.playerMp &&
      options.autoFrequency &&
      options.autoHitDamage
    ) {
      const casts = burstCastsInDuration({
        maxMp: options.playerMp,
        cooldownMs: skill.cooldownMs,
        durationMs: simDurationMs,
        manasteal: options.manasteal,
        hitDamage: options.autoHitDamage,
        frequency: options.autoFrequency,
        targetHp: options.targetHp,
        targetMp: options.targetMp,
        assumeMpPotions: options.assumeMpPotions ?? options.simOptions?.assumeMpPotions,
        potionSim: options.simOptions?.potionSim,
        G,
        restoreMpAttr0: options.restoreMpAttr0,
        attackMpCost: options.playerAttackMpCost,
        mpReduction: options.mpReduction,
        humanoidSkillTarget: options.humanoidSkillTarget,
      });
      dps = (perHit * casts) / (simDurationMs / 1000);
    } else if (skill.key === "cburst" && options.playerMp && options.playerMp > 80) {
      const casts = cburstCastsInDuration({
        maxMp: options.playerMp,
        cooldownMs: skill.cooldownMs,
        durationMs: simDurationMs,
        manasteal: options.manasteal,
        hitDamage: options.autoHitDamage ?? 0,
        frequency: options.autoFrequency ?? 0,
        targetHp: options.targetHp,
        targetMp: options.targetMp,
        assumeMpPotions: options.assumeMpPotions ?? options.simOptions?.assumeMpPotions,
        potionSim: options.simOptions?.potionSim,
        G,
        restoreMpAttr0: options.restoreMpAttr0,
        attackMpCost: options.playerAttackMpCost,
        mpReduction: options.mpReduction,
        humanoidSkillTarget: options.humanoidSkillTarget,
      });
      dps = (perHit * casts) / (simDurationMs / 1000);
    }

    if (dps <= 0) continue;
    const aoeNote = aoeMult > 1 ? ` · ${aoeMult} targets (range AoE)` : "";
    const burstNote =
      skill.key === "burst" && options.manasteal
        ? ` · ${Math.round(
            ratioChannelMp(skill.key, entry, {
              playerMp: options.playerMp,
              attackMpCost: options.playerAttackMpCost ?? 1,
              mpReduction: options.mpReduction ?? 0,
              splashTargetCount,
              manasteal: options.manasteal,
              autoHitDamage: options.autoHitDamage,
              autoFrequency: options.autoFrequency,
              targetHp: options.targetHp,
              targetMp: options.targetMp,
            }),
          )} MP/cast`
        : skill.key === "cburst"
        ? ` · ${Math.round(cburstChannelMp(options.playerMp ?? 0))} MP channeled${
            (options.splashTargetCount ?? 0) > 0
              ? ` · ${cburstTargetCount(options.splashTargetCount ?? 0)} targets (MP split)`
              : ""
          }`
        : "";
    lines.push({
      key: `skill:${skill.key}`,
      label: skill.label,
      dps,
      detail: `${(skill.cooldownMs / 1000).toFixed(2)}s cd${aoeNote}${burstNote}`,
    });
  }

  return { skillDps: lines.reduce((s, row) => s + row.dps, 0), lines };
}

export { expectedSkillDamageMultiplier, rollSkillDamageMultiplier } from "./skillDamageMultipliers";
