import { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { gFrequencyToAps } from "./gConditions";
import { resolveSkillCastMpCost } from "./skillMpCost";
import { resolvePurifyStripCount, type PurifyStripResolveOptions } from "./purifyStrip";
import type { ClassBuffUplift } from "./classBuffDps";
import type { CombatSimOptions } from "./types";
import { gConditionEntry, gSkill } from "./gIndexTypes";

function buffUptime(durationMs: number, cooldownMs: number): number {
  if (cooldownMs <= 0 || durationMs <= 0) return 0;
  return Math.min(1, durationMs / cooldownMs);
}

function purifyDamagePerCast(
  G: CustomGData,
  target: HitDamageTarget,
  stripOptions?: PurifyStripResolveOptions,
): number {
  const skill = gSkill(G, "purify");
  if (!skill?.damage) return 0;
  const stripCount = resolvePurifyStripCount(G, stripOptions);
  const fixedAttack = skill.damage + stripCount * 400;
  return estimateHitDamage(
    {
      attack: fixedAttack,
      frequency: 0,
      damage_type: (skill.damage_type ?? "pure") as "pure",
    },
    target,
    { ...stripOptions, expectedCrit: false, expectedEvasion: false },
  ).damage;
}

export type KillBuffOnKillConfig = {
  skillKey: string;
  conditionKey: string;
  label: string;
  durationMs: number;
  cooldownMs: number;
  /** G.conditions frequency (display units). */
  frequencyG: number;
  /** APS bonus while buff is up (`apply_stats` ÷100). */
  frequencyBonus: number;
  outputAdd: number;
};

/** Paladin purify → purifier when the skill is available in rotation. */
export function purifyKillBuffConfig(
  G: CustomGData,
  classKey: string | undefined,
  playerLevel: number,
): KillBuffOnKillConfig | null {
  if (classKey !== "paladin") return null;
  const skill = gSkill(G, "purify");
  if (!skill?.kill_buff || !skill.cooldown || skill.cooldown <= 0) return null;
  if (skill.level != null && skill.level > playerLevel) return null;
  const cond = gConditionEntry(G, skill.kill_buff);
  if (!cond?.buff) return null;
  const frequencyG = typeof cond.frequency === "number" ? cond.frequency : 0;
  return {
    skillKey: "purify",
    conditionKey: skill.kill_buff,
    label: cond.name ?? skill.kill_buff,
    durationMs: cond.duration ?? 8000,
    cooldownMs: skill.cooldown,
    frequencyG,
    frequencyBonus: gFrequencyToAps(frequencyG),
    outputAdd: typeof cond.output === "number" ? cond.output : 0,
  };
}

export type KillBuffAbilityLine = { key: string; label: string; dps: number; detail: string };

export function killBuffAbilityLines(args: {
  config: KillBuffOnKillConfig;
  uptime: number;
  hitDamage: number;
  autoAttackDps: number;
  baseOutput: number;
  detailSuffix: string;
}): KillBuffAbilityLine[] {
  const { config, uptime, hitDamage, autoAttackDps, baseOutput, detailSuffix } = args;
  if (uptime <= 0) return [];
  const lines: KillBuffAbilityLine[] = [];
  if (config.frequencyBonus > 0 && hitDamage > 0) {
    const sustained = config.frequencyBonus * uptime;
    const dps = hitDamage * sustained;
    if (dps > 0) {
      lines.push({
        key: `killbuff:${config.conditionKey}`,
        label: config.label,
        dps,
        detail: `+${config.frequencyG} frequency · ${(uptime * 100).toFixed(
          0,
        )}% uptime${detailSuffix}`,
      });
    }
  }
  if (config.outputAdd > 0 && baseOutput > 0 && autoAttackDps > 0) {
    const mult = 1 + (config.outputAdd / baseOutput) * uptime;
    const dps = autoAttackDps * (mult - 1);
    if (dps > 0) {
      lines.push({
        key: `killbuff:${config.conditionKey}:output`,
        label: `${config.label} output`,
        dps,
        detail: `+${config.outputAdd} output · ${(uptime * 100).toFixed(0)}% uptime${detailSuffix}`,
      });
    }
  }
  return lines;
}

/**
 * Kill-triggered buff uplift (e.g. paladin purify → purifier on kill).
 * Models sustained uptime when the skill one-shots the target each cast.
 */
export function estimateKillBuffUplift(
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    useSkillRotation?: boolean;
    targetHp?: number;
    baseOutput: number;
    autoAttackDps: number;
    hitDamage: number;
    simOptions?: CombatSimOptions;
    target: HitDamageTarget;
  },
): ClassBuffUplift {
  const empty: ClassBuffUplift = {
    frequencyBonus: 0,
    attackMultiplier: 1,
    courageBonus: 0,
    mcourageBonus: 0,
    pcourageBonus: 0,
    attackMpCostDelta: 0,
    lines: [],
  };
  if (!options.useSkillRotation || options.classKey !== "paladin") return empty;

  const config = purifyKillBuffConfig(G, options.classKey, options.playerLevel);
  if (!config) return empty;

  const skill = gSkill(G, config.skillKey);
  if (!skill) return empty;

  const castMp = resolveSkillCastMpCost(
    config.skillKey,
    skill,
    options.playerAttackMpCost ?? 1,
    options.mpReduction ?? 0,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) return empty;

  const targetHp = options.targetHp ?? 0;
  if (targetHp <= 0) return empty;

  const perCast = purifyDamagePerCast(G, options.target, {
    ...options.simOptions,
    classKey: options.classKey,
    useSkillRotation: options.useSkillRotation,
  });
  if (perCast < targetHp) return empty;

  const uptime = buffUptime(config.durationMs, config.cooldownMs);
  if (uptime <= 0) return empty;

  let frequencyBonus = 0;
  let attackMultiplier = 1;
  const lines: ClassBuffUplift["lines"] = [];

  if (config.frequencyBonus > 0) {
    frequencyBonus = config.frequencyBonus * uptime;
  }
  if (config.outputAdd > 0 && options.baseOutput > 0) {
    attackMultiplier = 1 + (config.outputAdd / options.baseOutput) * uptime;
  }

  const detailSuffix = ` on purify kill (${(config.durationMs / 1000).toFixed(0)}s / ${(
    config.cooldownMs / 1000
  ).toFixed(0)}s)`;
  lines.push(
    ...killBuffAbilityLines({
      config,
      uptime,
      hitDamage: options.hitDamage,
      autoAttackDps: options.autoAttackDps,
      baseOutput: options.baseOutput,
      detailSuffix,
    }),
  );

  return {
    frequencyBonus,
    attackMultiplier,
    courageBonus: 0,
    mcourageBonus: 0,
    pcourageBonus: 0,
    attackMpCostDelta: 0,
    lines,
  };
}
