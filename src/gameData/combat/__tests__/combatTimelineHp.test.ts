import { applyPlayerHpDelta, sampleTimelineHpPools } from "../combatTimelineHp";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";

describe("combatTimelineHp", () => {
  it("caps player HP heals and floors damage at 0", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 100,
      playerHpRemaining: 80,
      timelinePlayerHpMax: 100,
    });
    applyPlayerHpDelta(tick, 50);
    expect(tick.playerHpRemaining).toBe(100);
    applyPlayerHpDelta(tick, -150);
    expect(tick.playerHpRemaining).toBe(0);
  });

  it("samples target and player HP series", () => {
    const tick = baseTimelineTickState({
      remainingHp: 900,
      timelineTargetHpMax: 1000,
      timelineTargetHpSamples: [],
      playerHpRemaining: 400,
      playerHpMax: 500,
      timelinePlayerHpMax: 500,
      timelinePlayerHpSamples: [],
    });
    sampleTimelineHpPools(tick, 250);
    expect(tick.timelineTargetHpSamples).toStrictEqual([{ tMs: 250, value: 900 }]);
    expect(tick.timelinePlayerHpSamples).toStrictEqual([{ tMs: 250, value: 400 }]);
  });
});
