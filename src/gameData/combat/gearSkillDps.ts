import type { ItemInfo, ItemKey, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";
import {
  formulationSkillHitMode,
  resolveSkillCompleteAttackHit,
  type SkillCompleteAttackMode,
} from "./completeAttackDamage";
import { type HitDamageTarget } from "./estimateHitDamage";
import { resolveSkillCastMpCost } from "./skillMpCost";
import { skillSlotRequirementsMet } from "./skillRequirements";
import { hostileSkillBlockedByImmunity } from "./targetImmunity";
import type { CombatEntity, CombatSimOptions, DamageType } from "./types";
import { gSkill, type SkillEntry, type SkillKey } from "./gIndexTypes";

export type SlotTimedSkill = {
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
  killMpGain?: (hitDamage: number, targetHpBeforeHit: number) => number | null;
  /** Optional post-roll damage cap (e.g. merchant throw non-lethal). */
  capDealtDamage?: (rolledDamage: number, ctx: { remainingHp: number; oneHp: boolean }) => number;
  /** Merchant throw — item key for post-cast eburn/eheal DoT. */
  throwItemKey?: string;
};

/** Build timed skills for slot-gated casts (zapperzap). */
export function collectSlotGatedTimedSkills(
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options: {
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
  },
  target?: HitDamageTarget,
): SlotTimedSkill[] {
  const skills: SlotTimedSkill[] = [];
  for (const [key, skill] of Object.entries(G.skills) as [SkillKey, SkillEntry][]) {
    if (skill.type !== "skill" || !skill.hostile) continue;
    if (!skill.slot || (skill.slot as unknown[]).length === 0) continue;
    if (skill.class && skill.class.length > 0) continue;
    if (!skill.cooldown || skill.cooldown <= 0) continue;
    if (!skill.damage || skill.damage <= 0) continue;
    if (!skillSlotRequirementsMet(skill, gear)) continue;
    if (target && hostileSkillBlockedByImmunity(G, key, target)) continue;

    const castMp = resolveSkillCastMpCost(
      key,
      skill,
      options.playerAttackMpCost ?? 1,
      options.mpReduction ?? 0,
    );
    if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) continue;

    const fixedAttack = skill.damage;
    const damageType = (skill.damage_type ?? "physical") as DamageType;
    skills.push({
      key,
      label: skill.name ?? key,
      cooldownMs: skill.cooldown,
      procs: Boolean(skill.procs),
      rollDamage: (src, tgt, mode, rng) =>
        resolveSkillCompleteAttackHit({
          firstAttack: fixedAttack,
          damageType,
          // Server always adds attacker apiercing/rpiercing onto info for fixed-damage skills.
          source: src,
          target: tgt,
          rng: rng ?? Math.random,
          mode,
          procs: Boolean(skill.procs),
        }),
    });
  }
  return skills;
}

/**
 * Slot-gated hostile skills usable by any class when the required gear is equipped
 * (e.g. zapperzap with The Zapper ring).
 */
export function estimateSlotGatedSkillDps(
  target: HitDamageTarget,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options: {
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    simOptions?: CombatSimOptions;
    comboMult?: number;
    /** Attacker pierce/crit for complete_attack (server copies onto info). */
    source?: Pick<CombatEntity, "apiercing" | "rpiercing" | "crit" | "critdamage"> &
      Partial<Pick<CombatEntity, "attack" | "frequency" | "damage_type">>;
  },
): { skillDps: number; lines: { key: string; label: string; dps: number; detail?: string }[] } {
  const lines: { key: string; label: string; dps: number; detail?: string }[] = [];
  let skillDps = 0;
  const comboMult = options.comboMult ?? 1;
  const attacker: CombatEntity = {
    attack: 0,
    frequency: 0,
    damage_type: "physical",
    ...options.source,
  };

  for (const skill of collectSlotGatedTimedSkills(G, gear, options, target)) {
    const entry = gSkill(G, skill.key);
    const perHit = skill.rollDamage(
      attacker,
      target,
      formulationSkillHitMode({ comboMult, procs: skill.procs }),
      () => 0.5,
    );
    const dps = (perHit * 1000) / skill.cooldownMs;
    if (dps <= 0) continue;
    skillDps += dps;
    lines.push({
      key: `skill:${skill.key}`,
      label: skill.label,
      dps,
      detail: `${entry?.damage ?? "?"} ${entry?.damage_type ?? "physical"} · ${(
        skill.cooldownMs / 1000
      ).toFixed(2)}s cd (slot skill)`,
    });
  }

  return { skillDps, lines };
}

export type MerchantThrowOptions = {
  classKey?: string;
  playerLevel?: number;
  playerMp?: number;
  playerAttackMpCost?: number;
  mpReduction?: number;
  inventory?: string[];
  assumeConsumables?: boolean;
  throwItem?: string;
  targetImmune?: boolean;
};

/** Resolve thrown item key from explicit choice or inventory (matches estimateThrowSkillDps). */
export function resolveMerchantThrowItemKey(
  G: CustomGData,
  options: Pick<MerchantThrowOptions, "throwItem" | "inventory" | "assumeConsumables">,
): string | null {
  const itemKey =
    options.throwItem ??
    options.inventory?.find((name) => {
      if (name === "essenceoffire" || name === "essenceoflife") return true;
      const item = G.items[name as ItemKey];
      return item && ((item.attack ?? 0) > 0 || (item.armor ?? 0) > 0);
    });
  return itemKey ?? null;
}

/** Server throw: round(random * attack * 15) or round(random * armor * 24). */
export function rollMerchantThrowDamage(
  G: CustomGData,
  itemKey: string,
  rng: () => number,
): number {
  if (itemKey === "essenceoffire" || itemKey === "essenceoflife") return 0;
  const item = G.items[itemKey as ItemKey];
  if (!item) return 0;
  if ((item.attack ?? 0) > 0) {
    return Math.round(rng() * (item.attack as number) * 15);
  }
  if ((item.armor ?? 0) > 0) {
    return Math.round(rng() * (item.armor as number) * 24);
  }
  return 0;
}

/**
 * Server throw instant damage: `target.hp = max(1, target.hp - damage)` after optional
 * `damage = 1` when target has `1hp`. Throws cannot kill.
 */
export function merchantThrowDamageDealt(
  rolledDamage: number,
  targetHp: number,
  oneHp?: boolean,
): number {
  if (targetHp <= 0) return 0;
  const raw = oneHp ? 1 : rolledDamage;
  if (raw <= 0) return 0;
  return Math.min(raw, Math.max(0, targetHp - 1));
}

/** Merchant throw as an event-sim timed skill (raw damage or eburn DoT on essenceoffire). */
export function collectMerchantThrowTimedSkill(
  G: CustomGData,
  options: MerchantThrowOptions,
  target?: HitDamageTarget,
): SlotTimedSkill | null {
  if (options.classKey !== "merchant") return null;
  const skill = G.skills.throw;
  if (!skill || (skill.level != null && (options.playerLevel ?? 80) < skill.level)) {
    return null;
  }

  const castMp = resolveSkillCastMpCost(
    "throw",
    skill,
    options.playerAttackMpCost ?? 1,
    options.mpReduction ?? 0,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) {
    return null;
  }

  const itemKey = resolveMerchantThrowItemKey(G, options);
  if (!itemKey) return null;

  const cooldownMs = skill.cooldown ?? 400;
  const immune = Boolean(options.targetImmune ?? target?.immune);

  const instantThrow = itemKey !== "essenceoffire" && itemKey !== "essenceoflife";

  return {
    key: "throw",
    label: skill.name ?? "throw",
    cooldownMs,
    procs: false,
    throwItemKey: itemKey,
    rollDamage: (_src, tgt, _mode, rng) => {
      if (immune || tgt.immune) return 0;
      if (itemKey === "essenceoffire") return 0;
      if (itemKey === "essenceoflife") return 0;
      return rollMerchantThrowDamage(G, itemKey, rng);
    },
    ...(instantThrow && {
      capDealtDamage: (rolled, ctx) => merchantThrowDamageDealt(rolled, ctx.remainingHp, ctx.oneHp),
    }),
  };
}

/** Merchant throw essenceoflife → G.conditions.eheal HoT on target (reduces net DPS). */
function estimateEssenceOfLifeThrowDps(
  G: CustomGData,
  skill: SkillEntry,
  cooldownMs: number,
  targetImmune?: boolean,
): {
  skillDps: number;
  monsterHealPerSecond: number;
  lines: { key: string; label: string; dps: number; detail?: string }[];
} {
  const eheal = G.conditions?.eheal as
    | { heal?: number; interval?: number; duration?: number; name?: string }
    | undefined;
  const healPerTick = eheal?.heal ?? 0;
  const intervalMs = eheal?.interval ?? 0;
  const durationMs = eheal?.duration ?? 0;
  if (healPerTick <= 0 || intervalMs <= 0 || durationMs <= 0 || cooldownMs <= 0) {
    return { skillDps: 0, monsterHealPerSecond: 0, lines: [] };
  }

  if (targetImmune) {
    return {
      skillDps: 0,
      monsterHealPerSecond: 0,
      lines: [
        {
          key: "skill:throw",
          label: skill.name ?? "throw",
          dps: 0,
          detail: `Throw essenceoflife · ${eheal?.name ?? "eheal"} blocked (immune)`,
        },
      ],
    };
  }

  const healPerSecond = ((healPerTick * 1000) / intervalMs) * Math.min(1, durationMs / cooldownMs);
  return {
    skillDps: -healPerSecond,
    monsterHealPerSecond: healPerSecond,
    lines: [
      {
        key: "skill:throw",
        label: skill.name ?? "throw",
        dps: -healPerSecond,
        detail: `Throw essenceoflife · ${
          eheal?.name ?? "eheal"
        } ${healPerTick}/${intervalMs}ms · heals target · ${(cooldownMs / 1000).toFixed(2)}s cd`,
      },
    ],
  };
}

/**
 * Throw essenceoffire → add_condition(eburn). Sustained DPS is tick rate while refreshed
 * (cd ≪ duration → ~full uptime); immune targets take 0 from the conditions loop.
 */
function estimateEssenceOfFireThrowDps(
  G: CustomGData,
  skill: SkillEntry,
  cooldownMs: number,
  targetImmune?: boolean,
): { skillDps: number; lines: { key: string; label: string; dps: number; detail?: string }[] } {
  const eburn = G.conditions?.eburn as
    | { damage?: number; interval?: number; duration?: number; name?: string }
    | undefined;
  const damage = eburn?.damage ?? 0;
  const intervalMs = eburn?.interval ?? 0;
  const durationMs = eburn?.duration ?? 0;
  if (damage <= 0 || intervalMs <= 0 || durationMs <= 0 || cooldownMs <= 0) {
    return { skillDps: 0, lines: [] };
  }

  if (targetImmune) {
    return {
      skillDps: 0,
      lines: [
        {
          key: "skill:throw",
          label: skill.name ?? "throw",
          dps: 0,
          detail: `Throw essenceoffire · ${eburn?.name ?? "eburn"} blocked (immune)`,
        },
      ],
    };
  }

  const tickDps = (damage * 1000) / intervalMs;
  const uptime = Math.min(1, durationMs / cooldownMs);
  const dps = tickDps * uptime;
  return {
    skillDps: dps,
    lines: [
      {
        key: "skill:throw",
        label: skill.name ?? "throw",
        dps,
        detail: `Throw essenceoffire · ${eburn?.name ?? "eburn"} ${damage}/${intervalMs}ms · ~${(
          uptime * 100
        ).toFixed(0)}% uptime · ${(cooldownMs / 1000).toFixed(2)}s cd`,
      },
    ],
  };
}

/**
 * Merchant throw — server bypasses mitigation and deals
 * round(random * attack * 15) or round(random * armor * 24) from the thrown item.
 * essenceoffire applies G.conditions.eburn DoT instead of instant damage.
 */
export function estimateThrowSkillDps(
  G: CustomGData,
  options: {
    classKey?: string;
    playerLevel?: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    inventory?: string[];
    assumeConsumables?: boolean;
    /** Explicit item to throw; otherwise first inventory item with attack/armor. */
    throwItem?: string;
    /** G.monsters.*.immune — eburn ticks deal 0. */
    targetImmune?: boolean;
  },
): {
  skillDps: number;
  monsterHealPerSecond?: number;
  lines: { key: string; label: string; dps: number; detail?: string }[];
} {
  if (options.classKey !== "merchant") return { skillDps: 0, lines: [] };
  const skill = G.skills.throw;
  if (!skill || (skill.level != null && (options.playerLevel ?? 80) < skill.level)) {
    return { skillDps: 0, lines: [] };
  }

  const castMp = resolveSkillCastMpCost(
    "throw",
    skill,
    options.playerAttackMpCost ?? 1,
    options.mpReduction ?? 0,
  );
  if (castMp > 0 && options.playerMp != null && castMp > options.playerMp) {
    return { skillDps: 0, lines: [] };
  }

  const itemKey = resolveMerchantThrowItemKey(G, options);

  if (!itemKey) {
    return { skillDps: 0, lines: [] };
  }

  const cooldownMs = skill.cooldown ?? 400;

  if (itemKey === "essenceoffire") {
    return estimateEssenceOfFireThrowDps(G, skill, cooldownMs, options.targetImmune);
  }
  if (itemKey === "essenceoflife") {
    return estimateEssenceOfLifeThrowDps(G, skill, cooldownMs, options.targetImmune);
  }

  const item = G.items[itemKey as ItemKey];
  if (!item) return { skillDps: 0, lines: [] };

  let expectedRaw = 0;
  let detailStat = "";
  if ((item.attack ?? 0) > 0) {
    expectedRaw = 0.5 * (item.attack as number) * 15;
    detailStat = `${item.attack} attack → ~${expectedRaw.toFixed(0)} raw`;
  } else if ((item.armor ?? 0) > 0) {
    expectedRaw = 0.5 * (item.armor as number) * 24;
    detailStat = `${item.armor} armor → ~${expectedRaw.toFixed(0)} raw`;
  }
  if (expectedRaw <= 0) return { skillDps: 0, lines: [] };

  const dps = (expectedRaw * 1000) / cooldownMs;
  return {
    skillDps: dps,
    lines: [
      {
        key: "skill:throw",
        label: skill.name ?? "throw",
        dps,
        detail: `Throw ${itemKey} · ${detailStat} · ignores mitigation · non-lethal (min 1 HP) · ${(
          cooldownMs / 1000
        ).toFixed(2)}s cd`,
      },
    ],
  };
}
