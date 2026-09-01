import { CustomGData } from "../../GDataContext";
import { estimateHitDamage, type HitDamageTarget } from "./estimateHitDamage";
import { resolveSkillCastMpCost } from "./skillMpCost";
import type { ClassBuffUplift } from "./classBuffDps";
import type { CombatSimOptions } from "./types";
import type { ConditionKey, SkillEntry } from "./gIndexTypes";

function buffUptime(durationMs: number, cooldownMs: number): number {
  if (cooldownMs <= 0 || durationMs <= 0) return 0;
  return Math.min(1, durationMs / cooldownMs);
}

function purifyDamagePerCast(
  G: CustomGData,
  target: HitDamageTarget,
  simOptions?: CombatSimOptions,
): number {
  const skill = G.skills.purify;
  if (!skill?.damage) return 0;
  const stripCount = simOptions?.targetStripConditionCount ?? 0;
  const fixedAttack = skill.damage + stripCount * 400;
  return estimateHitDamage(
    {
      attack: fixedAttack,
      frequency: 0,
      damage_type: (skill.damage_type ?? "pure") as "pure",
    },
    target,
    { ...simOptions, expectedCrit: false, expectedEvasion: false },
  ).damage;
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

  const skill = G.skills.purify as SkillEntry | undefined;
  if (!skill?.kill_buff || !skill.cooldown || skill.cooldown <= 0) return empty;
  if (skill.level != null && skill.level > options.playerLevel) return empty;

  const castMp = resolveSkillCastMpCost(
    "purify",
    skill,
    options.playerAttackMpCost ?? 1,
    options.mpReduction ?? 0,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) return empty;

  const targetHp = options.targetHp ?? 0;
  if (targetHp <= 0) return empty;

  const perCast = purifyDamagePerCast(G, options.target, options.simOptions);
  if (perCast < targetHp) return empty;

  const condKey = skill.kill_buff;
  const cond = G.conditions?.[condKey as ConditionKey];
  if (!cond?.buff) return empty;

  const durationMs = cond.duration ?? 8000;
  const uptime = buffUptime(durationMs, skill.cooldown);
  if (uptime <= 0) return empty;

  let frequencyBonus = 0;
  let attackMultiplier = 1;
  const lines: ClassBuffUplift["lines"] = [];

  const freqAdd = typeof cond.frequency === "number" ? cond.frequency : 0;
  const outputAdd = typeof cond.output === "number" ? cond.output : 0;

  if (freqAdd > 0) {
    const sustained = freqAdd * uptime;
    frequencyBonus += sustained;
    const dps = options.hitDamage * sustained;
    if (dps > 0) {
      lines.push({
        key: `killbuff:${condKey}`,
        label: cond.name ?? condKey,
        dps,
        detail: `+${freqAdd} frequency · ${(uptime * 100).toFixed(0)}% uptime on purify kill (${(
          durationMs / 1000
        ).toFixed(0)}s / ${(skill.cooldown / 1000).toFixed(0)}s)`,
      });
    }
  }

  if (outputAdd > 0 && options.baseOutput > 0) {
    const mult = 1 + (outputAdd / options.baseOutput) * uptime;
    attackMultiplier *= mult;
    const dps = options.autoAttackDps * (mult - 1);
    if (dps > 0) {
      lines.push({
        key: `killbuff:${condKey}:output`,
        label: `${cond.name ?? condKey} output`,
        dps,
        detail: `+${outputAdd} output · ${(uptime * 100).toFixed(0)}% uptime on purify kill`,
      });
    }
  }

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
