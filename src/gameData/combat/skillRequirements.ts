import { ItemInfo, SlotType } from "typed-adventureland";

import { CustomGData } from "../../GDataContext";

type SkillEntry = CustomGData["skills"][string];

/** Whether a hostile skill's wtype constraint matches the equipped weapon. */
export function skillWtypeMatches(
  skillWtype: string | string[] | undefined,
  weaponWtype: string | undefined,
): boolean {
  if (!skillWtype) return true;
  if (!weaponWtype) return false;
  if (Array.isArray(skillWtype)) return skillWtype.includes(weaponWtype);
  return skillWtype === weaponWtype;
}

/** Server gSkill.slot check — at least one required slot/item pair must match. */
export function skillSlotRequirementsMet(
  skill: SkillEntry,
  gear?: { [slot in SlotType]?: ItemInfo },
): boolean {
  const slots = skill.slot as [string, string][] | undefined;
  if (!slots || slots.length === 0) return true;
  if (!gear) return false;

  for (const [slotName, itemName] of slots) {
    const equipped = gear[slotName as SlotType];
    if (equipped?.name === itemName) return true;
  }

  return false;
}

/** Server gSkill.consume check — shadowstone, poison, etc. */
export function skillConsumeRequirementsMet(
  skill: SkillEntry,
  options?: { assumeConsumables?: boolean; inventory?: string[] },
): boolean {
  const item = skill.consume as string | undefined;
  if (!item) return true;
  if (options?.assumeConsumables !== false) return true;
  return options?.inventory?.includes(item) ?? false;
}
