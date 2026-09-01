import type { CustomGData } from "../../GDataContext";
import type { GearAbility } from "./estimateAbilityDps";
import type { MapKey } from "./gIndexTypes";

/** Server commence_attack: attr0 × G.maps[map].*_multiplier / 100. */
export type MapProcMultipliers = {
  freeze: number;
  poison: number;
  burn: number;
};

const DEFAULT_MAP_PROC: MapProcMultipliers = {
  freeze: 1,
  poison: 1,
  burn: 1,
};

/** Read freeze/poison/burn proc multipliers from G.maps (default 1×). */
export function mapProcMultipliers(G: CustomGData, mapKey?: string): MapProcMultipliers {
  if (!mapKey) return { ...DEFAULT_MAP_PROC };
  const map = G.maps?.[mapKey as MapKey] as
    | {
        freeze_multiplier?: number;
        poison_multiplier?: number;
        burn_multiplier?: number;
      }
    | undefined;
  if (!map) return { ...DEFAULT_MAP_PROC };
  return {
    freeze: map.freeze_multiplier ?? 1,
    poison: map.poison_multiplier ?? 1,
    burn: map.burn_multiplier ?? 1,
  };
}

/** Maps in G with at least one non-1.0 proc multiplier (for UI pickers). */
export function mapsWithProcMultipliers(
  G: CustomGData,
): { key: string; name: string; multipliers: MapProcMultipliers }[] {
  const rows: { key: string; name: string; multipliers: MapProcMultipliers }[] = [];
  for (const [key, map] of Object.entries(G.maps ?? {})) {
    const multipliers = mapProcMultipliers(G, key);
    if (multipliers.freeze === 1 && multipliers.poison === 1 && multipliers.burn === 1) {
      continue;
    }
    rows.push({
      key,
      name: (map as { name?: string }).name ?? key,
      multipliers,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export function mapMultiplierForAbility(
  abilityKey: string,
  multipliers: MapProcMultipliers,
): number {
  if (abilityKey === "freeze") return multipliers.freeze;
  if (abilityKey === "poison") return multipliers.poison;
  if (abilityKey === "burn") return multipliers.burn;
  return 1;
}

/**
 * On-hit proc chance with map multiplier (capped at 100%).
 * Server: random < (attr0 * map_multiplier) / 100.
 */
export function abilityProcRateOnMap(
  ability: GearAbility,
  multipliers: MapProcMultipliers = DEFAULT_MAP_PROC,
): number {
  if (ability.attr0 <= 0) return 0;
  const mult = mapMultiplierForAbility(ability.key, multipliers);
  return Math.min(1, (ability.attr0 * mult) / 100);
}
