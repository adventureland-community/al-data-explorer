import { DpsBreakdown } from "../../gameData/combat/types";
import {
  buildBuffRows,
  buildDamageRows,
  buildDebuffRows,
  buildLogRows,
  parseUptimePercent,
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
    expect(rows.map((r) => r.key)).toEqual(["auto", "skill:fireball", "blast", "stack"]);
    expect(rows[0].pct).toBeCloseTo(50);
  });

  it("puts combo into buffs and poison into debuffs", () => {
    expect(buildBuffRows(sample).map((r) => r.key)).toEqual(
      expect.arrayContaining(["combo", "stack"]),
    );
    const debuffs = buildDebuffRows(sample);
    expect(debuffs).toHaveLength(1);
    expect(debuffs[0].uptimePct).toBe(22);
  });

  it("builds a filterable log of sections", () => {
    const log = buildLogRows(sample);
    expect(log.some((r) => r.section === "Damage")).toBe(true);
    expect(log.some((r) => r.section === "Buffs")).toBe(true);
    expect(log.some((r) => r.section === "Debuffs")).toBe(true);
  });
});
