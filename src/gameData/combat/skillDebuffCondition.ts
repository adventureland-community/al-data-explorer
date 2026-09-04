import type { CustomGData } from "../../GDataContext";
import { gConditionEntry, gSkill, type SkillEntry } from "./gIndexTypes";

/**
 * Condition + duration a hostile skill applies on the target.
 * Server: entangle and tangle both use G.skills.entangle.duration → tangled.
 * @see adventureland_mongodb node/server.js entangle/tangle
 */
export function resolveSkillDebuffCondition(
  G: CustomGData,
  skillKey: string,
  skill?: SkillEntry,
): { conditionKey: string; durationMs: number } | null {
  const entry = skill ?? gSkill(G, skillKey);
  if (!entry?.cooldown || entry.cooldown <= 0) return null;

  if (skillKey === "tangle" || skillKey === "entangle") {
    const durationMs =
      gSkill(G, "entangle")?.duration ??
      entry.duration ??
      gConditionEntry(G, "tangled")?.duration ??
      0;
    if (!(durationMs > 0)) return null;
    return { conditionKey: "tangled", durationMs };
  }

  if (!entry.condition) return null;
  const durationMs = entry.duration ?? gConditionEntry(G, entry.condition)?.duration ?? 0;
  if (!(durationMs > 0)) return null;
  return { conditionKey: entry.condition, durationMs };
}
