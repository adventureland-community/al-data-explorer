import { readFileSync } from "fs";
import { join } from "path";
import {
  TIMELINE_EVENT_CAP,
  applyTimelineAura,
  aurasActiveAt,
  buildTimelineLanes,
  createTimelineAuraBook,
  damageDealtUpTo,
  finalizeTimelineAuras,
  lastCastAtOrBefore,
  pushTimelineEvent,
  recentCastsAt,
  sampleResourceAt,
  timelineSeekMsFromClick,
  buildResourceCurvePaths,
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

  it("merges overlapping aura refreshes into one window", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "cursed", "Cursed", "target", 0, 5000);
    applyTimelineAura(book, "cursed", "Cursed", "target", 3000, 8000);
    const series = finalizeTimelineAuras(book, 30_000);
    expect(series).toHaveLength(1);
    expect(series[0].windows).toStrictEqual([{ startMs: 0, endMs: 8000, ticks: [] }]);
  });

  it("samples replay HUD helpers at a playhead", () => {
    const log = {
      durationMs: 4000,
      casts: [
        { id: 0, tMs: 0, kind: "auto" as const, key: "auto", label: "Auto", damage: 10 },
        { id: 1, tMs: 2000, kind: "skill" as const, key: "burst", label: "Burst", damage: 40 },
      ],
      auras: [
        {
          key: "cursed",
          label: "Cursed",
          side: "target" as const,
          windows: [{ startMs: 500, endMs: 2500, ticks: [] }],
        },
      ],
      resources: [
        {
          key: "mp",
          label: "MP",
          max: 100,
          samples: [
            { tMs: 0, value: 100 },
            { tMs: 2000, value: 0 },
          ],
        },
      ],
    };
    expect(sampleResourceAt(log.resources[0], 1000)).toBe(100);
    expect(sampleResourceAt(log.resources[0], 2000)).toBe(0);
    expect(aurasActiveAt(log, 1000).map((a) => a.key)).toStrictEqual(["cursed"]);
    expect(aurasActiveAt(log, 3000)).toHaveLength(0);
    expect(lastCastAtOrBefore(log, 1500)?.label).toBe("Auto");
    expect(recentCastsAt(log, 2100, 500).map((c) => c.key)).toStrictEqual(["burst"]);
    expect(damageDealtUpTo(log, 2500)).toBe(50);
  });

  it("excludes heal and goldsteal casts from damageDealtUpTo", () => {
    expect(
      damageDealtUpTo(
        {
          durationMs: 5_000,
          casts: [
            { id: 0, tMs: 0, kind: "auto", key: "auto", label: "Auto", damage: 40 },
            { id: 1, tMs: 100, kind: "skill", key: "selfheal", label: "Heal", damage: 200 },
            { id: 2, tMs: 200, kind: "skill", key: "goldsteal", label: "Goldsteal", damage: 6 },
          ],
          auras: [],
          resources: [],
        },
        5_000,
      ),
    ).toBe(40);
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
    expect(lanes.map((l) => l.kind)).toStrictEqual(["resource", "cast", "cast", "aura"]);
    expect(lanes[1].key).toBe("auto");
  });

  it("maps timeline track clicks to fight time", () => {
    expect(timelineSeekMsFromClick(50, 0, 100, 10_000)).toBe(5_000);
    expect(timelineSeekMsFromClick(-10, 0, 100, 10_000)).toBe(0);
    expect(timelineSeekMsFromClick(200, 0, 100, 10_000)).toBe(10_000);
    expect(timelineSeekMsFromClick(75, 50, 100, 8_000)).toBe(2_000);
  });

  it("builds a closed SVG area path for resource samples", () => {
    const curves = buildResourceCurvePaths({
      samples: [
        { tMs: 0, value: 100 },
        { tMs: 5000, value: 40 },
      ],
      durationMs: 10_000,
      widthPx: 200,
      heightPx: 40,
      max: 100,
    });
    expect(curves).not.toBeNull();
    expect(curves!.area.startsWith("M ")).toBe(true);
    expect(curves!.area.endsWith(" Z")).toBe(true);
    expect(curves!.line.startsWith("M ")).toBe(true);
    expect(curves!.line.includes(" Z")).toBe(false);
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
    expect(bd.timelineLog?.resources.some((r) => r.key === "hp")).toBe(true);
    expect(bd.timelineLog?.resources.some((r) => r.key === "player_hp")).toBe(true);
  });
});
