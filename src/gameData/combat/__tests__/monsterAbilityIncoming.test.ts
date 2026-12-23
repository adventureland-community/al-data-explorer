import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateMonsterAbilityIncoming,
  collectSkippedMonsterAbilityEffects,
  collectEscapistTargetEffects,
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
  collectUnsimulatedOnHitEffects,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("monster aura abilities", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("dampening_aura on a7 shows dampened debuff line", () => {
    const lucinda = G.monsters.a7;
    const monster = monsterToCombatEntityFromG(G, lucinda);
    const result = estimateMonsterAbilityIncoming(lucinda.abilities, G, monster, player);
    expect(result.debuffLines.some((l) => l.key === "dampened")).toBe(true);
    expect(result.debuffLines.find((l) => l.key === "dampened")?.detail).toMatch(/300 range/);
  });

  it("weakness_aura on bscorpion shows weakness debuff line", () => {
    const scorpion = G.monsters.bscorpion;
    const monster = monsterToCombatEntityFromG(G, scorpion);
    const result = estimateMonsterAbilityIncoming(scorpion.abilities, G, monster, player);
    expect(result.debuffLines.some((l) => l.key === "weakness")).toBe(true);
  });

  it("curse_aura on a8 increases incoming damage via player incdmgamp", () => {
    const angel = G.monsters.a8;
    const monster = monsterToCombatEntityFromG(G, angel);
    const withoutAura = estimateIncomingDps(monster, player, {
      G,
      abilities: {},
      playerHitFrequency: player.frequency,
      playerStats: player,
      playerLevel: 80,
    });
    const withAura = estimateIncomingDps(monster, player, {
      G,
      abilities: angel.abilities,
      playerHitFrequency: player.frequency,
      playerStats: player,
      playerLevel: 80,
    });
    expect(withAura.totalDps).toBeGreaterThan(withoutAura.totalDps);
    expect(withAura.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
  });

  it("models warp_on_hit uptime on outgoing DPS vs harpy", () => {
    const harpy = monsterToCombatEntityFromG(G, G.monsters.harpy);
    const w = { className: "warrior", ...G.classes.warrior };
    const testGear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: w,
      level: 80,
      gear: testGear,
      G,
    });
    const skipped = collectSkippedMonsterAbilityEffects(G, G.monsters.harpy.abilities);
    expect(skipped.some((e) => e.key === "mability:warp_on_hit")).toBe(false);

    const plain = estimateTotalDps(stats, harpy, G, testGear, { classKey: "warrior" });
    const vsHarpy = estimateTotalDps(stats, harpy, G, testGear, {
      classKey: "warrior",
      monsterAbilities: G.monsters.harpy.abilities,
      targetMonsterKey: "harpy",
    });
    expect(vsHarpy.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(vsHarpy.totalDps).toBeLessThan(plain.totalDps);
    expect(vsHarpy.unsimulatedEffects?.some((e) => e.key === "mability:warp_on_hit")).toBeFalsy();
  });

  it("weaver weave lengthens harpy warp chase and cuts outgoing and incoming DPS", () => {
    const harpy = monsterToCombatEntityFromG(G, G.monsters.harpy);
    const ranger = { className: "ranger", ...G.classes.ranger };
    const weaver = { mainhand: matrixItemAtLevel("weaver", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: weaver,
      G,
    });
    const { abilities } = G.monsters.harpy;
    const unscaled = estimateTotalDps(stats, harpy, G, weaver, {
      classKey: "ranger",
      monsterAbilities: abilities,
      playerLevel: 80,
    });
    const scaled = estimateTotalDps(stats, harpy, G, weaver, {
      classKey: "ranger",
      monsterAbilities: abilities,
      targetMonsterKey: "harpy",
      playerLevel: 80,
    });
    expect(scaled.debuffLines?.some((l) => l.key === "woven")).toBe(true);
    expect(scaled.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(scaled.totalDps).toBeLessThan(unscaled.totalDps);

    const incomingUnscaled = estimateIncomingDps(harpy, stats, {
      G,
      abilities,
      playerHitFrequency: stats.frequency,
      playerAbilities: { weave: { key: "weave", attr0: 0, unlimited: false } },
    });
    const incomingScaled = estimateIncomingDps(harpy, stats, {
      G,
      abilities,
      targetMonsterKey: "harpy",
      playerHitFrequency: stats.frequency,
      playerAbilities: { weave: { key: "weave", attr0: 0, unlimited: false } },
    });
    expect(incomingScaled.totalDps).toBeLessThan(incomingUnscaled.totalDps);
    expect(incomingScaled.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
  });

  it("models escapist tinyp chase downtime on outgoing DPS", () => {
    expect(G.monsters.tinyp.escapist).toBe(true);
    const tinyp = monsterToCombatEntityFromG(G, G.monsters.tinyp);
    const goo = monsterToCombatEntityFromG(G, G.monsters.goo);
    const testGear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: testGear,
      G,
    });
    expect(
      collectEscapistTargetEffects(G, {
        targetMonsterKey: "tinyp",
        classKey: "warrior",
        gear: testGear,
      }),
    ).toHaveLength(0);

    const vsGoo = estimateTotalDps(stats, goo, G, testGear, {
      classKey: "warrior",
      targetMonsterKey: "goo",
    });
    const vsTinyp = estimateTotalDps(stats, tinyp, G, testGear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
    });
    expect(vsTinyp.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(true);
    expect(vsTinyp.autoAttackDps).toBe(0);
    expect(vsTinyp.totalDps).toBeLessThan(vsGoo.totalDps);
    expect(collectEscapistTargetEffects(G, { targetMonsterKey: "goo" })).toHaveLength(0);
  });

  it("fieldgen dampening suppresses escapist chase downtime vs tinyp", () => {
    const tinyp = monsterToCombatEntityFromG(G, G.monsters.tinyp);
    const testGear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: testGear,
      G,
    });
    const withPort = estimateTotalDps(stats, tinyp, G, testGear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
    });
    const dampened = estimateTotalDps(stats, tinyp, G, testGear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
      assumeFieldgenDampening: true,
    });
    expect(withPort.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(true);
    expect(dampened.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(false);
    expect(dampened.debuffLines?.some((l) => l.key === "dampened")).toBe(true);
    expect(dampened.totalDps).toBeGreaterThan(withPort.totalDps);
  });

  it("orboftemporal temporalsurge is flagged as spawn hasten, not gear DPS", () => {
    const testGear = { orb: matrixItemAtLevel("orboftemporal", 0) };
    const unsim = collectUnsimulatedOnHitEffects(testGear, G, "mage", "magical");
    const row = unsim.find(
      (e) => e.key === "ability-temporalsurge" || e.key.includes("temporalsurge"),
    );
    expect(row?.reason).toMatch(/respawn|spawn/i);
  });
});
