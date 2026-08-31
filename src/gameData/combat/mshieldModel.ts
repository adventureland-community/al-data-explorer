import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, conditionLabel } from "./gConditions";

/** Server reserves 200 MP while mshield is active (complete_attack). */
export const MSHIELD_MP_RESERVE_SERVER = 200;

/** HP absorbed per MP spent; level tiers from server complete_attack. */
export function mshieldDamagePerMp(playerLevel: number): number {
  if (playerLevel > 99) return 3;
  if (playerLevel > 89) return 2.4;
  if (playerLevel > 79) return 2;
  if (playerLevel > 69) return 1.75;
  return 1.5;
}

/** One hit through mana shield; mirrors server complete_attack mshield block. */
export function mshieldAbsorbHit(
  attack: number,
  playerMp: number,
  playerLevel: number,
): { hpDamage: number; mpAfter: number; mpSpent: number; hpAbsorbed: number } {
  if (attack <= 0 || playerMp <= MSHIELD_MP_RESERVE_SERVER) {
    return { hpDamage: attack, mpAfter: playerMp, mpSpent: 0, hpAbsorbed: 0 };
  }

  const damagePerMp = mshieldDamagePerMp(playerLevel);
  const maxMp = playerMp - MSHIELD_MP_RESERVE_SERVER;
  const maxHp = Math.ceil(maxMp * damagePerMp);

  if (maxHp < attack) {
    return {
      hpDamage: attack - maxHp,
      mpAfter: MSHIELD_MP_RESERVE_SERVER,
      mpSpent: maxMp,
      hpAbsorbed: maxHp,
    };
  }

  const mpSpent = Math.floor(attack / damagePerMp);
  return {
    hpDamage: 0,
    mpAfter: playerMp - mpSpent,
    mpSpent,
    hpAbsorbed: attack,
  };
}

export type PeriodicIncomingHit = {
  damage: number;
  intervalMs: number;
  /** Source key for debugging (auto, mability:zap, …). */
  key?: string;
};

export function simulateMshieldIncomingTimeline(options: {
  hits: PeriodicIncomingHit[];
  playerHp: number;
  playerMp: number;
  playerLevel: number;
  maxDurationMs?: number;
  /** MP restored per second (e.g. MP potion sustain). */
  mpRegenPerSec?: number;
  playerMaxMp?: number;
}): {
  secondsToDeath: number | null;
  avgHpDps: number;
  mpDrainPerSec: number;
  hpAbsorbedPerSec: number;
  firstAutoHpDamage: number | null;
  simDurationMs: number;
} {
  const {
    hits,
    playerHp,
    playerMp,
    playerLevel,
    maxDurationMs = 120_000,
    mpRegenPerSec = 0,
    playerMaxMp,
  } = options;
  if (playerHp <= 0 || hits.length === 0) {
    return {
      secondsToDeath: null,
      avgHpDps: 0,
      mpDrainPerSec: 0,
      hpAbsorbedPerSec: 0,
      firstAutoHpDamage: null,
      simDurationMs: 0,
    };
  }

  const sources = hits
    .filter((h) => h.damage > 0 && h.intervalMs > 0)
    .map((h) => ({ ...h, nextAt: 0 }));

  let hp = playerHp;
  let mp = playerMp;
  const maxMp = playerMaxMp ?? playerMp;
  let t = 0;
  let lastMpRegenAt = 0;
  const mpRegenPerMs = mpRegenPerSec / 1000;

  const applyMpRegen = (toMs: number) => {
    if (mpRegenPerMs <= 0 || toMs <= lastMpRegenAt) return;
    const gained = (toMs - lastMpRegenAt) * mpRegenPerMs;
    mp = Math.min(maxMp, mp + gained);
    lastMpRegenAt = toMs;
  };

  let totalHpDamage = 0;
  let totalMpSpent = 0;
  let totalHpAbsorbed = 0;
  let deathAt: number | null = null;
  let firstAutoHpDamage: number | null = null;

  while (t <= maxDurationMs && hp > 0 && sources.length > 0) {
    const nextAt = Math.min(...sources.map((s) => s.nextAt));
    if (nextAt > maxDurationMs) break;
    applyMpRegen(nextAt);
    t = nextAt;

    for (const src of sources) {
      while (src.nextAt <= t && hp > 0) {
        const absorbed = mshieldAbsorbHit(src.damage, mp, playerLevel);
        hp -= absorbed.hpDamage;
        mp = absorbed.mpAfter;
        totalHpDamage += absorbed.hpDamage;
        totalMpSpent += absorbed.mpSpent;
        totalHpAbsorbed += absorbed.hpAbsorbed;
        if (firstAutoHpDamage === null && src.key === "auto") {
          firstAutoHpDamage = absorbed.hpDamage;
        }
        if (hp <= 0) {
          deathAt = t;
          break;
        }
        src.nextAt += src.intervalMs;
      }
      if (deathAt != null) break;
    }
  }

  const simDurationMs = deathAt ?? maxDurationMs;
  const simSec = simDurationMs / 1000;
  return {
    secondsToDeath: deathAt != null ? deathAt / 1000 : null,
    avgHpDps: simSec > 0 ? totalHpDamage / simSec : 0,
    mpDrainPerSec: simSec > 0 ? totalMpSpent / simSec : 0,
    hpAbsorbedPerSec: simSec > 0 ? totalHpAbsorbed / simSec : 0,
    firstAutoHpDamage,
    simDurationMs,
  };
}

export function mshieldBuffLine(G: CustomGData, detail: string): {
  key: string;
  label: string;
  detail: string;
} {
  return {
    key: "mshield",
    label: conditionLabel(G, "mshield"),
    detail,
  };
}

/** Paladin toggle skill — assumed on during skill rotation unless opted out. */
export function paladinMshieldEligible(G: CustomGData, classKey?: string): boolean {
  if (classKey !== "paladin") return false;
  const skill = G.skills?.mshield;
  return Boolean(skill?.toggle && skill.condition === "mshield");
}
