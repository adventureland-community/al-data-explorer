import { onHitSustain } from "./hitModifiers";
import { restoreMpUpliftPerConsume } from "./restoreMp";
import {
  potionDefByKey,
  potionRestoreOverMs,
  resolvePotionSimConfig,
  type PotionSimConfig,
} from "./potionsAndElixirs";
import type { CustomGData } from "../../GDataContext";

/** Server use mp potion: +100 MP, 4s cooldown. */
export const MP_POTION_RESTORE = 100;
export const MP_POTION_COOLDOWN_MS = 4000;

/** Expected MP from shortcut hotkey potions over a window (perfect timing). */
export function potionMpOverMs(durationMs: number): number {
  if (durationMs <= 0) return 0;
  return MP_POTION_RESTORE * (durationMs / MP_POTION_COOLDOWN_MS);
}

function mpFromPotionConfig(args: {
  cooldownMs: number;
  G?: CustomGData;
  potionSim?: PotionSimConfig;
  assumeMpPotions?: boolean;
}): number {
  const config = resolvePotionSimConfig({
    potionSim: args.potionSim,
    assumeMpPotions: args.assumeMpPotions,
  });
  const poisoned = Boolean(config.poisoned);
  if (config.enabled && config.mpPotion && args.G) {
    const def = potionDefByKey(args.G, config.mpPotion);
    if (def && def.resource === "mp")
      return potionRestoreOverMs(def, args.cooldownMs, args.G, { poisoned });
    return 0;
  }
  if (args.assumeMpPotions) return potionMpOverMs(args.cooldownMs);
  return 0;
}

/** MP restored from autos during one skill cooldown window. */
export function manastealMpDuringCooldown(args: {
  manasteal?: number;
  hitDamage: number;
  frequency: number;
  cooldownMs: number;
  targetHp?: number;
  /**
   * Finite monster MP pool (server spawn). When set, mutates `.remaining` as autos drain it.
   * Omit for unlimited manasteal (legacy / no target).
   */
  targetMpState?: { remaining: number };
  assumeMpPotions?: boolean;
  potionSim?: PotionSimConfig;
  G?: CustomGData;
  /** G item ability restore_mp.attr0 */
  restoreMpAttr0?: number;
  attackMpCost?: number;
  mpReduction?: number;
}): number {
  const seconds = args.cooldownMs / 1000;
  const hits = args.frequency * seconds;
  const potions = mpFromPotionConfig({
    cooldownMs: args.cooldownMs,
    G: args.G,
    potionSim: args.potionSim,
    assumeMpPotions: args.assumeMpPotions,
  });
  let restoreMp = 0;
  if ((args.restoreMpAttr0 ?? 0) > 0 && (args.attackMpCost ?? 0) > 0) {
    restoreMp =
      restoreMpUpliftPerConsume({
        rawMp: args.attackMpCost ?? 0,
        attr0: args.restoreMpAttr0 ?? 0,
        mpReduction: args.mpReduction,
      }) * hits;
  }

  let manastealTotal = 0;
  if (args.targetMpState) {
    const { manastealMp: perHit } = onHitSustain(
      { manasteal: args.manasteal ?? 0 },
      args.hitDamage,
      args.targetHp,
    );
    const want = perHit * hits;
    const stolen = Math.min(want, Math.max(0, args.targetMpState.remaining));
    args.targetMpState.remaining = Math.max(0, args.targetMpState.remaining - stolen);
    manastealTotal = stolen;
  } else {
    const { manastealMp } = onHitSustain(
      { manasteal: args.manasteal ?? 0 },
      args.hitDamage,
      args.targetHp,
    );
    manastealTotal = manastealMp * hits;
  }

  return manastealTotal + potions + restoreMp;
}

/**
 * MP available for burst-style full-pool casts in sustained combat.
 * Without manasteal/potions, returns full pool (first cast only is accurate over long fights).
 */
export function effectiveBurstChannelMp(args: {
  maxMp: number;
  manasteal?: number;
  hitDamage: number;
  frequency: number;
  cooldownMs: number;
  targetHp?: number;
  targetMp?: number;
  assumeMpPotions?: boolean;
  potionSim?: PotionSimConfig;
  G?: CustomGData;
  restoreMpAttr0?: number;
  attackMpCost?: number;
  mpReduction?: number;
}): number {
  const targetMpState = args.targetMp != null ? { remaining: args.targetMp } : undefined;
  const recovered = manastealMpDuringCooldown({ ...args, targetMpState });
  if (recovered > 1) return Math.min(args.maxMp, recovered);
  return args.maxMp;
}

/** Burst casts over a sim window with MP recovery between cooldowns. */
export function burstCastsInDuration(args: {
  maxMp: number;
  cooldownMs: number;
  durationMs: number;
  manasteal?: number;
  hitDamage: number;
  frequency: number;
  targetHp?: number;
  targetMp?: number;
  assumeMpPotions?: boolean;
  potionSim?: PotionSimConfig;
  G?: CustomGData;
  restoreMpAttr0?: number;
  attackMpCost?: number;
  mpReduction?: number;
}): number {
  const targetMpState = args.targetMp != null ? { remaining: args.targetMp } : undefined;

  if (targetMpState == null) {
    const recovered = manastealMpDuringCooldown(args);
    if (recovered <= 1) return 1;
    let mp = args.maxMp;
    let casts = 0;
    for (let t = 0; t < args.durationMs; t += args.cooldownMs) {
      if (mp >= 1) {
        casts += 1;
        mp = 0;
      }
      mp = Math.min(args.maxMp, mp + recovered);
    }
    return Math.max(1, casts);
  }

  let mp = args.maxMp;
  let casts = 0;
  for (let t = 0; t < args.durationMs; t += args.cooldownMs) {
    if (mp >= 1) {
      casts += 1;
      mp = 0;
    }
    const recovered = manastealMpDuringCooldown({ ...args, targetMpState });
    mp = Math.min(args.maxMp, mp + recovered);
  }

  return Math.max(1, casts);
}

/** MP channeled into a single-target cburst after the 80 MP cast cost. */
export function cburstChannelMp(maxMp: number): number {
  return Math.max(0, maxMp - 80);
}

/** Cburst targets in one cast (server allows up to 16; splash count models nearby mobs). */
export function cburstTargetCount(splashTargetCount: number): number {
  return 1 + Math.min(15, Math.max(0, splashTargetCount));
}

/** Cburst casts over a sim window accounting for 80 + channel MP per cast. */
export function cburstCastsInDuration(args: {
  maxMp: number;
  cooldownMs: number;
  durationMs: number;
  manasteal?: number;
  hitDamage: number;
  frequency: number;
  targetHp?: number;
  targetMp?: number;
  assumeMpPotions?: boolean;
  potionSim?: PotionSimConfig;
  G?: CustomGData;
  restoreMpAttr0?: number;
  attackMpCost?: number;
  mpReduction?: number;
}): number {
  const targetMpState = args.targetMp != null ? { remaining: args.targetMp } : undefined;
  let mp = args.maxMp;
  let casts = 0;

  for (let t = 0; t < args.durationMs; t += args.cooldownMs) {
    const channel = cburstChannelMp(mp);
    if (channel > 0 && mp > 80) {
      casts += 1;
      mp = 0;
    }
    const recovered = manastealMpDuringCooldown({ ...args, targetMpState });
    mp = Math.min(args.maxMp, mp + recovered);
  }

  return casts;
}
