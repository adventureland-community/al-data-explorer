import { physicalSkillLineHitFrequency } from "./hitModifiers";
import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";
import { skillCommenceIAttack, skillScaledCommenceAttack } from "./skillDamageMultipliers";
import { skillHitsPerCast } from "./skillMpCost";
import type { CombatEntity, DamageType } from "./types";

/** Server fear attack multipliers (calculate_player_stats). */
export function fearAttackMultiplier(fear: number): number {
  if (fear > 2) return 0.2;
  if (fear > 1) return 0.4;
  if (fear > 0) return 0.6;
  return 1;
}

/**
 * Fear stacks from targets beyond courage for the target's damage type.
 * splashTargetCount models extra mobs of the same type as the primary.
 */
export function fearFromTargetPack(args: {
  splashTargetCount: number;
  targetDamageType: DamageType;
  courage?: number;
  mcourage?: number;
  pcourage?: number;
}): { fear: number; courageBudget: number; targetCount: number } {
  const targetCount = 1 + Math.max(0, args.splashTargetCount);
  let courageBudget = 0;
  switch (args.targetDamageType) {
    case "physical":
      courageBudget = args.courage ?? 0;
      break;
    case "magical":
      courageBudget = args.mcourage ?? 0;
      break;
    case "pure":
      courageBudget = args.pcourage ?? 0;
      break;
    default: {
      const _exhaustive: never = args.targetDamageType;
      return _exhaustive;
    }
  }
  return {
    fear: Math.max(0, targetCount - courageBudget),
    courageBudget,
    targetCount,
  };
}

/** Rogue invis: first hit after re-stealth deals 1.25× (reuse_cooldown starts on reveal). */
export const INVIS_SNEAK_MULTIPLIER = 1.25;
export const INVIS_REUSE_COOLDOWN_MS = 12_000;

/**
 * Sustained DPS from periodic sneak hits (autos or skills that reveal invis).
 * Extra damage per cycle = (1.25 − 1) × hitDamage every reuse_cooldown.
 * Event sim also applies this to skill casts (halt keeps ×1.25 across AoE hits).
 */
export function estimateInvisSneakDps(args: {
  classKey?: string;
  useSkillRotation?: boolean;
  hitDamage: number;
  reuseCooldownMs?: number;
}): { dps: number; detail: string } | null {
  if (!args.useSkillRotation || args.classKey !== "rogue") return null;
  if (args.hitDamage <= 0) return null;
  const cd = args.reuseCooldownMs ?? INVIS_REUSE_COOLDOWN_MS;
  if (cd <= 0) return null;
  const bonusPerHit = args.hitDamage * (INVIS_SNEAK_MULTIPLIER - 1);
  const dps = (bonusPerHit * 1000) / cd;
  if (dps <= 0) return null;
  return {
    dps,
    detail: `${INVIS_SNEAK_MULTIPLIER}× sneak on reveal every ${(cd / 1000).toFixed(
      0,
    )}s (autos or skills; halt AoE keeps buff)`,
  };
}

/** Melee range threshold for dreturn (server: attacker.range < 75). */
export const DRETURN_MELEE_RANGE = 75;

/** Physical melee hit rate for dreturn (autos + timed physical skills). */
export function outgoingDreturnHitFrequency(
  G: CustomGData,
  source: Pick<CombatEntity, "damage_type" | "range">,
  autoFrequency: number,
  skillLines?: { key: string; dps: number }[],
  splashTargetCount = 0,
): number {
  if ((source.range ?? 0) >= DRETURN_MELEE_RANGE) return 0;
  let freq = 0;
  if (source.damage_type === "physical") {
    freq += autoFrequency;
  }
  freq += physicalSkillLineHitFrequency(G, skillLines, splashTargetCount);
  return freq;
}

/** Self-damage from one physical melee hit vs dreturn (complete_attack i_attack × dreturn%). */
export function dreturnSelfDamagePerHit(
  source: Pick<CombatEntity, "range"> & { "1hp"?: boolean },
  target: { dreturn?: number },
  iAttack: number,
): number {
  if (source["1hp"]) return 0;
  if ((source.range ?? 0) >= DRETURN_MELEE_RANGE) return 0;
  const dreturn = target.dreturn ?? 0;
  if (dreturn <= 0 || iAttack <= 0) return 0;
  return Math.ceil((iAttack * dreturn) / 100);
}

/** Scale auto i_attack to a timed skill's commence_attack base. */
export function skillDreturnIAttack(
  G: CustomGData,
  skillKey: string,
  attackBeforeMitigation: number,
  sourceAttack: number,
): number {
  if (sourceAttack <= 0 || attackBeforeMitigation <= 0) return 0;
  const commence = skillCommenceIAttack(G, skillKey, sourceAttack);
  return skillScaledCommenceAttack(attackBeforeMitigation, sourceAttack, commence);
}

/**
 * Dreturn risk with per-skill commence_attack i_attack (cleave 0.5× expected, quickstab mult, …).
 */
export function outgoingDreturnRiskBlended(
  G: CustomGData,
  source: Pick<CombatEntity, "damage_type" | "attack" | "range">,
  target: { dreturn?: number },
  attackBeforeMitigation: number,
  autoFrequency: number,
  skillLines?: { key: string; dps: number }[],
  splashTargetCount = 0,
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "physical") return null;
  if ((source.range ?? 0) >= DRETURN_MELEE_RANGE) return null;
  const dreturn = target.dreturn ?? 0;
  if (dreturn <= 0) return null;

  let perSecond = 0;
  if (autoFrequency > 0) {
    perSecond += dreturnSelfDamagePerHit(source, target, attackBeforeMitigation) * autoFrequency;
  }

  if (skillLines) {
    for (const line of skillLines) {
      if (!line.key.startsWith("skill:") || line.dps <= 0) continue;
      const skillKey = line.key.slice("skill:".length);
      const skill = gSkill(G, skillKey);
      if (!skill || skill.share === "attack" || skill.share === "quickpunch") continue;
      if ((skill.damage_type ?? "physical") !== "physical") continue;
      const cooldownMs = skill.cooldown;
      if (!cooldownMs || cooldownMs <= 0) continue;
      const skillIAttack = skillDreturnIAttack(G, skillKey, attackBeforeMitigation, source.attack);
      const perHit = dreturnSelfDamagePerHit(source, target, skillIAttack);
      if (perHit <= 0) continue;
      const freq = (1000 / cooldownMs) * skillHitsPerCast(G, skillKey, splashTargetCount);
      perSecond += perHit * freq;
    }
  }

  if (perSecond <= 0) return null;
  const samplePerHit = dreturnSelfDamagePerHit(source, target, attackBeforeMitigation);
  return {
    perSecond,
    detail: `${dreturn}% dreturn · auto ~${samplePerHit}/hit + skill i_attack (range < ${DRETURN_MELEE_RANGE})`,
  };
}

/**
 * Damage return risk: ceil(pre-mitigation-ish hit × dreturn%) when physical melee.
 * Server uses i_attack (pre-defense) × dreturn/100.
 */
export function outgoingDreturnRisk(
  source: Pick<CombatEntity, "damage_type" | "attack" | "range">,
  target: { dreturn?: number },
  frequency: number,
  options?: { attackBeforeMitigation?: number },
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "physical") return null;
  if ((source.range ?? 0) >= DRETURN_MELEE_RANGE) return null;
  const dreturn = target.dreturn ?? 0;
  if (dreturn <= 0 || frequency <= 0) return null;
  const base = options?.attackBeforeMitigation ?? source.attack;
  if (base <= 0) return null;
  const perHit = Math.ceil((base * dreturn) / 100);
  const perSecond = perHit * frequency;
  return {
    perSecond,
    detail: `${dreturn}% dreturn · ~${perHit} self-dmg/hit (range < ${DRETURN_MELEE_RANGE})`,
  };
}

/**
 * Expected DPS dealt back to a melee physical monster when the player has dreturn.
 * Server complete_attack: ceil(i_attack × dreturn/100) if attacker.range < 75
 * (pre-mitigation i_attack; skips 1hp attackers).
 */
export function playerDreturnReturnDps(
  player: { dreturn?: number },
  monster: Pick<
    CombatEntity,
    "attack" | "frequency" | "damage_type" | "range" | "crit" | "critdamage"
  > & { "1hp"?: boolean },
): { dps: number; perHit: number; detail: string } | null {
  if (monster.damage_type !== "physical") return null;
  if ((monster.range ?? 0) >= DRETURN_MELEE_RANGE) return null;
  if (monster["1hp"]) return null;
  const dreturn = player.dreturn ?? 0;
  const frequency = monster.frequency ?? 0;
  let base = monster.attack ?? 0;
  if (dreturn <= 0 || frequency <= 0 || base <= 0) return null;

  if (monster.crit && monster.crit > 0) {
    const critMult = 2 + (monster.critdamage ?? 0) / 100;
    const p = monster.crit / 100;
    base *= 1 + p * (critMult - 1);
  }

  const perHit = Math.ceil((base * dreturn) / 100);
  const dps = perHit * frequency;
  if (dps <= 0) return null;
  return {
    dps,
    perHit,
    detail: `${dreturn}% dreturn · ~${perHit} vs melee (${frequency}/s)`,
  };
}
