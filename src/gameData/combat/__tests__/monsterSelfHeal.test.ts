import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateSecondsToKill,
  estimateTotalDps,
  monsterDegenPerSecond,
  monsterLifestealHealPerSecond,
  monsterSelfHealPerSecond,
  monsterToCombatEntity,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
  SERVER_DEGEN_DAMAGE,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import type { CombatEntity } from "../types";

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

  it("adds degen self-damage into net DPS", () => {
    // 3000 DPS - 1000 heal + 300 degen → net 2300 → ~4.35s
    expect(estimateSecondsToKill(10000, 3000, 1000, 300)).toBeCloseTo(10000 / 2300, 5);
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

  it("event sim applies self_healing to Timeline target HP", () => {
    const pink = monsterToCombatEntityFromG(G, G.monsters.pinkgoblin);
    const bd = estimateTotalDps(stats, pink, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 8_000,
      monsterAbilities: G.monsters.pinkgoblin.abilities,
      targetMonsterKey: "pinkgoblin",
      rng: () => 0.5,
    });
    expect(bd.monsterHealPerSecond).toBeGreaterThan(0);
    const targetHp = bd.timelineLog?.resources.find((r) => r.key === "hp");
    expect(targetHp).toBeDefined();
    const end = targetHp!.samples[targetHp!.samples.length - 1]?.value ?? 0;
    const start = targetHp!.samples[0]?.value ?? 0;
    expect(end).toBeGreaterThan(start * 0.5);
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
    expect(
      withPoisonBd.sustainLines?.find((l) => l.key === "monster:self_healing")?.detail,
    ).toMatch(/halved/);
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

  it("fieldgen0 degen shortens time to kill via server self-damage", () => {
    const gen = monsterToCombatEntityFromG(G, G.monsters.fieldgen0);
    const degen = monsterDegenPerSecond(G.monsters.fieldgen0.abilities);
    expect(degen.perSecond).toBe(SERVER_DEGEN_DAMAGE / 0.2);
    const withDegen = estimateTotalDps(stats, gen, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.fieldgen0.abilities,
    });
    const without = estimateTotalDps(stats, gen, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    expect(withDegen.sustainLines?.some((l) => l.key === "monster:degen")).toBe(true);
    expect(withDegen.secondsToKill).toBeLessThan(without.secondsToKill ?? Infinity);
  });

  it("redfairy heal ability counts as opposing HPS for TTK", () => {
    const fairy = monsterToCombatEntityFromG(G, G.monsters.redfairy);
    const heal = monsterSelfHealPerSecond(G.monsters.redfairy.abilities);
    expect(heal.perSecond).toBe(20000);
    expect(heal.lines.some((l) => l.key === "monster:heal")).toBe(true);
    const bd = estimateTotalDps(stats, fairy, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.redfairy.abilities,
    });
    expect(bd.monsterHealPerSecond).toBe(20000);
    expect(bd.secondsToKill).toBeNull();
  });

  it("a5 healing ability counts as self-heal HPS in solo sim", () => {
    const heal = monsterSelfHealPerSecond(G.monsters.a5.abilities);
    expect(heal.perSecond).toBeCloseTo(66000 / 0.8, 5);
    expect(heal.lines.some((l) => l.key === "monster:healing")).toBe(true);
  });
});

describe("monster lifesteal TTK", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("copies G.monsters.prat.lifesteal onto the combat entity", () => {
    expect(G.monsters.prat.lifesteal).toBe(120);
    expect(monsterToCombatEntity(G.monsters.prat).lifesteal).toBe(120);
  });

  it("opposes outgoing TTK with prat lifesteal HPS", () => {
    const prat = monsterToCombatEntity(G.monsters.prat);
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const heal = monsterLifestealHealPerSecond(prat, stats);
    expect(heal.perSecond).toBeGreaterThan(0);
    expect(heal.lines[0]?.key).toBe("monster:lifesteal");

    const withLs = estimateTotalDps(stats, prat, G, gear, { classKey: "warrior" });
    const withoutLs = estimateTotalDps(
      stats,
      { ...prat, lifesteal: undefined } as CombatEntity,
      G,
      gear,
      {
        classKey: "warrior",
      },
    );
    expect(withLs.monsterHealPerSecond).toBeCloseTo(heal.perSecond, 5);
    expect(withLs.sustainLines?.some((l) => l.key === "monster:lifesteal")).toBe(true);
    expect(withoutLs.monsterHealPerSecond ?? 0).toBe(0);
    const withTtK = withLs.secondsToKill;
    const withoutTtK = withoutLs.secondsToKill;
    const ttkWorse =
      withTtK == null ? withoutTtK != null : withoutTtK != null && withTtK > withoutTtK;
    expect(ttkWorse).toBe(true);
  });

  it("goo without lifesteal is unchanged", () => {
    const goo = monsterToCombatEntity(G.monsters.goo);
    expect(goo.lifesteal).toBeUndefined();
    const heal = monsterLifestealHealPerSecond(goo, {
      armor: 0,
      hp: 1000,
    });
    expect(heal.perSecond).toBe(0);
  });
});
