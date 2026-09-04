/** Semantic Timeline cast/aura colors (WowSims-style density). */

export const TIMELINE_COLORS = {
  canvas: "#12141a",
  laneAlt: "#161922",
  labelBg: "#1a1d26",
  border: "rgba(255,255,255,0.08)",
  ruler: "rgba(255,255,255,0.45)",
  mp: "#2E93fA",
  playerHp: "#3ecf8e",
  targetHp: "#e05555",
  auraPlayer: "rgba(30, 135, 240, 0.72)",
  auraTarget: "rgba(237, 86, 83, 0.65)",
  auraHeal: "rgba(62, 207, 142, 0.72)",
  auraReturn: "rgba(240, 180, 41, 0.75)",
  auraDegen: "rgba(168, 120, 230, 0.72)",
  auraTick: "rgba(255,255,255,0.55)",
  auto: "#f0b429",
  skill: "#5b8def",
  returnCast: "#e8a838",
  miss: "#e05555",
  section: "rgba(255,255,255,0.38)",
  playhead: "rgba(255, 214, 102, 0.95)",
} as const;

function auraKeyTail(laneKey: string): string {
  // Lane keys look like `aura:target:monster:lifesteal` or `aura:player:burned`.
  const parts = laneKey.split(":");
  if (parts[0] === "aura" && parts.length >= 3) {
    return parts.slice(2).join(":");
  }
  return laneKey;
}

/** Target/player aura fill: heal / return / degen / default by side. */
export function timelineAuraBarColor(laneKey: string, side: "player" | "target"): string {
  const key = auraKeyTail(laneKey);
  if (
    key === "eheal" ||
    key === "monster:lifesteal" ||
    key.startsWith("monster:self_healing") ||
    key === "monster:heal" ||
    key === "monster:healing" ||
    key === "healed" ||
    key === "heal_weapon" ||
    key === "skill:selfheal" ||
    key === "skill:partyheal" ||
    key === "secondchance" ||
    key === "sugarrush"
  ) {
    return TIMELINE_COLORS.auraHeal;
  }
  if (key === "reflection_return" || key === "dreturn_return") {
    return TIMELINE_COLORS.auraReturn;
  }
  if (key === "warp_on_hit" || key === "mability:warp_on_hit") {
    return TIMELINE_COLORS.auraReturn;
  }
  if (key === "escapist" || key === "monster:escapist") {
    return TIMELINE_COLORS.auraReturn;
  }
  if (key === "monster:degen") {
    return TIMELINE_COLORS.auraDegen;
  }
  return side === "player" ? TIMELINE_COLORS.auraPlayer : TIMELINE_COLORS.auraTarget;
}

/** Cast diamond color for auto / miss / return / skill. */
export function timelineCastMarkerColor(kind: string, key: string): string {
  if (kind === "miss") return TIMELINE_COLORS.miss;
  if (kind === "auto" || key === "auto") return TIMELINE_COLORS.auto;
  if (key === "reflection_return" || key === "dreturn_return") {
    return TIMELINE_COLORS.returnCast;
  }
  if (key === "mability:warp_on_hit" || key === "monster:escapist") {
    return TIMELINE_COLORS.returnCast;
  }
  if (key === "secondchance" || key === "lifesteal" || key === "manasteal") {
    return TIMELINE_COLORS.playerHp;
  }
  if (key === "sugarrush") {
    return TIMELINE_COLORS.playerHp;
  }
  return TIMELINE_COLORS.skill;
}

export function timelineResourceFillColor(laneKey: string): string {
  if (laneKey === "res:player_hp") return TIMELINE_COLORS.playerHp;
  if (laneKey === "res:hp") return TIMELINE_COLORS.targetHp;
  return TIMELINE_COLORS.mp;
}
