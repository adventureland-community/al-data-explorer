import { readFileSync } from "fs";
import { join } from "path";

import {
  TIMELINE_EVENT_CAP,
  buildTimelineLanes,
  pushTimelineEvent,
  type CombatTimelineEvent,
} from "../combatTimelineEvents";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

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

  it("groups misses onto the auto lane", () => {
    const lanes = buildTimelineLanes([
      { id: 0, tMs: 0, kind: "auto", key: "auto", label: "Auto attack", damage: 10 },
      { id: 1, tMs: 100, kind: "miss", key: "auto", label: "Auto attack", damage: 0 },
      { id: 2, tMs: 200, kind: "skill", key: "burst", label: "Energy Burst", damage: 50 },
    ]);
    expect(lanes.map((l) => l.key)).toEqual(["auto", "burst"]);
    expect(lanes[0].events).toHaveLength(2);
  });

  it("event sim breakdown includes timeline markers", () => {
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
    expect(bd.timelineEvents?.length).toBeGreaterThan(0);
    expect(bd.timelineEvents?.some((e) => e.kind === "auto")).toBe(true);
  });
});
