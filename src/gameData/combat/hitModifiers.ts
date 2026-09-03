import { damageMultiplier } from "./damageMultiplier";
import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";
import { channelMpForSkillCast } from "./skillMpChannel";
import { skillHitsPerCast } from "./skillMpCost";
import { skillReflectionCommenceAttack } from "./skillDamageMultipliers";
import type { CombatEntity } from "./types";
import { SERVER_EVASION_CAP } from "./serverCombatOverrides";

export type HitTarget = Pick<
  CombatEntity,
  "armor" | "resistance" | "evasion" | "for" | "firesistance" | "avoidance" | "incdmgamp"
> & {
  /** Remaining HP for lethal-hit condition guards (complete_attack). */
  hp?: number;
  "1hp"?: boolean;
};

export function targetHasOneHp(target: { "1hp"?: boolean }): boolean {
  return Boolean(target["1hp"]);
}

/**
 * Physical hit chance after target evasion.
 * Server caps *player* evasion at 50 in calculate_player_stats; monster evasion is uncapped.
 * `attackerIsPlayer`: true when the attacker is a player (target may be a monster — no cap).
 */
export function evasionHitFactor(
  source: Pick<CombatEntity, "damage_type">,
  target: HitTarget,
  attackerIsPlayer = true,
): number {
  if (source.damage_type !== "physical") return 1;
  const evasion = target.evasion ?? 0;
  if (evasion <= 0) return 1;
  // Cap only when the defender is a player (monster → player).
  const capped = attackerIsPlayer ? evasion : Math.min(SERVER_EVASION_CAP, evasion);
  return 1 - capped / 100;
}

/** Player vs target with FOR stat (server: damage_multiplier(target.for * 5)). */
export function targetFortitudeMult(target: HitTarget, attackerIsPlayer = true): number {
  if (!attackerIsPlayer || !target.for || target.for <= 0) return 1;
  return damageMultiplier(target.for * 5);
}

/** Scale applied to *existing* burn intensity on stack refresh (server add_condition burned). New hit intensity is unscaled; resist land uses conditionApplyChance. */
export function burnResistanceScale(target: HitTarget): number {
  const res = target.firesistance ?? 0;
  return Math.max(0, 1 - res / 100);
}

/**
 * Lifesteal / manasteal per hit (server: ceil(min(attack, target.hp) * pct / 100)).
 * Manasteal is clamped to remaining target.mp when provided (server complete_attack).
 */
export function onHitSustain(
  source: Pick<CombatEntity, "lifesteal" | "manasteal">,
  hitDamage: number,
  targetHp?: number,
  targetMp?: number,
): { lifestealHp: number; manastealMp: number; targetMpRemaining?: number } {
  const cap = targetHp != null ? Math.min(hitDamage, Math.max(0, targetHp)) : hitDamage;
  const lifestealHp =
    source.lifesteal && source.lifesteal > 0 ? Math.ceil((cap * source.lifesteal) / 100) : 0;
  let manastealMp =
    source.manasteal && source.manasteal > 0 ? Math.ceil((cap * source.manasteal) / 100) : 0;
  let targetMpRemaining: number | undefined;
  if (targetMp != null) {
    manastealMp = Math.min(Math.max(0, targetMp), manastealMp);
    targetMpRemaining = Math.max(0, targetMp - manastealMp);
  }
  return { lifestealHp, manastealMp, targetMpRemaining };
}

/** Rogue passive: attack gains +stack on each hit (capped at G.skills.stack.max). */
export const ROGUE_STACK_MAX_DEFAULT = 2000;

/** Cap from G.skills.stack.max when available. */
export function rogueStackMaxFromG(G?: { skills?: { stack?: { max?: number } } }): number {
  const max = G?.skills?.stack?.max;
  return typeof max === "number" && max > 0 ? max : ROGUE_STACK_MAX_DEFAULT;
}

/** @deprecated Prefer rogueStackMaxFromG(G); kept for call sites without G. */
export const ROGUE_STACK_MAX = ROGUE_STACK_MAX_DEFAULT;

export function rogueStackBonusAtHit(hitIndex: number, stackMax = ROGUE_STACK_MAX_DEFAULT): number {
  if (hitIndex <= 0) return 0;
  return Math.min(stackMax, hitIndex);
}

/** Average rogue stack bonus over n consecutive hits. */
export function averageRogueStackBonus(
  hitCount: number,
  stackMax = ROGUE_STACK_MAX_DEFAULT,
): number {
  if (hitCount <= 0) return 0;
  const n = Math.min(stackMax, hitCount);
  return (n + 1) / 2;
}

export function buildSustainLines(
  source: Pick<CombatEntity, "lifesteal" | "manasteal">,
  hitDamage: number,
  frequency: number,
  targetHp?: number,
  options?: { targetMp?: number; durationMs?: number },
): { key: string; label: string; perSecond: number; detail: string }[] {
  const { lifestealHp, manastealMp } = onHitSustain(source, hitDamage, targetHp);
  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  if (lifestealHp > 0 && source.lifesteal) {
    lines.push({
      key: "lifesteal",
      label: "Lifesteal",
      perSecond: lifestealHp * frequency,
      detail: `${source.lifesteal}% of damage dealt`,
    });
  }
  if (manastealMp > 0 && source.manasteal) {
    const uncappedPerSecond = manastealMp * frequency;
    let perSecond = uncappedPerSecond;
    let detail = `${source.manasteal}% of damage dealt`;
    const pool = options?.targetMp;
    const durationMs = options?.durationMs ?? 30_000;
    if (pool != null && pool >= 0 && durationMs > 0) {
      const seconds = durationMs / 1000;
      const uncappedTotal = uncappedPerSecond * seconds;
      const cappedTotal = Math.min(uncappedTotal, pool);
      perSecond = cappedTotal / seconds;
      detail =
        pool < uncappedTotal
          ? `${source.manasteal}% · capped by monster MP ${pool}`
          : `${source.manasteal}% of damage dealt · monster MP ${pool}`;
    }
    if (perSecond > 0) {
      lines.push({
        key: "manasteal",
        label: "Manasteal",
        perSecond,
        detail,
      });
    }
  }
  return lines;
}

/**
 * Server copies lifesteal/manasteal onto info only when `info.procs`
 * (`!attacker.is_player || G.skills[atype].procs`). Formulation should sum
 * sustain over that hit schedule, not autos alone.
 * Splash secondaries also steal (complete_attack loops every splash target).
 */
export function buildSustainLinesFromProcHits(
  source: Pick<CombatEntity, "lifesteal" | "manasteal">,
  hits: ReadonlyArray<{ hitDamage: number }>,
  durationMs: number,
  targetHp?: number,
  options?: {
    targetMp?: number;
    /** Splash secondary sustain (complete_attack steals on splash targets too). */
    splashSecondaries?: ReadonlyArray<{
      factor: number;
      avoidFactor: number;
      oneHp?: boolean;
    }>;
    splashTargetHp?: number;
    splashTargetMp?: number;
  },
): { key: string; label: string; perSecond: number; detail: string }[] {
  if (durationMs <= 0 || hits.length === 0) return [];
  let mpPool = options?.targetMp;
  let hpPool = targetHp;
  let hpTotal = 0;
  let mpTotal = 0;
  const splashSecondaries = options?.splashSecondaries ?? [];
  const splashHpPools =
    splashSecondaries.length > 0
      ? Array.from({ length: splashSecondaries.length }, () => options?.splashTargetHp ?? targetHp)
      : [];
  const splashMpPools =
    splashSecondaries.length > 0
      ? Array.from(
          { length: splashSecondaries.length },
          () => options?.splashTargetMp ?? options?.targetMp,
        )
      : [];
  let splashHitCount = 0;
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const sustain = onHitSustain(source, hit.hitDamage, hpPool, mpPool);
    hpTotal += sustain.lifestealHp;
    mpTotal += sustain.manastealMp;
    if (sustain.targetMpRemaining != null) {
      mpPool = sustain.targetMpRemaining;
    }
    if (hpPool != null && hpPool > 0) {
      hpPool = Math.max(0, hpPool - hit.hitDamage);
    }
    for (let s = 0; s < splashSecondaries.length; s++) {
      const row = splashSecondaries[s];
      if (!row || row.factor <= 0 || row.avoidFactor <= 0) continue;
      // Same as splashSecondaryHitDamage — keep inline to avoid import cycle with splashSecondary.
      const rawSplash =
        hit.hitDamage <= 0 || row.factor <= 0
          ? 0
          : row.oneHp
          ? 1
          : Math.ceil(hit.hitDamage * row.factor) || 0;
      const splashDmg = rawSplash * row.avoidFactor;
      if (splashDmg <= 0) continue;
      splashHitCount += 1;
      const splashSustain = onHitSustain(source, splashDmg, splashHpPools[s], splashMpPools[s]);
      hpTotal += splashSustain.lifestealHp;
      mpTotal += splashSustain.manastealMp;
      if (splashSustain.targetMpRemaining != null) {
        splashMpPools[s] = splashSustain.targetMpRemaining;
      }
      const pool = splashHpPools[s];
      if (pool != null && pool > 0) {
        splashHpPools[s] = Math.max(0, pool - splashDmg);
      }
    }
  }
  const seconds = durationMs / 1000;
  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  const hitNote =
    splashHitCount > 0
      ? `${hits.length} procs + ${splashHitCount} splash hits`
      : `${hits.length} procs hits`;
  if (hpTotal > 0 && source.lifesteal) {
    lines.push({
      key: "lifesteal",
      label: "Lifesteal",
      perSecond: hpTotal / seconds,
      detail: `${source.lifesteal}% of damage dealt · ${hitNote}`,
    });
  }
  if (mpTotal > 0 && source.manasteal) {
    const pool = options?.targetMp;
    let detail = `${source.manasteal}% of damage dealt · ${hitNote}`;
    if (pool != null && pool >= 0) {
      detail =
        mpPool === 0
          ? `${source.manasteal}% · capped by monster MP ${pool}`
          : `${source.manasteal}% of damage dealt · monster MP ${pool}`;
    }
    lines.push({
      key: "manasteal",
      label: "Manasteal",
      perSecond: mpTotal / seconds,
      detail,
    });
  }
  return lines;
}

export function stunDebuffLine(
  source: Pick<CombatEntity, "stun" | "damage_type">,
): { key: string; label: string; detail: string } | null {
  if (!source.stun || source.stun <= 0 || source.damage_type !== "physical") return null;
  return {
    key: "stunned",
    label: "Stun",
    detail: `${source.stun}% proc · 2s stun on target`,
  };
}

/** Expected self-damage per second when magical attacks reflect off target. */
export function outgoingReflectionRisk(
  source: Pick<CombatEntity, "damage_type">,
  target: { reflection?: number },
  hitDamage: number,
  frequency: number,
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "magical" || !target.reflection || target.reflection <= 0) {
    return null;
  }
  const chance = Math.min(100, target.reflection) / 100;
  const perSecond = hitDamage * frequency * chance;
  if (perSecond <= 0) return null;
  return {
    perSecond,
    detail: `${target.reflection}% of magical hits reflect (~${hitDamage.toFixed(0)} dmg)`,
  };
}

/**
 * Reflection risk with per-skill commence_attack (cburst channel MP, weapon magical skills, …).
 */
export function outgoingReflectionRiskBlended(
  G: CustomGData,
  source: Pick<CombatEntity, "damage_type" | "attack">,
  target: { reflection?: number },
  attackBeforeMitigation: number,
  autoFrequency: number,
  skillLines?: { key: string; dps: number }[],
  splashTargetCount = 0,
  playerMp?: number,
): { perSecond: number; detail: string } | null {
  if (source.damage_type !== "magical" || !target.reflection || target.reflection <= 0) {
    return null;
  }
  const chance = Math.min(100, target.reflection) / 100;
  let perSecond = 0;
  if (autoFrequency > 0 && attackBeforeMitigation > 0) {
    perSecond += attackBeforeMitigation * autoFrequency * chance;
  }

  if (skillLines) {
    for (const line of skillLines) {
      if (!line.key.startsWith("skill:") || line.dps <= 0) continue;
      const skillKey = line.key.slice("skill:".length);
      const skill = gSkill(G, skillKey);
      if (!skill || skill.share === "attack" || skill.share === "quickpunch") continue;
      if (skill.damage_type !== "magical") continue;
      const cooldownMs = skill.cooldown;
      if (!cooldownMs || cooldownMs <= 0) continue;
      const channelMp = playerMp != null ? channelMpForSkillCast(skillKey, playerMp) : undefined;
      const commence = skillReflectionCommenceAttack(
        G,
        skillKey,
        attackBeforeMitigation,
        source.attack ?? attackBeforeMitigation,
        { channelMp, splashTargetCount },
      );
      if (commence <= 0) continue;
      const freq = (1000 / cooldownMs) * skillHitsPerCast(G, skillKey, splashTargetCount);
      perSecond += commence * freq * chance;
    }
  }

  if (perSecond <= 0) return null;
  return {
    perSecond,
    detail: `${target.reflection}% reflect · auto ~${attackBeforeMitigation.toFixed(
      0,
    )}/hit + skill commence (magical)`,
  };
}

/** Magical hits reflected by the defender deal 0 to the target (complete_attack early return). */
export function incomingReflectionFactor(
  attacker: Pick<CombatEntity, "damage_type">,
  defender: Pick<CombatEntity, "reflection">,
): number {
  if (attacker.damage_type !== "magical" || !defender.reflection) return 1;
  return 1 - Math.min(100, defender.reflection) / 100;
}

/** Attacker miss chance (reduces hit rate). */
export function missHitFactor(source: Pick<CombatEntity, "miss">): number {
  if (!source.miss || source.miss <= 0) return 1;
  return 1 - Math.min(100, source.miss) / 100;
}

/** Target avoidance (separate from evasion; applies to all damage types). */
export function avoidanceHitFactor(target: HitTarget): number {
  if (!target.avoidance || target.avoidance <= 0) return 1;
  return 1 - Math.min(100, target.avoidance) / 100;
}

/** Target damage taken amplifier (cursed +20% → incdmgamp 20). */
export function incDmgAmpMult(target: HitTarget): number {
  if (!target.incdmgamp || target.incdmgamp <= 0) return 1;
  return (100 + target.incdmgamp) / 100;
}

/** Hit rate from timed rotation skill lines (G.skills[key].cooldown). */
export function skillLineHitFrequency(
  G: CustomGData,
  lines: { key: string; dps: number }[] | undefined,
  options?: {
    onlyProccing?: boolean;
    onlyPhysical?: boolean;
    onlyMagical?: boolean;
    splashTargetCount?: number;
  },
): number {
  if (!lines) return 0;
  let freq = 0;
  for (const line of lines) {
    if (!line.key.startsWith("skill:") || line.dps <= 0) continue;
    const skillKey = line.key.slice("skill:".length);
    const skill = gSkill(G, skillKey);
    if (options?.onlyProccing && !skill?.procs) continue;
    if (options?.onlyPhysical) {
      if (skill?.share === "attack" || skill?.share === "quickpunch") continue;
      const damageType = skill?.damage_type ?? "physical";
      if (damageType !== "physical") continue;
    }
    if (options?.onlyMagical) {
      if (skill?.share === "attack" || skill?.share === "quickpunch") continue;
      if (skill?.damage_type !== "magical") continue;
    }
    const cooldownMs = skill?.cooldown;
    if (cooldownMs && cooldownMs > 0) {
      const hitsPerCast =
        options?.splashTargetCount != null
          ? skillHitsPerCast(G, skillKey, options.splashTargetCount)
          : 1;
      freq += (1000 / cooldownMs) * hitsPerCast;
    }
  }
  return freq;
}

export function damagingSkillLineHitFrequency(
  G: CustomGData,
  lines: { key: string; dps: number }[] | undefined,
  splashTargetCount = 0,
): number {
  return skillLineHitFrequency(G, lines, { splashTargetCount });
}

/**
 * Hit rate from rotation lines where G.skills[key].procs (server complete_attack putrid guard).
 * Autos always proc; non-proccing skills (burst, purify, …) do not refresh putrid.
 */
export function proccingSkillLineHitFrequency(
  G: CustomGData,
  lines: { key: string; dps: number }[] | undefined,
  splashTargetCount = 0,
): number {
  return skillLineHitFrequency(G, lines, { onlyProccing: true, splashTargetCount });
}

/** Timed rotation physical skill hits (excludes attack/quickpunch share). */
export function physicalSkillLineHitFrequency(
  G: CustomGData,
  lines: { key: string; dps: number }[] | undefined,
  splashTargetCount = 0,
): number {
  return skillLineHitFrequency(G, lines, { onlyPhysical: true, splashTargetCount });
}

/** Timed rotation magical skill hits (excludes attack/quickpunch share and pure). */
export function magicalSkillLineHitFrequency(
  G: CustomGData,
  lines: { key: string; dps: number }[] | undefined,
  splashTargetCount = 0,
): number {
  return skillLineHitFrequency(G, lines, { onlyMagical: true, splashTargetCount });
}

/** Magical hit rate for reflection risk (autos + timed magical skills). */
export function outgoingReflectionHitFrequency(
  G: CustomGData,
  source: Pick<CombatEntity, "damage_type">,
  autoFrequency: number,
  skillLines?: { key: string; dps: number }[],
  splashTargetCount = 0,
): number {
  let freq = 0;
  if (source.damage_type === "magical") {
    freq += autoFrequency;
  }
  freq += magicalSkillLineHitFrequency(G, skillLines, splashTargetCount);
  return freq;
}

/** Auto frequency plus proccing skill hits — server putrid applies on info.procs hits only. */
export function proccingPlayerHitFrequency(
  G: CustomGData,
  autoFrequency: number,
  skillLines: { key: string; dps: number }[] | undefined,
  splashTargetCount = 0,
  attackShareSkillKey?: string,
): number {
  let autoProcFrequency = autoFrequency;
  if (attackShareSkillKey) {
    const skill = gSkill(G, attackShareSkillKey);
    if (!skill?.procs) {
      autoProcFrequency = 0;
    } else {
      autoProcFrequency =
        autoFrequency * skillHitsPerCast(G, attackShareSkillKey, splashTargetCount);
    }
  }
  return autoProcFrequency + proccingSkillLineHitFrequency(G, skillLines, splashTargetCount);
}

export function rogueStackDpsBoost(args: {
  classKey?: string;
  frequency: number;
  hitDamage: number;
  sourceAttack: number;
  simDurationMs: number;
  /** Cap from G.skills.stack.max. */
  stackMax?: number;
  /** Damaging skill casts per second (quickstab, shadowstrike, etc.). */
  additionalHitFrequency?: number;
}): { dps: number; detail: string } | null {
  const totalFreq = args.frequency + (args.additionalHitFrequency ?? 0);
  if (args.classKey !== "rogue" || totalFreq <= 0 || args.hitDamage <= 0) return null;
  const stackMax = args.stackMax ?? ROGUE_STACK_MAX_DEFAULT;
  const hits = totalFreq * (args.simDurationMs / 1000);
  const avgBonus = averageRogueStackBonus(Math.floor(hits), stackMax);
  const hitMult = args.hitDamage / Math.max(1, args.sourceAttack);
  const dps = avgBonus * hitMult * totalFreq;
  if (dps <= 0) return null;
  const skillNote =
    (args.additionalHitFrequency ?? 0) > 0
      ? ` (autos + ${args.additionalHitFrequency!.toFixed(1)}/s skills)`
      : "";
  return {
    dps,
    detail: `~${avgBonus.toFixed(0)} bonus dmg/hit avg over ${Math.floor(
      hits,
    )} hits${skillNote} (cap ${stackMax})`,
  };
}
