import { readFileSync } from "fs";
import { join } from "path";

import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { tankyTarget } from "../testing/combatTestFixtures";

describe("formulation burn uses mitigated hit", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("firestaff burn DPS drops vs ent resistance vs goo", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const vsGoo = estimateTotalDps(
      stats,
      tankyTarget(monsterToCombatEntity(G.monsters.goo)),
      G,
      gear,
      {
        classKey: "mage",
      },
    );
    const vsEnt = estimateTotalDps(stats, monsterToCombatEntity(G.monsters.ent), G, gear, {
      classKey: "mage",
    });
    const gooBurn = vsGoo.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    const entBurn = vsEnt.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    expect(gooBurn).toBeGreaterThan(0);
    expect(entBurn).toBeGreaterThan(0);
    expect(entBurn).toBeLessThan(gooBurn);
    // ceil(intensity/5) makes burn slightly non-linear vs hit ratio
    expect(entBurn / gooBurn).toBeCloseTo(vsEnt.hitDamage / vsGoo.hitDamage, 1);
  });

  it("physical fireblade burn scales with armor mitigation", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("fireblade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const vsGoo = estimateTotalDps(
      stats,
      tankyTarget(monsterToCombatEntity(G.monsters.goo)),
      G,
      gear,
      {
        classKey: "warrior",
      },
    );
    const vsWolfie = estimateTotalDps(stats, monsterToCombatEntity(G.monsters.wolfie), G, gear, {
      classKey: "warrior",
    });
    const gooBurn = vsGoo.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    const wolfieBurn = vsWolfie.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    expect(gooBurn).toBeGreaterThan(0);
    expect(wolfieBurn).toBeLessThan(gooBurn);
    expect(wolfieBurn / gooBurn).toBeCloseTo(vsWolfie.hitDamage / vsGoo.hitDamage, 1);
  });
});
