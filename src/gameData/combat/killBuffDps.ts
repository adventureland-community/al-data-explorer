import type { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { gFrequencyToAps } from "./gConditions";
import type { PlayerAuraResolveContext } from "./incomingPlayerModifiers";
import { resolveCombatStatsFromLoadout } from "./resolveCombatStats";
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

/** Loadout context to resolve purifier str+output into attack (calculate_player_stats). */
export type KillBuffResolveContext = PlayerAuraResolveContext;

/**
 * Attack multiplier while kill_buff is fully active (str + output via full loadout resolve).
 * Falls back to output-only when no gear context is available.
 */
export function killBuffAttackMultWhenActive(
  G: CustomGData,
  conditionKey: string,
  baseOutput: number,
  outputAdd: number,
  resolveContext?: KillBuffResolveContext,
): number {
  if (resolveContext) {
    const base = resolveCombatStatsFromLoadout({
      characterClass: resolveContext.characterClass,
      level: resolveContext.level,
      gear: resolveContext.gear,
      G,
    });
    const buffed = resolveCombatStatsFromLoadout({
      characterClass: resolveContext.characterClass,
      level: resolveContext.level,
      gear: resolveContext.gear,
      G,
      playerConditions: [conditionKey],
    });
    if ((base.attack ?? 0) > 0) {
      return (buffed.attack ?? 0) / (base.attack ?? 1);
    }
  }
  if (outputAdd > 0 && baseOutput > 0) {
    return 1 + outputAdd / baseOutput;
  }
  return 1;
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
  /** G.conditions.str while buff is up (display). */
  strAdd: number;
  /**
   * Full active attack ratio vs bare loadout (str + output via calculate_player_stats).
   * Event sim applies this live; formulation blends by uptime.
   */
  attackMultWhenActive: number;
};

/** Paladin purify → purifier when the skill is available in rotation. */
export function purifyKillBuffConfig(
  G: CustomGData,
  classKey: string | undefined,
  playerLevel: number,
  resolveContext?: KillBuffResolveContext,
): KillBuffOnKillConfig | null {
  if (classKey !== "paladin") return null;
  const skill = gSkill(G, "purify");
  if (!skill?.kill_buff || !skill.cooldown || skill.cooldown <= 0) return null;
  if (skill.level != null && skill.level > playerLevel) return null;
  const cond = gConditionEntry(G, skill.kill_buff);
  if (!cond?.buff) return null;
  const frequencyG = typeof cond.frequency === "number" ? cond.frequency : 0;
  const outputAdd = typeof cond.output === "number" ? cond.output : 0;
  const strAdd = typeof cond.str === "number" ? cond.str : 0;
  const baseOutput =
    (G.classes?.[classKey as "paladin"] as { output?: number } | undefined)?.output ?? 100;
  return {
    skillKey: "purify",
    conditionKey: skill.kill_buff,
    label: cond.name ?? skill.kill_buff,
    durationMs: cond.duration ?? 8000,
    cooldownMs: skill.cooldown,
    frequencyG,
    frequencyBonus: gFrequencyToAps(frequencyG),
    outputAdd,
    strAdd,
    attackMultWhenActive: killBuffAttackMultWhenActive(
      G,
      skill.kill_buff,
      baseOutput,
      outputAdd,
      resolveContext,
    ),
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
  const { config, uptime, hitDamage, autoAttackDps, detailSuffix } = args;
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
  if (config.attackMultWhenActive > 1 && autoAttackDps > 0) {
    const sustainedMult = 1 + (config.attackMultWhenActive - 1) * uptime;
    const dps = autoAttackDps * (sustainedMult - 1);
    if (dps > 0) {
      const parts: string[] = [];
      if (config.strAdd !== 0) parts.push(`${config.strAdd > 0 ? "+" : ""}${config.strAdd} str`);
      if (config.outputAdd !== 0) {
        parts.push(`${config.outputAdd > 0 ? "+" : ""}${config.outputAdd} output`);
      }
      const effect =
        parts.length > 0 ? parts.join(" · ") : `×${config.attackMultWhenActive.toFixed(3)} attack`;
      lines.push({
        key: `killbuff:${config.conditionKey}:attack`,
        label: `${config.label} attack`,
        dps,
        detail: `${effect} · ${(uptime * 100).toFixed(0)}% uptime${detailSuffix}`,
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
    resolveContext?: KillBuffResolveContext;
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

  const config = purifyKillBuffConfig(
    G,
    options.classKey,
    options.playerLevel,
    options.resolveContext,
  );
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
  if (config.attackMultWhenActive > 1) {
    attackMultiplier = 1 + (config.attackMultWhenActive - 1) * uptime;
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
