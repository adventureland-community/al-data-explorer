import { CustomGData } from "../../GDataContext";
import { conditionGrantsSelfBuffStats, gFrequencyToAps } from "./gConditions";
import { resolveSkillCastMpCost } from "./skillMpCost";
import { skillConsumeRequirementsMet } from "./skillRequirements";
import type { ConditionKey, SkillEntry, SkillKey } from "./gIndexTypes";

export type ClassBuffUplift = {
  /** Sustained frequency bonus from buffs (e.g. warcry). */
  frequencyBonus: number;
  /** Sustained attack multiplier from output buffs (e.g. darkblessing). */
  attackMultiplier: number;
  /** Sustained courage from buffs (e.g. merchant mcourage → less fear). */
  courageBonus: number;
  mcourageBonus: number;
  pcourageBonus: number;
  /**
   * Sustained attack mp_cost delta (G.conditions.*.mp_cost → a_mp_cost).
   * Negative values lower attack/cleave MP spend (e.g. mfrenzy −20).
   */
  attackMpCostDelta: number;
  lines: { key: string; label: string; dps: number; detail?: string }[];
};

function buffUptime(durationMs: number, cooldownMs: number): number {
  if (cooldownMs <= 0 || durationMs <= 0) return 0;
  return Math.min(1, durationMs / cooldownMs);
}

/**
 * Sustained DPS uplift from self-buff class skills (warcry, darkblessing).
 * Models average uptime over long fights: duration / cooldown.
 */
export function estimateClassBuffUplift(
  G: CustomGData,
  options: {
    classKey: string;
    playerLevel: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
    /** Class base output (already baked into attack). */
    baseOutput: number;
    /** Auto-attack DPS before buff uplift (for output-buff line attribution). */
    autoAttackDps: number;
    /** Hit damage for frequency-buff line attribution. */
    hitDamage: number;
  },
): ClassBuffUplift {
  const {
    classKey,
    playerLevel,
    playerMp,
    playerAttackMpCost = 1,
    mpReduction = 0,
    assumeConsumables,
    inventory,
    baseOutput,
    autoAttackDps,
    hitDamage,
  } = options;

  let frequencyBonus = 0;
  let attackMultiplier = 1;
  let courageBonus = 0;
  let mcourageBonus = 0;
  let pcourageBonus = 0;
  let attackMpCostDelta = 0;
  const lines: ClassBuffUplift["lines"] = [];

  for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
    if (skill.type !== "skill") continue;
    if (!(skill.class as readonly string[] | undefined)?.includes(classKey)) continue;
    if (skill.hostile) continue;
    if (skill.heal) continue;
    if (skill.level != null && skill.level > playerLevel) continue;
    if (!skill.condition || !skill.cooldown || skill.cooldown <= 0) continue;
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

    const cond = G.conditions?.[skill.condition as ConditionKey];
    // Public G omits buff:true on some skill conditions (charging); server still apply_stats them.
    if (!cond || cond.debuff) continue;
    if (!cond.buff && !conditionGrantsSelfBuffStats(cond)) continue;

    const durationMs = skill.duration ?? cond.duration ?? 0;
    const uptime = buffUptime(durationMs, skill.cooldown);
    if (uptime <= 0) continue;

    const freqAdd = typeof cond.frequency === "number" ? cond.frequency : 0;
    const outputAdd = typeof cond.output === "number" ? cond.output : 0;
    const courageAdd = typeof cond.courage === "number" ? cond.courage : 0;
    const mcourageAdd = typeof cond.mcourage === "number" ? cond.mcourage : 0;
    const pcourageAdd = typeof cond.pcourage === "number" ? cond.pcourage : 0;
    const mpCostAdd = typeof cond.mp_cost === "number" ? cond.mp_cost : 0;
    const armorAdd = typeof cond.armor === "number" ? cond.armor : 0;
    const resistanceAdd = typeof cond.resistance === "number" ? cond.resistance : 0;
    const speedAdd = typeof cond.speed === "number" ? cond.speed : 0;

    const uptimeDetail = `${(uptime * 100).toFixed(0)}% uptime (${(durationMs / 1000).toFixed(
      0,
    )}s / ${(skill.cooldown / 1000).toFixed(0)}s)`;

    // One Results row per skill — mfrenzy has frequency+output and must not emit duplicate keys.
    // Include negative G deltas (phaseout frequency/speed) — server apply_stats adds them as-is.
    const effectParts: string[] = [];
    let lineDps = 0;
    const signed = (n: number, label: string) => `${n > 0 ? "+" : ""}${n} ${label}`;

    if (freqAdd !== 0) {
      // apply_stats: frequency G units → APS via ÷100
      const sustained = gFrequencyToAps(freqAdd) * uptime;
      frequencyBonus += sustained;
      const dps = hitDamage * sustained;
      if (dps !== 0) lineDps += dps;
      effectParts.push(signed(freqAdd, "frequency"));
    }

    if (outputAdd !== 0 && baseOutput > 0) {
      const mult = 1 + (outputAdd / baseOutput) * uptime;
      attackMultiplier *= mult;
      const dps = autoAttackDps * (mult - 1);
      if (dps !== 0) lineDps += dps;
      effectParts.push(signed(outputAdd, "output"));
    }

    if (courageAdd !== 0 || mcourageAdd !== 0 || pcourageAdd !== 0) {
      courageBonus += courageAdd * uptime;
      mcourageBonus += mcourageAdd * uptime;
      pcourageBonus += pcourageAdd * uptime;
      if (courageAdd !== 0) effectParts.push(signed(courageAdd, "courage"));
      if (mcourageAdd !== 0) effectParts.push(signed(mcourageAdd, "mcourage"));
      if (pcourageAdd !== 0) effectParts.push(signed(pcourageAdd, "pcourage"));
    }

    // Defensive / mobility from G.conditions (e.g. warcry armor+resistance+speed).
    // Outgoing DPS only uses frequency/output; Incoming applies armor/resistance separately.
    if (armorAdd !== 0) effectParts.push(signed(armorAdd, "armor"));
    if (resistanceAdd !== 0) effectParts.push(signed(resistanceAdd, "resistance"));
    if (speedAdd !== 0) effectParts.push(signed(speedAdd, "speed"));

    if (effectParts.length > 0) {
      lines.push({
        key: `skill:${key}`,
        label: skill.name ?? key,
        dps: lineDps,
        detail: `${effectParts.join(" · ")} · ${uptimeDetail}`,
      });
    }

    if (mpCostAdd !== 0) {
      attackMpCostDelta += mpCostAdd * uptime;
      lines.push({
        key: `skill:${key}:mp_cost`,
        label: skill.name ?? key,
        dps: 0,
        detail: `${mpCostAdd > 0 ? "+" : ""}${mpCostAdd} attack mp_cost · ${uptimeDetail}`,
      });
    }
  }

  return {
    frequencyBonus,
    attackMultiplier,
    courageBonus,
    mcourageBonus,
    pcourageBonus,
    attackMpCostDelta,
    lines,
  };
}

export type PoisonousBuffOptions = {
  classKey?: string;
  playerLevel?: number;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  assumeConsumables?: boolean;
  inventory?: string[];
  useSkillRotation?: boolean;
};

/** Sustained uptime for rogue pcoat → poisonous (attacks apply poison while active). */
export function estimatePoisonousBuffUptime(G: CustomGData, options: PoisonousBuffOptions): number {
  if (!options.useSkillRotation || options.classKey !== "rogue") return 0;

  const skill = G.skills.pcoat;
  if (!skill) return 0;
  if (skill.level != null && skill.level > (options.playerLevel ?? 80)) return 0;
  if (
    !skillConsumeRequirementsMet(skill, {
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
    })
  ) {
    return 0;
  }

  const castMp = resolveSkillCastMpCost(
    "pcoat",
    skill,
    options.playerAttackMpCost ?? 1,
    options.mpReduction ?? 0,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) return 0;

  const cond = G.conditions?.poisonous;
  const durationMs = cond?.duration ?? skill.duration ?? 5000;
  const cooldownMs = skill.cooldown ?? 50000;
  return buffUptime(durationMs, cooldownMs);
}

/** Shared entry for formulation + event sim (returns 0 when rotation is off). */
export function poisonousBuffUptimeFromSimOptions(
  G: CustomGData,
  options: PoisonousBuffOptions | undefined,
  skillRotationOn: boolean,
): number {
  if (!skillRotationOn || !options?.classKey) return 0;
  return estimatePoisonousBuffUptime(G, { ...options, useSkillRotation: true });
}

export type PoisonousBuffSchedule = {
  cooldownMs: number;
  durationMs: number;
};

/** Event-sim schedule for pcoat self-buff (null when unavailable). */
export function poisonousBuffSchedule(
  G: CustomGData,
  options: PoisonousBuffOptions,
): PoisonousBuffSchedule | null {
  const uptime = estimatePoisonousBuffUptime(G, options);
  if (uptime <= 0) return null;
  const skill = G.skills.pcoat;
  if (!skill) return null;
  const cond = G.conditions?.poisonous;
  return {
    cooldownMs: skill.cooldown ?? 50000,
    durationMs: cond?.duration ?? skill.duration ?? 5000,
  };
}
