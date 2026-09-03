/** Consumable item keys referenced by hostile class skills (server gSkill.consume). */
export const SKILL_CONSUMABLE_ITEMS = [
  { key: "shadowstone", label: "Shadowstone" },
  { key: "poison", label: "Poison" },
  { key: "essenceofnature", label: "Essence of Nature" },
] as const;

export type SkillConsumableKey = typeof SKILL_CONSUMABLE_ITEMS[number]["key"];

export function toggleSkillConsumable(
  inventory: string[],
  key: string,
  enabled: boolean,
): string[] {
  const set = new Set(inventory);
  if (enabled) set.add(key);
  else set.delete(key);
  return SKILL_CONSUMABLE_ITEMS.map((item) => item.key).filter((k) => set.has(k));
}
