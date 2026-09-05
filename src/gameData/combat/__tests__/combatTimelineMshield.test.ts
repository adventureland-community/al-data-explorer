import {
  applyTimelineIncomingPlayerHit,
  resolveTimelineMshieldActive,
} from "../combatTimelineMshield";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { createTimelineAuraBook } from "../combatTimelineEvents";
import { MSHIELD_MP_RESERVE_SERVER, mshieldAbsorbHit } from "../mshieldModel";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("combatTimelineMshield", () => {
  const G = loadCombatTestG();

  it("resolves paladin rotation default on", () => {
    expect(resolveTimelineMshieldActive(G, { classKey: "paladin", useSkillRotation: true })).toBe(
      true,
    );
    expect(
      resolveTimelineMshieldActive(G, {
        classKey: "paladin",
        useSkillRotation: true,
        assumeMshield: false,
      }),
    ).toBe(false);
  });

  it("absorbs incoming hit damage through mana shield", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 10_000,
      playerHpRemaining: 10_000,
      timelineAuras: createTimelineAuraBook(),
    });
    const mpState = { current: 5_000, max: 5_000 };
    const raw = 500;
    const expected = mshieldAbsorbHit(raw, mpState.current, 80);
    const applied = applyTimelineIncomingPlayerHit(tick, raw, 0, {
      mshieldActive: true,
      playerLevel: 80,
      G,
      mpState,
    });
    expect(applied).toBe(expected.hpDamage);
    expect(tick.playerHpRemaining).toBe(10_000 - expected.hpDamage);
    expect(mpState.current).toBe(expected.mpAfter);
    expect(mpState.current).toBeGreaterThanOrEqual(MSHIELD_MP_RESERVE_SERVER);
  });

  it("revives to max HP on lethal hit when secondchance procs", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 100,
      timelinePlayerHpMax: 1000,
      timelineAuras: createTimelineAuraBook(),
      timelineEvents: [],
    });
    applyTimelineIncomingPlayerHit(tick, 500, 1000, {
      secondChanceAttr0: 100,
      rng: () => 0,
    });
    expect(tick.playerHpRemaining).toBe(1000);
    expect(tick.deathAtMs).toBeNull();
    expect(tick.timelineEvents.some((e) => e.key === "secondchance")).toBe(true);
    expect(tick.timelineAuras.open.secondchance?.side).toBe("player");
  });

  it("stays dead when secondchance roll fails", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 50,
      timelinePlayerHpMax: 1000,
      timelineAuras: createTimelineAuraBook(),
      timelineEvents: [],
    });
    applyTimelineIncomingPlayerHit(tick, 200, 500, {
      secondChanceAttr0: 10,
      rng: () => 0.5,
    });
    expect(tick.playerHpRemaining).toBe(0);
    expect(tick.deathAtMs).toBe(500);
    expect(tick.timelineEvents.some((e) => e.key === "secondchance")).toBe(false);
  });

  it("does not apply further hits after rip", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 100,
      playerHpRemaining: 0,
      deathAtMs: 100,
      timelinePlayerHpMax: 100,
    });
    const applied = applyTimelineIncomingPlayerHit(tick, 50, 200);
    expect(applied).toBe(0);
    expect(tick.playerHpRemaining).toBe(0);
  });
});
