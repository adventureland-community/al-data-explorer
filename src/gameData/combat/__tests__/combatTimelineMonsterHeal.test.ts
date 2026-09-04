import {
  buildTimelineMonsterHealSchedules,
  processDueTimelineMonsterHeals,
} from "../combatTimelineMonsterHeal";
import { createTimelineAuraBook } from "../combatTimelineEvents";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";

describe("combatTimelineMonsterHeal", () => {
  it("schedules self_healing from monster abilities", () => {
    const rows = buildTimelineMonsterHealSchedules({
      self_healing: { heal: 1000, cooldown: 2000 },
      portal: { cooldown: 5000 },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toBe("monster:self_healing");
    expect(rows[0]?.heal).toBe(1000);
    expect(rows[0]?.cooldownMs).toBe(2000);
  });

  it("heals target HP on cooldown and halves while poisoned", () => {
    const schedules = buildTimelineMonsterHealSchedules({
      self_healing: { heal: 400, cooldown: 1000 },
    });
    const tick = baseTimelineTickState({
      remainingHp: 500,
      timelineTargetHpMax: 1000,
      timelineAuras: createTimelineAuraBook(),
      abilityTotals: {},
    });
    const totals = { monsterHealTotal: 0 };
    processDueTimelineMonsterHeals(0, tick, { monsterHealSchedules: schedules }, totals, 1000);
    expect(tick.remainingHp).toBe(900);
    expect(totals.monsterHealTotal).toBe(400);

    tick.timelineAuras.open.poisoned = {
      label: "Poisoned",
      side: "target",
      startMs: 0,
      endMs: 5000,
      ticks: [],
    };
    processDueTimelineMonsterHeals(1000, tick, { monsterHealSchedules: schedules }, totals, 1000);
    expect(tick.remainingHp).toBe(1000);
    // Second tick is halved (200) but only 100 fits under max HP.
    expect(totals.monsterHealTotal).toBe(500);
    expect(tick.abilityTotals["monster:self_healing"]).toBe(500);
  });
});
