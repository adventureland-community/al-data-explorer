import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  conditionAffectsIncomingDps,
  conditionGrantsSelfBuffStats,
  gearAbilityFrozenUptime,
} from "./gConditions";
import type { ConditionResistStats } from "./gConditions";
import type { MapProcMultipliers } from "./mapProcMultipliers";
import type { GearAbility } from "./estimateAbilityDps";
import {
  formulationSkillHitMode,
  resolveSkillCompleteAttackHit,
  type SkillCompleteAttackMode,
} from "./completeAttackDamage";
import { collectGearAbilities } from "./estimateAbilityDps";
import { type HitDamageTarget } from "./estimateHitDamage";
import {
  burstCastsInDuration,
  cburstCastsInDuration,
  cburstChannelMp,
  cburstTargetCount,
  effectiveBurstChannelMp,
} from "./mpPoolModel";
import { rollMpAfterConsume } from "./restoreMp";
import {
  cleaveAoeTargetMultiplier,
  isRangeAoeSkill,
  resolveSkillCastMpCost,
  resolveSkillCastMpConsumes,
  skillHitsPerCast,
} from "./skillMpCost";
import { resolvePurifyStripCount } from "./purifyStrip";
import { estimateLevelTierHealPerCast } from "./selfhealSustain";
import { expectedSkillDamageMultiplier, rollSkillDamageMultiplier } from "./skillDamageMultipliers";
import {
  skillConsumeRequirementsMet,
  skillSlotRequirementsMet,
  skillWtypeMatches,
} from "./skillRequirements";
import { hostileSkillBlockedByImmunity } from "./targetImmunity";
import { mentalburstKillMpGain } from "./skillSustain";
import type { CombatEntity, CombatSimOptions, DamageType } from "./types";
import { gConditionEntry, gSkill, type ConditionKey, type SkillEntry } from "./gIndexTypes";
import { resolveSkillDebuffCondition } from "./skillDebuffCondition";

export type TimedClassSkill = {
  key: string;
  label: string;
  cooldownMs: number;
  procs: boolean;
  rollDamage: (
    source: CombatEntity,
    target: HitDamageTarget,
    mode: SkillCompleteAttackMode,
    rng: () => number,
  ) => number;
  /** MP refunded on kill (e.g. mentalburst). */
  killMpGain?: (hitDamage: number, targetHpBeforeHit: number) => number | null;
  /** Optional post-roll damage cap (e.g. merchant throw non-lethal). */
  capDealtDamage?: (rolledDamage: number, ctx: { remainingHp: number; oneHp: boolean }) => number;
  /** Zero-damage utility cast (stomp, curse, entangle). */
  conditionOnly?: boolean;
  /** Self defensive buff (hardshell, reflection, phaseout, shelter). */
  selfBuff?: boolean;
  /** Buff duration for Timeline player aura windows. */
  buffDurationMs?: number;
  /** Level-tier heal skill (selfheal, partyheal) restoring player HP. */
  selfHeal?: boolean;
  /** Expected HP restored per cast (self-target). */
  healPerCast?: number;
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
  procs: boolean,
  comboMult = 1,
): number {
  const skillSource = skillSourceFor(source, skill);
  return resolveSkillCompleteAttackHit({
    firstAttack: skillSource.attack * mult,
    damageType: skillSource.damage_type,
    source: skillSource,
    target,
    rng: () => 0,
    mode: formulationSkillHitMode({ comboMult, procs }),
    extraPiercing: skill.apiercing ?? 0,
    procs,
  });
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
  classKey?: string;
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

/**
 * Server: entangle and tangle both use G.skills.entangle.duration → tangled.
 * @see adventureland_mongodb node/server.js entangle/tangle
 */
export { resolveSkillDebuffCondition } from "./skillDebuffCondition";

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

/**
 * Self-buff skills (hardshell, reflection, warcry, charge→charging, …).
 * Matches Incoming uptime-weighted armor/reflection and Results class-buff lines.
 * Accepts G.conditions that omit `buff: true` when they still grant combat stats
 * (server apply_stats on player.s.* — e.g. charging).
 */
export function isDefensiveSelfBuffSkill(G: CustomGData, key: string, skill: SkillEntry): boolean {
  if (!skill.condition || !skill.cooldown || skill.cooldown <= 0) return false;
  if (skill.hostile) return false;
  if (skill.heal) return false;
  if (skill.damage && skill.damage > 0) return false;
  if (skill.ratio || skill.damage_multiplier) return false;
  if (skill.toggle) return false;
  const cond = gConditionEntry(G, skill.condition);
  if (!cond || cond.debuff) return false;
  if (!cond.buff && !conditionGrantsSelfBuffStats(cond)) return false;
  return conditionGrantsSelfBuffStats(cond);
}

/** Cooldown heal skills that restore the caster (selfheal, partyheal solo). */
export function isLevelTierHealSkill(skill: SkillEntry): boolean {
  if (!skill.heal) return false;
  if (!skill.cooldown || skill.cooldown <= 0) return false;
  if (skill.hostile) return false;
  if (skill.toggle) return false;
  return true;
}

/** Server consume_mp bills for a skill cast (cleave split / PvE G.mp without humanoid). */
function applyTimedSkillMpCost(
  skillKey: string,
  skill: SkillEntry,
  ctx: TimedSkillContext,
  rng: () => number,
): void {
  if (!ctx.mpState) return;
  const bills = resolveSkillCastMpConsumes(skillKey, skill, ctx.attackMpCost, {
    splashTargetCount: ctx.splashTargetCount,
  });
  const humanoid = Boolean(ctx.humanoidSkillTarget);
  for (let i = 0; i < bills.length; i++) {
    const bill = bills[i];
    if (!bill || bill.rawMp <= 0) continue;
    ctx.mpState.current = rollMpAfterConsume(
      {
        currentMp: ctx.mpState.current,
        rawMp: bill.rawMp,
        maxMp: ctx.mpState.max,
        attr0: ctx.restoreMpAttr0 ?? 0,
        mpReduction: ctx.mpReduction,
        humanoidSkillTarget: bill.useTargetHumanoid && humanoid,
      },
      rng,
    );
  }
}

function buildUtilityTimedSkill(
  key: string,
  skill: SkillEntry,
  castMp: number,
  ctx: TimedSkillContext,
  extras?: {
    selfBuff?: boolean;
    buffDurationMs?: number;
    selfHeal?: boolean;
    healPerCast?: number;
  },
): TimedClassSkill {
  return {
    key,
    label: skill.name ?? key,
    cooldownMs: skill.cooldown!,
    procs: false,
    conditionOnly: true,
    selfBuff: extras?.selfBuff,
    buffDurationMs: extras?.buffDurationMs,
    selfHeal: extras?.selfHeal,
    healPerCast: extras?.healPerCast,
    castMp,
    rollDamage: (_source, _target, _mode, rng) => {
      applyTimedSkillMpCost(key, skill, ctx, rng ?? Math.random);
      return 0;
    },
  };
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

  const castMp = resolveSkillCastMpCost(key, skill, attackMpCost, mpReduction, {
    splashTargetCount,
  });
  if (key === "cburst" && playerMp != null && cburstChannelMp(playerMp) <= 0) return null;
  if (castMp > 0 && playerMp != null && castMp > playerMp) return null;

  if (isUtilityOnlySkill(key, skill)) {
    if (skill.monsters === false) return null;
    if (skill.target === "player" && skill.monsters !== true) return null;
    return buildUtilityTimedSkill(key, skill, castMp, ctx);
  }

  if (ctx.G && isDefensiveSelfBuffSkill(ctx.G, key, skill)) {
    const cond = gConditionEntry(ctx.G, skill.condition!);
    const buffDurationMs = skill.duration ?? cond?.duration ?? 0;
    if (buffDurationMs <= 0) return null;
    return buildUtilityTimedSkill(key, skill, castMp, ctx, {
      selfBuff: true,
      buffDurationMs,
    });
  }

  if (ctx.G && isLevelTierHealSkill(skill)) {
    const playerLevel = ctx.simOptions?.playerLevel ?? 80;
    const healPerCast = estimateLevelTierHealPerCast(ctx.G, key, playerLevel, {
      armor: 0,
      apiercing: 0,
    });
    if (!(healPerCast > 0)) return null;
    // High-MP heals need an MP pool (and usually regen) to be usable.
    if ((skill.mp ?? 0) > 50 && (playerMp == null || playerMp <= 0)) return null;
    return buildUtilityTimedSkill(key, skill, castMp, ctx, {
      selfHeal: true,
      healPerCast,
    });
  }

  const aoeMult = isRangeAoeSkill(key) ? cleaveAoeTargetMultiplier(splashTargetCount) : 1;

  if (skill.damage && skill.damage > 0) {
    const baseDamage = skill.damage;
    const stripCount =
      key === "purify" && ctx.G
        ? resolvePurifyStripCount(ctx.G, { ...ctx.simOptions, classKey: ctx.classKey })
        : 0;
    return {
      key,
      label: skill.name ?? key,
      cooldownMs,
      procs: Boolean(skill.procs),
      castMp,
      rollDamage: (src, tgt, mode, rng) => {
        const roll = rng ?? Math.random;
        applyTimedSkillMpCost(key, skill, ctx, roll);
        const damageType = (skill.damage_type ?? "physical") as DamageType;
        // Event Timeline applies live purify strips after cast; formulation bakes modeled count.
        const liveStrip = key === "purify" && mode.kind === "event" ? 0 : stripCount;
        let fixedAttack = baseDamage + liveStrip * 400;
        if (key === "snowball" && ctx.freezeAttr0 && ctx.freezeAttr0 > 0) {
          fixedAttack += 10 * ctx.freezeAttr0 * ctx.freezeAttr0;
        }
        // Server commence_attack always copies attacker pierce onto info; procs also copy crit.
        return resolveSkillCompleteAttackHit({
          firstAttack: fixedAttack,
          damageType,
          source: src,
          target: tgt,
          rng: roll,
          mode,
          procs: Boolean(skill.procs),
        });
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
      rollDamage: (src, tgt, mode, rng) => {
        const roll = rng ?? Math.random;
        const channel =
          mpState && key === "cburst"
            ? cburstChannelMp(mpState.current)
            : mpState
            ? Math.max(1, mpState.current)
            : channelMp;
        if (key === "cburst" && channel <= 0) return 0;
        const damageType = (skill.damage_type ?? "pure") as DamageType;
        // Server always copies attacker pierce onto info (cburst is magical; burst is pure).
        const damage = resolveSkillCompleteAttackHit({
          firstAttack: channel * ratio,
          damageType,
          source: src,
          target: tgt,
          rng: roll,
          mode,
          procs: Boolean(skill.procs),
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
              roll,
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
              roll,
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
              roll,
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
    castMp,
    killMpGain: key === "mentalburst" ? mentalburstKillMpGain : undefined,
    rollDamage: (src, tgt, mode, rng) => {
      const roll = rng ?? Math.random;
      applyTimedSkillMpCost(key, skill, ctx, roll);
      const rolledMult = rollSkillDamageMultiplier(key, skill, roll) ?? mult;
      const skillSource = skillSourceFor(src, skill);
      return (
        resolveSkillCompleteAttackHit({
          firstAttack: skillSource.attack * rolledMult,
          damageType: skillSource.damage_type,
          source: src,
          target: tgt,
          rng: roll,
          mode,
          extraPiercing: skill.apiercing ?? 0,
          procs: Boolean(skill.procs),
        }) * aoeMult
      );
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
    classKey,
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
    if (!(skill.class as readonly string[] | undefined)?.includes(classKey)) continue;
    if (skill.level != null && skill.level > playerLevel) continue;
    if (!isDefensiveSelfBuffSkill(G, key, skill) && !isLevelTierHealSkill(skill)) continue;
    if (skills.some((s) => s.key === key)) continue;
    const timed = skillToTimed(key, skill, skillCtx);
    if (timed) skills.push(timed);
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

  for (const [key, skill] of Object.entries(G.skills) as [string, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (skills.some((s) => s.key === key)) continue;
    if (!isDefensiveSelfBuffSkill(G, key, skill)) continue;
    if (skill.class && skill.class.length > 0) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    const timed = skillToTimed(key, skill, skillCtx);
    if (timed) skills.push(timed);
  }

  return skills;
}

/** complete_attack combo advances on autos and G.skills.*.procs casts. */
export function proccingTimedSkillHitFrequency(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  options: Parameters<typeof collectTimedClassSkills>[3],
): number {
  const splash = options.splashTargetCount ?? 0;
  let freq = 0;
  for (const skill of collectTimedClassSkills(source, target, G, options)) {
    if (!skill.procs || skill.cooldownMs <= 0) continue;
    freq += (1000 / skill.cooldownMs) * skillHitsPerCast(G, skill.key, splash);
  }
  return freq;
}

export function formulationComboHitFrequency(
  autoFrequency: number,
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  classKey: string | undefined,
  rotation: CombatSimOptions | undefined,
  skillRotationOn: boolean,
): number {
  return (
    autoFrequency +
    proccingTimedSkillHitFrequencyFromRotation(
      source,
      target,
      G,
      gear,
      classKey,
      rotation,
      skillRotationOn,
    )
  );
}

export function proccingTimedSkillHitFrequencyFromRotation(
  source: CombatEntity,
  target: HitDamageTarget,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  classKey: string | undefined,
  rotation: CombatSimOptions | undefined,
  skillRotationOn: boolean,
): number {
  if (!skillRotationOn || !classKey || !rotation) return 0;
  return proccingTimedSkillHitFrequency(source, target, G, {
    classKey,
    playerLevel: rotation.playerLevel ?? 80,
    mainhandWtype: rotation.mainhandWtype,
    playerMp: rotation.playerMp,
    playerAttackMpCost: rotation.playerAttackMpCost,
    mpReduction: rotation.mpReduction,
    splashTargetCount: rotation.splashTargetCount ?? 0,
    assumeConsumables: rotation.assumeConsumables,
    inventory: rotation.inventory,
    simOptions: rotation,
    gear,
  });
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

function* iterEligibleUtilitySkills(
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
    /** Mobbing combo_m for G.skills.*.procs (complete_attack before ceil). */
    comboMult?: number;
  },
): { skillDps: number; lines: { key: string; label: string; dps: number; detail?: string }[] } {
  const timed = collectTimedClassSkills(source, target, G, options);
  const splashTargetCount = options.splashTargetCount ?? 0;
  const simDurationMs = options.simDurationMs ?? options.simOptions?.durationMs ?? 30_000;
  const comboMult = options.comboMult ?? 1;
  const lines: { key: string; label: string; dps: number; detail?: string }[] = [];

  for (const skill of timed) {
    const entry = gSkill(G, skill.key);
    if (!entry) continue;
    const mult = expectedSkillDamageMultiplier(skill.key, entry) ?? 1;
    const aoeMult = isRangeAoeSkill(skill.key) ? cleaveAoeTargetMultiplier(splashTargetCount) : 1;
    const procs = Boolean(entry.procs);
    const skillMode = formulationSkillHitMode({ comboMult, procs });
    let perHit = 0;
    if (entry?.damage && entry.damage > 0) {
      const stripCount =
        skill.key === "purify"
          ? resolvePurifyStripCount(G, { ...options.simOptions, classKey: options.classKey })
          : 0;
      let fixedAttack = entry.damage + stripCount * 400;
      if (skill.key === "snowball" && options.gear) {
        const freezeAttr0 =
          collectGearAbilities(options.gear, G, options.classKey).freeze?.attr0 ?? 0;
        if (freezeAttr0 > 0) {
          fixedAttack += 10 * freezeAttr0 * freezeAttr0;
        }
      }
      perHit = resolveSkillCompleteAttackHit({
        firstAttack: fixedAttack,
        damageType: (entry.damage_type ?? "physical") as DamageType,
        source,
        target,
        rng: () => 0,
        mode: skillMode,
        procs,
      });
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
      perHit = resolveSkillCompleteAttackHit({
        firstAttack: channelMp * entry.ratio,
        damageType: (entry.damage_type ?? "pure") as DamageType,
        source,
        target,
        rng: () => 0,
        mode: skillMode,
        procs,
      });
    } else {
      perHit = mitigatedSkillHit(mult, source, target, entry, procs, comboMult) * aoeMult;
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
