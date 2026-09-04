import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  secondChanceEffectiveHpMultiplier,
  secondChanceProcRate,
  trySecondChanceRevive,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("secondChance helpers", () => {
  it("maps attr0 percent to proc rate", () => {
    expect(secondChanceProcRate(10)).toBeCloseTo(0.1, 5);
    expect(secondChanceProcRate(0)).toBe(0);
    expect(secondChanceProcRate(150)).toBe(1);
  });

  it("effective HP is geometric 1/(1-p)", () => {
    expect(secondChanceEffectiveHpMultiplier(10)).toBeCloseTo(1 / 0.9, 5);
    expect(secondChanceEffectiveHpMultiplier(0)).toBe(1);
    expect(secondChanceEffectiveHpMultiplier(100)).toBe(Number.POSITIVE_INFINITY);
  });

  it("trySecondChanceRevive matches server Math.random()*100 < attr0", () => {
    expect(trySecondChanceRevive(100, () => 0.99)).toBe(true);
    expect(trySecondChanceRevive(0, () => 0)).toBe(false);
    expect(trySecondChanceRevive(10, () => 0.05)).toBe(true);
    expect(trySecondChanceRevive(10, () => 0.15)).toBe(false);
  });
});

describe("secondchance in incoming DPS", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ranger = { className: "ranger", ...G.classes.ranger };
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("extends secondsToDeath by 1/(1-p) with merry bow", () => {
    const plainGear = { mainhand: matrixItemAtLevel("bow", 0) };
    const chanceGear = { mainhand: matrixItemAtLevel("merry", 0) };
    const plainStats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: plainGear,
      G,
    });
    const chanceStats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: chanceGear,
      G,
    });
    const plain = estimateIncomingDps(ent, plainStats, {
      G,
      gear: plainGear,
      classKey: "ranger",
    });
    const withChance = estimateIncomingDps(ent, chanceStats, {
      G,
      gear: chanceGear,
      classKey: "ranger",
    });
    expect(plain.secondsToDeath).not.toBeNull();
    expect(withChance.secondsToDeath).not.toBeNull();
    expect(withChance.secondsToDeath! / plain.secondsToDeath!).toBeCloseTo(1 / 0.9, 2);
    expect(withChance.debuffLines?.some((l) => l.key === "secondchance")).toBe(true);
  });
});
