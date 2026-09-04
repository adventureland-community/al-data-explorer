import { DpsBreakdown } from "../../gameData/combat/types";
import {
  aggregateTimelineAuraUptime,
  aggregateTimelineCastMetrics,
  auraIdentityKeys,
  buildBuffRows,
  buildCastRows,
  buildDamageRows,
  buildDebuffRows,
  buildLogRows,
  buildResourceRows,
  formatFightLogTime,
  parseUptimePercent,
  unionWindowDurationMs,
} from "../combatSimResultsModel";

const sample: DpsBreakdown = {
  hitDamage: 100,
  mitigationMult: 0.8,
  autoAttackDps: 50,
  abilityDps: 40,
  splashDps: 10,
  splashLines: [{ key: "blast", label: "Blast splash", dps: 10, detail: "2 nearby" }],
  abilityLines: [
    { key: "skill:fireball", label: "Fireball", dps: 30, detail: "rotation" },
    { key: "combo", label: "Mobbing combo", dps: 0, detail: "~45% uptime · ×1.2" },
    { key: "stack", label: "Rogue stacks", dps: 10, detail: "avg stacks" },
  ],
  debuffLines: [{ key: "poisoned", label: "Poisoned", detail: "poison ~22% uptime" }],
  sustainLines: [{ key: "lifesteal", label: "Lifesteal", perSecond: 5, detail: "5%" }],
  totalDps: 100,
  hitsToKill: 10,
};

describe("combatSimResultsModel", () => {
  it("parses uptime from detail strings", () => {
    expect(parseUptimePercent("poison ~22% uptime")).toBe(22);
    expect(parseUptimePercent("82.40% Uptime")).toBe(82.4);
    expect(parseUptimePercent("no uptime here")).toBeNull();
  });

  it("builds damage rows with percentages (includes damaging buff lines)", () => {
    const rows = buildDamageRows(sample);
    expect(rows.map((r) => r.key)).toStrictEqual(["auto", "skill:fireball", "blast", "stack"]);
    expect(rows[0].pct).toBeCloseTo(50);
    expect(rows[0].casts).toBeNull();
  });

  it("puts combo into buffs and poison into debuffs", () => {
    expect(buildBuffRows(sample).map((r) => r.key)).toStrictEqual(
      expect.arrayContaining(["combo", "stack"]),
    );
    const debuffs = buildDebuffRows(sample);
    expect(debuffs).toHaveLength(1);
    expect(debuffs[0].uptimePct).toBe(22);
  });

  it("aliases skill:mcourage with timeline mcourage for Buffs dedupe", () => {
    expect(auraIdentityKeys("skill:mcourage")).toStrictEqual(["skill:mcourage", "mcourage"]);
    expect(auraIdentityKeys("skill:mfrenzy:mp_cost")).toStrictEqual(["skill:mfrenzy:mp_cost"]);

    const withDup: DpsBreakdown = {
      ...sample,
      abilityLines: [
        ...(sample.abilityLines ?? []),
        {
          key: "skill:mcourage",
          label: "Merchant's Courage",
          dps: 0,
          detail: "+5 courage · 100% uptime (10s / 2s)",
        },
      ],
      timelineLog: {
        durationMs: 10_000,
        casts: [],
        auras: [
          {
            key: "mcourage",
            label: "Merchant's Courage",
            side: "player",
            windows: [{ startMs: 0, endMs: 10_000, ticks: [] }],
          },
        ],
        resources: [],
      },
    };
    const buffs = buildBuffRows(withDup).filter((r) => /courage/i.test(r.label));
    expect(buffs).toHaveLength(1);
    expect(buffs[0].key).toBe("skill:mcourage");
    expect(buffs[0].uptimePct).toBe(100);
  });

  it("lists class buff skill lines with uptime on the Buffs tab", () => {
    const withWarcry: DpsBreakdown = {
      ...sample,
      abilityLines: [
        ...(sample.abilityLines ?? []),
        {
          key: "skill:warcry",
          label: "War Cry",
          dps: 12,
          detail: "+10 frequency · 13% uptime (8s / 60s)",
        },
      ],
    };
    expect(buildBuffRows(withWarcry).some((r) => r.key === "skill:warcry")).toBe(true);
  });

  it("builds a filterable summary log without timeline", () => {
    const log = buildLogRows(sample);
    expect(log.some((r) => r.section === "Damage")).toBe(true);
    expect(log.some((r) => r.section === "Buffs")).toBe(true);
    expect(log.some((r) => r.section === "Debuffs")).toBe(true);
    expect(log.every((r) => r.tMs === null)).toBe(true);
  });

  it("builds a chronological fight log from timelineLog", () => {
    const withLog: DpsBreakdown = {
      ...sample,
      timelineLog: {
        durationMs: 10_000,
        casts: [
          { id: 1, tMs: 500, kind: "auto", key: "auto", label: "Auto", damage: 100 },
          { id: 2, tMs: 1500, kind: "miss", key: "auto", label: "Auto", damage: 0 },
          { id: 3, tMs: 2000, kind: "skill", key: "cleave", label: "Cleave", damage: 220 },
        ],
        auras: [
          {
            key: "burned",
            label: "Burned",
            side: "target",
            windows: [{ startMs: 1000, endMs: 4000, ticks: [2000, 3000] }],
          },
        ],
        resources: [],
      },
    };
    const log = buildLogRows(withLog);
    expect(log[0].time).toBe("0:00.500");
    expect(log[0].section).toBe("Cast");
    expect(log.some((r) => r.section === "Miss")).toBe(true);
    expect(log.some((r) => r.value === "apply" && r.label === "Burned")).toBe(true);
    expect(log.some((r) => r.value === "tick")).toBe(true);
    expect(log.some((r) => r.value === "expire")).toBe(true);
    // Chronological: cast 500 → aura apply 1000 → miss 1500 …
    expect(log.map((r) => r.tMs)).toStrictEqual(
      [...log].map((r) => r.tMs).sort((a, b) => (a ?? 0) - (b ?? 0)),
    );
    expect(log.every((r) => r.tMs != null)).toBe(true);
  });

  it("formats heal and goldsteal cast amounts in the fight log", () => {
    const withLog: DpsBreakdown = {
      ...sample,
      timelineLog: {
        durationMs: 5_000,
        casts: [
          { id: 1, tMs: 100, kind: "skill", key: "selfheal", label: "Heal", damage: 200 },
          { id: 2, tMs: 200, kind: "skill", key: "goldsteal", label: "Goldsteal", damage: 6.5 },
          { id: 3, tMs: 300, kind: "skill", key: "potion:hp", label: "HP pot", damage: 50 },
        ],
        auras: [],
        resources: [],
      },
    };
    const log = buildLogRows(withLog);
    expect(log.find((r) => r.sourceKey === "skill:selfheal")?.value).toBe("200 heal");
    expect(log.find((r) => r.sourceKey === "skill:selfheal")?.detail).toBe("Heal");
    expect(log.find((r) => r.sourceKey === "skill:goldsteal")?.value).toBe("7 gold");
    expect(log.find((r) => r.sourceKey === "skill:potion:hp")?.value).toBe("50 heal");
    expect(log.find((r) => r.sourceKey === "skill:potion:hp")?.detail).toBe("Potion");
  });

  it("formats fight log clock as m:ss.mmm", () => {
    expect(formatFightLogTime(0)).toBe("0:00.000");
    expect(formatFightLogTime(65_432)).toBe("1:05.432");
  });

  it("formulation cast rows omit invented cast counts", () => {
    const rows = buildCastRows(sample);
    expect(rows.find((r) => r.key === "auto")?.casts).toBeNull();
    expect(rows.find((r) => r.key === "skill:fireball")?.casts).toBeNull();
  });

  it("aggregates timeline casts into CPM / avg hit / miss%", () => {
    const metrics = aggregateTimelineCastMetrics({
      durationMs: 60_000,
      casts: [
        { id: 1, tMs: 0, kind: "auto", key: "auto", label: "Auto", damage: 100 },
        { id: 2, tMs: 1000, kind: "miss", key: "auto", label: "Miss", damage: 0 },
        { id: 3, tMs: 2000, kind: "skill", key: "cleave", label: "Cleave", damage: 200 },
        { id: 4, tMs: 3000, kind: "skill", key: "cleave", label: "Cleave", damage: 220 },
      ],
      auras: [],
      resources: [],
    });
    const auto = metrics.find((r) => r.key === "auto");
    const cleave = metrics.find((r) => r.key === "skill:cleave");
    expect(auto?.casts).toBe(2);
    expect(auto?.missPct).toBeCloseTo(50);
    expect(auto?.avgHit).toBeCloseTo(100);
    expect(auto?.cpm).toBeCloseTo(2);
    expect(cleave?.casts).toBe(2);
    expect(cleave?.avgHit).toBeCloseTo(210);
    expect(cleave?.cpm).toBeCloseTo(2);
  });

  it("enriches damage/cast rows from timelineLog", () => {
    const withLog: DpsBreakdown = {
      ...sample,
      timelineLog: {
        durationMs: 60_000,
        casts: [
          { id: 1, tMs: 0, kind: "auto", key: "auto", label: "Auto", damage: 80 },
          { id: 2, tMs: 500, kind: "auto", key: "auto", label: "Auto", damage: 120 },
          { id: 3, tMs: 1000, kind: "skill", key: "fireball", label: "Fireball", damage: 300 },
        ],
        auras: [],
        resources: [],
      },
    };
    const damage = buildDamageRows(withLog);
    const auto = damage.find((r) => r.key === "auto");
    expect(auto?.casts).toBe(2);
    expect(auto?.avgHit).toBeCloseTo(100);

    const casts = buildCastRows(withLog);
    expect(casts.find((r) => r.key === "auto")?.cpm).toBeCloseTo(2);
    expect(casts.find((r) => r.key === "skill:fireball")?.casts).toBe(1);
  });

  it("unions overlapping aura windows for uptime", () => {
    expect(
      unionWindowDurationMs(
        [
          { startMs: 0, endMs: 4000 },
          { startMs: 2000, endMs: 6000 },
          { startMs: 8000, endMs: 9000 },
        ],
        10_000,
      ),
    ).toBe(7000);
  });

  it("enriches buff/debuff uptime from timeline auras", () => {
    const withLog: DpsBreakdown = {
      ...sample,
      timelineLog: {
        durationMs: 10_000,
        casts: [],
        auras: [
          {
            key: "combo",
            label: "Combo",
            side: "player",
            windows: [{ startMs: 0, endMs: 5000, ticks: [] }],
          },
          {
            key: "burned",
            label: "Burned",
            side: "target",
            windows: [
              { startMs: 0, endMs: 4000, ticks: [] },
              { startMs: 2000, endMs: 6000, ticks: [] },
            ],
          },
        ],
        resources: [],
      },
    };
    const auraMetrics = aggregateTimelineAuraUptime(withLog.timelineLog!);
    expect(auraMetrics.find((a) => a.key === "burned")?.uptimePct).toBeCloseTo(60);

    const buffs = buildBuffRows(withLog);
    expect(buffs.find((r) => r.key === "combo")?.uptimePct).toBeCloseTo(50);

    const debuffs = buildDebuffRows(withLog);
    expect(debuffs.find((r) => r.key === "poisoned")?.uptimePct).toBe(22);
    expect(debuffs.find((r) => r.key === "burned")?.uptimePct).toBeCloseTo(60);
  });

  it("aggregates timeline MP pool into avg/min/max resource rows", () => {
    const withLog: DpsBreakdown = {
      ...sample,
      timelineLog: {
        durationMs: 10_000,
        casts: [],
        auras: [],
        resources: [
          {
            key: "mp",
            label: "MP",
            max: 1000,
            samples: [
              { tMs: 0, value: 1000 },
              { tMs: 5000, value: 400 },
              { tMs: 10_000, value: 400 },
            ],
          },
        ],
      },
    };
    const rows = buildResourceRows(withLog);
    const mp = rows.find((r) => r.key === "pool:mp");
    expect(mp).toBeDefined();
    expect(mp?.avg).toBeCloseTo(700);
    expect(mp?.min).toBe(400);
    expect(mp?.max).toBe(1000);
    expect(mp?.perSecond).toBeCloseTo(-60);
    expect(rows.some((r) => r.key === "lifesteal")).toBe(true);
  });
});
