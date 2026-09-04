import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";

const CLASS_SIGNATURE_SKILL: Record<string, string> = {
  warrior: "cleave",
  paladin: "purify",
  ranger: "supershot",
  rogue: "quickstab",
  mage: "burst",
  priest: "curse",
  merchant: "throw",
};

/** True when G.positions has a sprite for this skin key. */
export function gHasSkin(G: CustomGData, skin: string | undefined): skin is string {
  return Boolean(skin && G.positions?.[skin]);
}

export function gConditionSkin(
  G: CustomGData,
  conditionKey: string | null | undefined,
): string | undefined {
  if (!conditionKey) return undefined;
  const skin = (G.conditions as Record<string, { skin?: string } | undefined>)[conditionKey]?.skin;
  return gHasSkin(G, skin) ? skin : undefined;
}

export function gItemSkin(G: CustomGData, itemKey: string): string | undefined {
  const skin = (G.items as Record<string, { skin?: string } | undefined>)[itemKey]?.skin ?? itemKey;
  return gHasSkin(G, skin) ? skin : undefined;
}

function firstClassSkillSkin(G: CustomGData, classKey: string): string | undefined {
  const skills = G.skills as Record<string, { class?: string[]; skin?: string; hostile?: boolean }>;
  for (const key of Object.keys(skills)) {
    const skill = skills[key];
    if (!skill?.class?.includes(classKey)) continue;
    if (!skill.hostile && !skill.skin) continue;
    if (gHasSkin(G, skill.skin)) return skill.skin;
  }
  return undefined;
}

/** Class rotation toggle uses that class's signature skill sprite from G. */
export function classSignatureSkillSkin(G: CustomGData, classKey: string): string | undefined {
  const preferred = CLASS_SIGNATURE_SKILL[classKey];
  if (preferred) {
    const skill = gSkill(G, preferred) as { skin?: string } | undefined;
    const skin = skill?.skin;
    if (gHasSkin(G, skin)) return skin;
  }
  return firstClassSkillSkin(G, classKey);
}

export function gSkillSkin(G: CustomGData, skillKey: string | undefined): string | undefined {
  if (!skillKey) return undefined;
  const skill = gSkill(G, skillKey) as { skin?: string } | undefined;
  const skin = skill?.skin;
  return gHasSkin(G, skin) ? skin : undefined;
}

/**
 * Map Results / Metrics row keys to a G.positions skin when available.
 * Keys follow sim conventions: `skill:cleave`, `ability-burn`, condition ids, splash `blast-sparkstaff`.
 */
export function resolveResultsRowSkin(G: CustomGData, key: string): string | undefined {
  if (key === "auto") return gSkillSkin(G, "attack");
  if (key.startsWith("skill:")) return gSkillSkin(G, key.slice("skill:".length));
  if (key.startsWith("ability-")) {
    const ability = key.slice("ability-".length);
    const fromCondition = gConditionSkin(G, ability);
    if (fromCondition) return fromCondition;
    if (gHasSkin(G, ability)) return ability;
    return undefined;
  }
  if (key.startsWith("buff:") || key.startsWith("aura:")) {
    return gConditionSkin(G, key.slice(key.indexOf(":") + 1));
  }
  if (key.startsWith("blast-") || key.startsWith("explosion-")) {
    const itemKey = key.slice(key.indexOf("-") + 1);
    return gItemSkin(G, itemKey);
  }
  if (key.startsWith("mability:") || key.startsWith("monster:")) {
    const ability = key.includes(":") ? key.slice(key.indexOf(":") + 1) : key;
    const fromSkill = gSkillSkin(G, ability);
    if (fromSkill) return fromSkill;
    if (gHasSkin(G, ability)) return ability;
    return gConditionSkin(G, ability);
  }
  const asCondition = gConditionSkin(G, key);
  if (asCondition) return asCondition;
  return gSkillSkin(G, key) ?? gItemSkin(G, key);
}
