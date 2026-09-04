import {
  processDueTimelineIncomingAutos,
  timelineIncomingAutoHitDamage,
} from "../combatTimelineIncomingAutos";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import type { CombatEntity } from "../types";

describe("combatTimelineIncomingAutos", () => {
  it("resolves expected monster→player hit damage", () => {
    const monster: CombatEntity = {
      attack: 1000,
      frequency: 1,
      damage_type: "physical",
    };
    const player = { armor: 0, evasion: 0, hp: 5000 };
    const dmg = timelineIncomingAutoHitDamage(monster, player);
    expect(dmg).toBeGreaterThan(0);
  });

  it("returns 0 when monster cannot swing", () => {
    expect(
      timelineIncomingAutoHitDamage({ attack: 0, frequency: 2, damage_type: "physical" }, {}),
    ).toBe(0);
    expect(
      timelineIncomingAutoHitDamage({ attack: 100, frequency: 0, damage_type: "physical" }, {}),
    ).toBe(0);
  });

  it("zeroes damage vs invincible player", () => {
    const dmg = timelineIncomingAutoHitDamage(
      { attack: 1000, frequency: 1, damage_type: "physical" },
      { invincible: true, armor: 0 },
    );
    expect(dmg).toBe(0);
  });

  it("drains player HP on due monster autos", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 1000,
      timelinePlayerHpMax: 1000,
    });
    const next = processDueTimelineIncomingAutos(1000, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 100,
      nextMonsterAutoAt: 0,
    });
    expect(tick.playerHpRemaining).toBe(800);
    expect(next).toBe(2000);
  });
});
