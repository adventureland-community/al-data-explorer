import {
  timelineAuraBarColor,
  timelineCastMarkerColor,
  TIMELINE_COLORS,
} from "../combatSimTimelineColors";

describe("combatSimTimelineColors", () => {
  it("colors heal auras green", () => {
    expect(timelineAuraBarColor("aura:target:monster:lifesteal", "target")).toBe(
      TIMELINE_COLORS.auraHeal,
    );
    expect(timelineAuraBarColor("aura:target:monster:self_healing", "target")).toBe(
      TIMELINE_COLORS.auraHeal,
    );
    expect(timelineAuraBarColor("aura:target:eheal", "target")).toBe(TIMELINE_COLORS.auraHeal);
  });

  it("colors return and degen auras distinctly", () => {
    expect(timelineAuraBarColor("aura:target:reflection_return", "target")).toBe(
      TIMELINE_COLORS.auraReturn,
    );
    expect(timelineAuraBarColor("aura:target:monster:degen", "target")).toBe(
      TIMELINE_COLORS.auraDegen,
    );
  });

  it("keeps default player/target aura colors", () => {
    expect(timelineAuraBarColor("aura:player:poisonous", "player")).toBe(
      TIMELINE_COLORS.auraPlayer,
    );
    expect(timelineAuraBarColor("aura:target:burned", "target")).toBe(TIMELINE_COLORS.auraTarget);
  });

  it("colors return cast markers amber", () => {
    expect(timelineCastMarkerColor("skill", "dreturn_return")).toBe(TIMELINE_COLORS.returnCast);
    expect(timelineCastMarkerColor("auto", "auto")).toBe(TIMELINE_COLORS.auto);
    expect(timelineCastMarkerColor("miss", "auto")).toBe(TIMELINE_COLORS.miss);
  });
});
