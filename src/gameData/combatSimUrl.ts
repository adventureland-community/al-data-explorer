import LZString from "lz-string";
import type { PotionSimConfig } from "./combat/potionsAndElixirs";
import { SHORTCUT_MP_POTION_KEY } from "./combat/potionsAndElixirs";

export type GearSwapUrlEntry = {
  triggerKind: "projectile_impact" | "skill_cast" | "condition_active";
  impactScope: string;
  castSkillKey: string;
  conditionKey: string;
  targetMode: "weapon" | "saved_loadout";
  weaponKey: string;
  weaponLevel: number;
  savedLoadoutName: string;
  swapDelayMs: number;
};

export type CombatSimUrlOptions = {
  splashTargetCount?: number;
  assumeChargeBuffs?: boolean;
  useSkillRotation?: boolean;
  assumeMarked?: boolean;
  assumeFieldgenDampening?: boolean;
  assumeConsumables?: boolean;
  comboStacks?: number;
  inventory?: string[];
  throwItem?: string;
  targetStripConditionCount?: number;
  playerGold?: number;
  /** undefined = auto (paladin + rotation); true/false = explicit override */
  assumeMshield?: boolean;
  /** @deprecated use potionSim */
  assumeMpPotions?: boolean;
  potionSim?: PotionSimConfig;
  /** G.maps key for freeze/poison/burn proc multipliers */
  mapKey?: string;
  /** Configured gear swap rules (serialized via LZString under `simSwaps`). */
  gearSwaps?: GearSwapUrlEntry[];
};

export const COMBAT_SIM_DEFAULTS = {
  splashTargetCount: 0,
  assumeChargeBuffs: false,
  useSkillRotation: true,
  assumeMarked: false,
  assumeFieldgenDampening: false,
  assumeConsumables: true,
  assumeMpPotions: false,
  comboStacks: 1,
  potionSim: { enabled: false, mpPotion: null, hpPotion: null, poisoned: false } as PotionSimConfig,
} as const;

function parseFlag(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function parseCombo(raw: string | null): number | undefined {
  if (raw == null) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(12, Math.max(1, Math.round(n)));
}

function parseSplash(raw: string | null): number | undefined {
  if (raw == null) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(5, Math.max(0, Math.round(n)));
}

function parseGold(raw: string | null): number | undefined {
  if (raw == null) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n);
}

function parseStripCount(raw: string | null): number | undefined {
  if (raw == null) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(20, Math.max(0, Math.round(n)));
}

function parseInventory(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  const values: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const value = part.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    values.push(value);
  }
  return values.length > 0 ? values : undefined;
}

function parsePotionSim(searchParams: URLSearchParams): PotionSimConfig | undefined {
  const hasPots = searchParams.has("simPots");
  const mpRaw = searchParams.get("simMpPot");
  const hpRaw = searchParams.get("simHpPot");
  const legacyMp = searchParams.has("simMpPots")
    ? parseFlag(searchParams.get("simMpPots"))
    : undefined;

  if (!hasPots && mpRaw == null && hpRaw == null && legacyMp == null) return undefined;

  const enabled = hasPots ? parseFlag(searchParams.get("simPots")) : legacyMp ?? false;
  return {
    enabled,
    mpPotion: mpRaw != null && mpRaw !== "" ? mpRaw : legacyMp ? SHORTCUT_MP_POTION_KEY : null,
    hpPotion: hpRaw != null && hpRaw !== "" ? hpRaw : null,
  };
}

function parseGearSwapsParam(raw: string | null): GearSwapUrlEntry[] | undefined {
  if (!raw) return undefined;
  try {
    const json = LZString.decompressFromEncodedURIComponent(raw);
    if (!json) return undefined;
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
    const valid: GearSwapUrlEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Partial<GearSwapUrlEntry>;
      const triggerKind =
        entry.triggerKind === "skill_cast" || entry.triggerKind === "condition_active"
          ? entry.triggerKind
          : "projectile_impact";
      const targetMode = entry.targetMode === "saved_loadout" ? "saved_loadout" : "weapon";
      const weaponKey = typeof entry.weaponKey === "string" ? entry.weaponKey : "";
      const savedLoadoutName =
        typeof entry.savedLoadoutName === "string" ? entry.savedLoadoutName : "";
      if (!weaponKey && !savedLoadoutName) continue;
      const weaponLevel =
        typeof entry.weaponLevel === "number" && Number.isFinite(entry.weaponLevel)
          ? Math.max(0, Math.min(12, Math.floor(entry.weaponLevel)))
          : 7;
      const swapDelayMs =
        typeof entry.swapDelayMs === "number" && Number.isFinite(entry.swapDelayMs)
          ? Math.max(0, Math.min(2000, Math.floor(entry.swapDelayMs)))
          : 100;
      valid.push({
        triggerKind,
        impactScope: typeof entry.impactScope === "string" ? entry.impactScope : "all",
        castSkillKey: typeof entry.castSkillKey === "string" ? entry.castSkillKey : "",
        conditionKey: typeof entry.conditionKey === "string" ? entry.conditionKey : "sugarrush",
        targetMode,
        weaponKey,
        weaponLevel,
        savedLoadoutName,
        swapDelayMs,
      });
    }
    return valid.length > 0 ? valid : undefined;
  } catch {
    return undefined;
  }
}

/** Read combat sim toggles from URL search params. */
export function parseCombatSimParams(searchParams: URLSearchParams): CombatSimUrlOptions {
  const splashTargetCount = parseSplash(searchParams.get("simSplash"));
  const assumeChargeBuffs = searchParams.has("simCharge")
    ? parseFlag(searchParams.get("simCharge"))
    : undefined;
  const useSkillRotation = searchParams.has("simSkills")
    ? parseFlag(searchParams.get("simSkills"))
    : undefined;
  const assumeMarked = searchParams.has("simMarked")
    ? parseFlag(searchParams.get("simMarked"))
    : undefined;
  const assumeFieldgenDampening = searchParams.has("simFieldgen")
    ? parseFlag(searchParams.get("simFieldgen"))
    : undefined;
  const assumeConsumables = searchParams.has("simConsumables")
    ? parseFlag(searchParams.get("simConsumables"))
    : undefined;
  const comboStacks = parseCombo(searchParams.get("simCombo"));
  const inventory = parseInventory(searchParams.get("simInventory"));
  const throwRaw = searchParams.get("simThrow");
  const throwItem = throwRaw && throwRaw.trim() ? throwRaw.trim() : undefined;
  const targetStripConditionCount = parseStripCount(searchParams.get("simStrip"));
  const playerGold = parseGold(searchParams.get("simGold"));
  const potionSim = parsePotionSim(searchParams);
  const assumeMshield = searchParams.has("simMshield")
    ? parseFlag(searchParams.get("simMshield"))
    : undefined;
  const assumeMpPotions =
    potionSim?.enabled && potionSim.mpPotion === SHORTCUT_MP_POTION_KEY ? true : undefined;
  const mapRaw = searchParams.get("simMap");
  const mapKey = mapRaw && mapRaw.trim() ? mapRaw.trim() : undefined;
  const gearSwaps = parseGearSwapsParam(searchParams.get("simSwaps"));

  return {
    splashTargetCount,
    assumeChargeBuffs,
    useSkillRotation,
    assumeMarked,
    assumeFieldgenDampening,
    assumeConsumables,
    comboStacks,
    inventory,
    throwItem,
    targetStripConditionCount,
    playerGold,
    assumeMpPotions,
    potionSim,
    assumeMshield,
    mapKey,
    gearSwaps,
  };
}

/** Write combat sim toggles to URL search params (omit defaults). */
export function writeCombatSimParams(next: URLSearchParams, options: CombatSimUrlOptions): void {
  const splash = options.splashTargetCount ?? COMBAT_SIM_DEFAULTS.splashTargetCount;
  if (splash > 0) next.set("simSplash", String(splash));
  else next.delete("simSplash");

  if (options.assumeChargeBuffs) next.set("simCharge", "1");
  else next.delete("simCharge");

  const skills = options.useSkillRotation ?? COMBAT_SIM_DEFAULTS.useSkillRotation;
  if (!skills) next.set("simSkills", "0");
  else next.delete("simSkills");

  if (options.assumeMarked) next.set("simMarked", "1");
  else next.delete("simMarked");

  if (options.assumeFieldgenDampening) next.set("simFieldgen", "1");
  else next.delete("simFieldgen");

  const consumables = options.assumeConsumables ?? COMBAT_SIM_DEFAULTS.assumeConsumables;
  if (!consumables) next.set("simConsumables", "0");
  else next.delete("simConsumables");

  const combo = options.comboStacks ?? COMBAT_SIM_DEFAULTS.comboStacks;
  if (combo > 1) next.set("simCombo", String(combo));
  else next.delete("simCombo");

  const inventory = options.inventory ?? [];
  if (!consumables && inventory.length > 0) next.set("simInventory", inventory.join(","));
  else next.delete("simInventory");

  if (options.throwItem) next.set("simThrow", options.throwItem);
  else next.delete("simThrow");

  const strip = options.targetStripConditionCount ?? 0;
  if (strip > 0) next.set("simStrip", String(strip));
  else next.delete("simStrip");

  const gold = options.playerGold ?? 0;
  if (gold > 0) next.set("simGold", String(gold));
  else next.delete("simGold");

  const { potionSim } = options;
  if (potionSim?.enabled) {
    next.set("simPots", "1");
    if (potionSim.mpPotion) next.set("simMpPot", potionSim.mpPotion);
    else next.delete("simMpPot");
    if (potionSim.hpPotion) next.set("simHpPot", potionSim.hpPotion);
    else next.delete("simHpPot");
  } else {
    next.delete("simPots");
    next.delete("simMpPot");
    next.delete("simHpPot");
  }
  next.delete("simMpPots");

  if (options.assumeMshield === true) next.set("simMshield", "1");
  else if (options.assumeMshield === false) next.set("simMshield", "0");
  else next.delete("simMshield");

  if (options.mapKey) next.set("simMap", options.mapKey);
  else next.delete("simMap");

  const configuredSwaps = (options.gearSwaps ?? []).filter(
    (s) => Boolean(s.weaponKey) || Boolean(s.savedLoadoutName),
  );
  if (configuredSwaps.length > 0) {
    next.set("simSwaps", LZString.compressToEncodedURIComponent(JSON.stringify(configuredSwaps)));
  } else {
    next.delete("simSwaps");
  }
}
