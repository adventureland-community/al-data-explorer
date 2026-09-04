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
});
