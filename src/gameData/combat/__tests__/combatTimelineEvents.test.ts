import {
  TIMELINE_EVENT_CAP,
  applyTimelineAura,
  buildTimelineLanes,
  createTimelineAuraBook,
  finalizeTimelineAuras,
  pushTimelineEvent,
  type CombatTimelineEvent,
} from "../combatTimelineEvents";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { readFileSync } from "fs";
import { join } from "path";

describe("combatTimelineEvents", () => {
  it("caps pushed events", () => {
    const events: CombatTimelineEvent[] = [];
    for (let i = 0; i < TIMELINE_EVENT_CAP + 10; i += 1) {
      pushTimelineEvent(events, {
        tMs: i,
        kind: "auto",
        key: "auto",
        label: "Auto attack",
        damage: 1,
      });
    }
    expect(events).toHaveLength(TIMELINE_EVENT_CAP);
  });

  it("merges overlapping aura refreshes into one window", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "cursed", "Cursed", "target", 0, 5000);
    applyTimelineAura(book, "cursed", "Cursed", "target", 3000, 8000);
    const series = finalizeTimelineAuras(book, 30_000);
    expect(series).toHaveLength(1);
    expect(series[0].windows).toEqual([{ startMs: 0, endMs: 8000, ticks: [] }]);
  });

  it("groups casts, auras, and resources into ordered lanes", () => {
    const lanes = buildTimelineLanes({
      durationMs: 10_000,
      casts: [
        { id: 0, tMs: 0, kind: "auto", key: "auto", label: "Auto attack", damage: 10 },
        { id: 1, tMs: 100, kind: "miss", key: "auto", label: "Auto attack", damage: 0 },
        { id: 2, tMs: 200, kind: "skill", key: "burst", label: "Energy Burst", damage: 50 },
      ],
      auras: [
        {
          key: "cursed",
          label: "Cursed",
          side: "target",
          windows: [{ startMs: 0, endMs: 2000, ticks: [] }],
        },
      ],
      resources: [{ key: "mp", label: "MP", max: 100, samples: [{ tMs: 0, value: 80 }] }],
    });
    expect(lanes.map((l) => l.kind)).toEqual(["resource", "cast", "cast", "aura"]);
    expect(lanes[1].key).toBe("auto");
  });

  it("event sim breakdown includes casts and auras in timelineLog", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, monsterToCombatEntity(G.monsters.ent), G, gear, {
      mode: "event",
      durationMs: 5_000,
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "staff",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.timelineLog?.casts.length).toBeGreaterThan(0);
    expect(bd.timelineLog?.casts.some((e) => e.kind === "auto")).toBe(true);
    expect(bd.timelineLog?.resources.some((r) => r.key === "mp")).toBe(true);
  });
});
