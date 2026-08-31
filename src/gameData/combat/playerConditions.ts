import type { CustomGData } from "../../GDataContext";
import { ItemInfo } from "typed-adventureland";
import { applyItemStats, type PlayerStatBucket } from "./applyItemStats";
import { elixirWithdrawalKey } from "./potionsAndElixirs";

/** Apply G.conditions stat modifiers (withdrawal, etc.) before derived stat formulas. */
export function applyPlayerConditionStats(
  stats: PlayerStatBucket,
  G: CustomGData,
  conditionKeys: string[],
): void {
  for (const key of conditionKeys) {
    const cond = G.conditions?.[key] as Partial<Record<string, number>> | undefined;
    if (!cond) continue;
    applyItemStats(stats, cond);
  }
}

export function resolvePlayerConditionKeys(
  G: CustomGData,
  gear: { elixir?: ItemInfo },
  assumeWithdrawal?: boolean,
): string[] {
  if (!assumeWithdrawal) return [];
  return [elixirWithdrawalKey(G, gear.elixir?.name) ?? "withdrawal"];
}
