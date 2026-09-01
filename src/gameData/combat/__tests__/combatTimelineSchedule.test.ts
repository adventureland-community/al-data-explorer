import { nextAutoAttackAt, timelineStepMs } from "../combatTimelineSchedule";

describe("combatTimelineSchedule", () => {
  it("shrinks step below 50ms when next event is sooner", () => {
    expect(timelineStepMs(0, 60_000, 2.77)).toBeCloseTo(2.77, 5);
    expect(timelineStepMs(0, 60_000, 50)).toBe(50);
  });

  it("schedules next attack from frequency", () => {
    expect(nextAutoAttackAt(0, 360)).toBeCloseTo(2.777, 2);
    expect(nextAutoAttackAt(100, 0)).toBe(150);
  });
});
