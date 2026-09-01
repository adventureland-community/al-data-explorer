import type { ItemKey } from "typed-adventureland";
import type { CustomGData } from "../../GDataContext";

import { poisonedPotionMultiplier } from "./gConditions";

export const SHORTCUT_MP_POTION_KEY = "mp";
export const SHORTCUT_HP_POTION_KEY = "hp";

export type PotionResource = "hp" | "mp";

export type PotionDef = {
  key: string;
  label: string;
  resource: PotionResource;
  restore: number;
  cooldownMs: number;
};

export type PotionSimConfig = {
  enabled: boolean;
  /** Item key or shortcut key (`mp` / `hp`). */
  mpPotion?: string | null;
  hpPotion?: string | null;
  /** Server halves potion restores while poisoned. */
  poisoned?: boolean;
};

export const DEFAULT_POTION_SIM: PotionSimConfig = {
  enabled: false,
  mpPotion: null,
  hpPotion: null,
  poisoned: false,
};

const SHORTCUT_MP: PotionDef = {
  key: SHORTCUT_MP_POTION_KEY,
  label: "MP hotkey",
  resource: "mp",
  restore: 100,
  cooldownMs: 4000,
};

const SHORTCUT_HP: PotionDef = {
  key: SHORTCUT_HP_POTION_KEY,
  label: "HP hotkey",
  resource: "hp",
  restore: 50,
  cooldownMs: 4000,
};

/** Normalize legacy `assumeMpPotions` and explicit potion config. */
export function resolvePotionSimConfig(options?: {
  potionSim?: PotionSimConfig;
  assumeMpPotions?: boolean;
}): PotionSimConfig {
  if (options?.potionSim) {
    return {
      enabled: options.potionSim.enabled,
      mpPotion: options.potionSim.mpPotion ?? null,
      hpPotion: options.potionSim.hpPotion ?? null,
      poisoned: Boolean(options.potionSim.poisoned),
    };
  }
  if (options?.assumeMpPotions) {
    return { enabled: true, mpPotion: SHORTCUT_MP_POTION_KEY, hpPotion: null, poisoned: false };
  }
  return DEFAULT_POTION_SIM;
}

function potionFromGives(
  key: string,
  gives: [string, number][],
  cooldownMs: number,
  G: CustomGData,
): PotionDef | null {
  const entry = gives.find(([stat]) => stat === "hp" || stat === "mp");
  if (!entry) return null;
  const resource = entry[0] as PotionResource;
  const restore = entry[1];
  if (restore <= 0) return null;
  const name = (G.items[key as ItemKey] as { name?: string } | undefined)?.name ?? key;
  return {
    key,
    label: name,
    resource,
    restore,
    cooldownMs,
  };
}

/** All HP/MP potions from game data plus shortcut hotkeys. */
export function listCombatPotions(G: CustomGData): PotionDef[] {
  const out: PotionDef[] = [SHORTCUT_HP, SHORTCUT_MP];
  const seen = new Set(out.map((p) => p.key));

  for (const [key, item] of Object.entries(G.items)) {
    if (seen.has(key)) continue;
    const def = item as {
      type?: string;
      gives?: [string, number][];
      cooldown?: number;
      name?: string;
    };
    if (!def.gives?.length) continue;
    if (def.type !== "pot" && !def.gives.some(([s]) => s === "hp" || s === "mp")) continue;
    const potion = potionFromGives(key, def.gives, def.cooldown ?? 2000, G);
    if (!potion) continue;
    seen.add(key);
    out.push(potion);
  }

  return out.sort((a, b) => {
    if (a.resource !== b.resource) return a.resource === "hp" ? -1 : 1;
    return a.restore - b.restore;
  });
}

export function potionDefByKey(G: CustomGData, key: string | null | undefined): PotionDef | null {
  if (!key) return null;
  if (key === SHORTCUT_MP_POTION_KEY) return SHORTCUT_MP;
  if (key === SHORTCUT_HP_POTION_KEY) return SHORTCUT_HP;
  const item = G.items[key as ItemKey] as
    | { gives?: [string, number][]; cooldown?: number }
    | undefined;
  if (!item?.gives) return null;
  return potionFromGives(key, item.gives, item.cooldown ?? 2000, G);
}

/** Total resource restored over a window (perfect potion timing). */
export function effectivePotionRestore(def: PotionDef, G: CustomGData, poisoned?: boolean): number {
  if (!poisoned) return def.restore;
  return Math.round(def.restore * poisonedPotionMultiplier(G));
}

export function potionRestoreOverMs(
  def: PotionDef,
  durationMs: number,
  G: CustomGData,
  options?: { poisoned?: boolean },
): number {
  if (durationMs <= 0 || def.restore <= 0 || def.cooldownMs <= 0) return 0;
  let perUse = def.restore;
  if (options?.poisoned) perUse = effectivePotionRestore(def, G, true);
  const uses = durationMs / def.cooldownMs;
  return perUse * uses;
}

export function potionRestorePerSecond(
  def: PotionDef | null | undefined,
  G: CustomGData,
  options?: { poisoned?: boolean },
): number {
  if (!def || def.cooldownMs <= 0) return 0;
  let perUse = def.restore;
  if (options?.poisoned) perUse = effectivePotionRestore(def, G, true);
  return (perUse * 1000) / def.cooldownMs;
}

export function potionSustainLines(
  G: CustomGData,
  config: PotionSimConfig,
): { key: string; label: string; perSecond: number; detail: string }[] {
  if (!config.enabled) return [];
  const lines: { key: string; label: string; perSecond: number; detail: string }[] = [];
  const poisoned = Boolean(config.poisoned);

  const mpDef = potionDefByKey(G, config.mpPotion);
  if (mpDef) {
    const perSecond = potionRestorePerSecond(mpDef, G, { poisoned });
    lines.push({
      key: `potion:${mpDef.key}`,
      label: `${mpDef.label} (MP)`,
      perSecond,
      detail: `+${mpDef.restore} MP / ${(mpDef.cooldownMs / 1000).toFixed(1)}s${
        poisoned ? " · poisoned (50%)" : ""
      }`,
    });
  }

  const hpDef = potionDefByKey(G, config.hpPotion);
  if (hpDef) {
    const perSecond = potionRestorePerSecond(hpDef, G, { poisoned });
    lines.push({
      key: `potion:${hpDef.key}`,
      label: `${hpDef.label} (HP)`,
      perSecond,
      detail: `+${hpDef.restore} HP / ${(hpDef.cooldownMs / 1000).toFixed(1)}s${
        poisoned ? " · poisoned (50%)" : ""
      }`,
    });
  }

  return lines;
}

/** Withdrawal condition key from an elixir item, if any. */
export function elixirWithdrawalKey(
  G: CustomGData,
  elixirItemKey: string | undefined,
): string | null {
  if (!elixirItemKey) return null;
  const def = G.items[elixirItemKey as ItemKey] as { withdrawal?: string } | undefined;
  return def?.withdrawal ?? null;
}

/** Elixir items that grant combat-relevant stats when active. */
export function listCombatElixirs(G: CustomGData): { key: string; label: string }[] {
  const combatStats = new Set([
    "str",
    "int",
    "dex",
    "vit",
    "for",
    "attack",
    "frequency",
    "armor",
    "resistance",
    "crit",
    "critdamage",
    "apiercing",
    "rpiercing",
    "lifesteal",
    "manasteal",
    "output",
    "hp",
    "mp",
    "evasion",
    "miss",
    "reflection",
    "luck",
  ]);

  const out: { key: string; label: string }[] = [];
  for (const [key, item] of Object.entries(G.items)) {
    const def = item as { type?: string; name?: string; duration?: number };
    if (def.type !== "elixir" || def.duration == null || def.duration <= 0) continue;
    const hasCombatStat = Object.keys(item).some((k) => combatStats.has(k));
    if (!hasCombatStat) continue;
    out.push({ key, label: def.name ?? key });
  }

  return out.sort((a, b) => a.label.localeCompare(b.label));
}
