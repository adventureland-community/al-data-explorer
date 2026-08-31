import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateSecondsToKill,
  estimateTotalDps,
  monsterSelfHealPerSecond,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("monsterSelfHealPerSecond", () => {
  it("computes HPS from self_healing cooldown", () => {
    const result = monsterSelfHealPerSecond({
      self_healing: { heal: 96000, cooldown: 4000 },
    });
    expect(result.perSecond).toBe(24000);
    expect(result.lines[0]?.key).toBe("monster:self_healing");
  });

  it("halves heal when target is poisoned (server conditions loop)", () => {
    const clean = monsterSelfHealPerSecond({
      self_healing: { heal: 4800, cooldown: 2000 },
    });
    const poisoned = monsterSelfHealPerSecond(
      { self_healing: { heal: 4800, cooldown: 2000 } },
      { targetPoisoned: true },
    );
    expect(poisoned.perSecond).toBe(clean.perSecond / 2);
    expect(poisoned.lines[0]?.detail).toMatch(/halved/);
  });
});

describe("estimateSecondsToKill", () => {
  it("returns null when heal meets or exceeds DPS", () => {
    expect(estimateSecondsToKill(10000, 1000, 1000)).toBeNull();
    expect(estimateSecondsToKill(10000, 500, 1000)).toBeNull();
  });

  it("uses net DPS after heal", () => {
    expect(estimateSecondsToKill(10000, 3000, 1000)).toBeCloseTo(5, 5);
  });
});

describe("self_healing in outgoing DPS", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("pinkgoblin self_healing makes TTK null when heal exceeds DPS", () => {
    const pink = monsterToCombatEntityFromG(G, G.monsters.pinkgoblin);
    const bd = estimateTotalDps(stats, pink, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.pinkgoblin.abilities,
      targetMonsterKey: "pinkgoblin",
    });
    expect(bd.monsterHealPerSecond).toBe(24000);
    expect(bd.totalDps).toBeLessThan(24000);
    expect(bd.secondsToKill).toBeNull();
    expect(bd.sustainLines?.some((l) => l.key === "monster:self_healing")).toBe(true);
  });

  it("poison gear halves opposing self_healing HPS", () => {
    const withPoison = {
      mainhand: matrixItemAtLevel("axe", 0),
      orb: matrixItemAtLevel("test_orb", 0),
    };
    const pink = monsterToCombatEntityFromG(G, G.monsters.pinkgoblin);
    const clean = estimateTotalDps(stats, pink, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.pinkgoblin.abilities,
    });
    const poisonedStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: withPoison,
      G,
    });
    const withPoisonBd = estimateTotalDps(poisonedStats, pink, G, withPoison, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.pinkgoblin.abilities,
    });
    expect(withPoisonBd.monsterHealPerSecond).toBe((clean.monsterHealPerSecond ?? 0) / 2);
    expect(withPoisonBd.sustainLines?.find((l) => l.key === "monster:self_healing")?.detail).toMatch(
      /halved/,
    );
  });

  it("modest self_healing extends time to kill vs no heal", () => {
    const modest = {
      ...G.monsters.goo,
      abilities: { self_healing: { heal: 10, cooldown: 2000 } },
    };
    const target = monsterToCombatEntityFromG(G, modest);
    const withHeal = estimateTotalDps(stats, target, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: modest.abilities,
    });
    const without = estimateTotalDps(stats, target, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    expect(withHeal.monsterHealPerSecond).toBe(5);
    expect(without.totalDps).toBeGreaterThan(5);
    expect(without.secondsToKill).toBeCloseTo((target.hp ?? 0) / without.totalDps, 5);
    expect(withHeal.secondsToKill).toBeGreaterThan(without.secondsToKill ?? 0);
  });
});
