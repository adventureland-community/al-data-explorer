import type { CustomGData } from "../../GDataContext";
import { gCondition } from "./gConditions";
import { SERVER_REFLECTION_CAP_DEFAULT } from "./serverCombatOverrides";

/** G.conditions.reflection.cap_reflection while Reflective Shield is up (server uses 50). */
export function reflectionBuffCap(G?: CustomGData): number {
  if (!G) return 50;
  const cap = gCondition(G, "reflection")?.cap_reflection;
  return typeof cap === "number" && cap > 0 ? cap : 50;
}

/** Reflection added while Reflective Shield is active. */
export function reflectionBuffAdd(G?: CustomGData): number {
  if (!G) return 0;
  const add = gCondition(G, "reflection")?.reflection;
  return typeof add === "number" ? add : 0;
}

/**
 * Sustained player reflection after server caps.
 * Outside buff: min(30, base). During Reflective Shield: min(cap_reflection, base + add).
 */
export function sustainedPlayerReflection(
  baseReflection: number,
  reflectionBuffUptime: number,
  G?: CustomGData,
): number {
  const base = Math.max(0, baseReflection);
  const outside = Math.min(SERVER_REFLECTION_CAP_DEFAULT, base);
  if (reflectionBuffUptime <= 0) return outside;

  const add = reflectionBuffAdd(G);
  const during = Math.min(reflectionBuffCap(G), base + add);
  const u = Math.min(1, Math.max(0, reflectionBuffUptime));
  return outside * (1 - u) + during * u;
}

/** Cap raw loadout reflection when no Reflective Shield buff is assumed. */
export function capPlayerReflectionDefault(reflection: number | undefined): number {
  return Math.min(SERVER_REFLECTION_CAP_DEFAULT, Math.max(0, reflection ?? 0));
}
