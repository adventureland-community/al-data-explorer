import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { collectMonsterOnHitPlayerConditionKeys } from "../monsterOnHitPlayerDebuffs";

describe("monster on-hit player debuffs (putrid)", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("server override applies putrid conditions for gpurplepro", () => {
    const keys = collectMonsterOnHitPlayerConditionKeys(
      G.monsters.gpurplepro.abilities,
      "gpurplepro",
    );
    expect(keys).toEqual(["poisoned", "cursed"]);
  });

  it("reduces outgoing DPS vs gpurplepro from poisoned + cursed on-hit", () => {
    const ent = monsterToCombatEntityFromG(G, G.monsters.ent);
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.ent.abilities,
      targetMonsterKey: "ent",
    });
    const vsPurple = estimateTotalDps(stats, purple, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
    });
    expect(vsPurple.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(vsPurple.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(vsPurple.totalDps).toBeLessThan(vsEnt.totalDps * 0.85);
  });

  it("increases incoming DPS vs gpurplepro from cursed incdmgamp on-hit", () => {
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const hitFreq = stats.frequency ?? 0;
    const plain = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities,
      playerHitFrequency: hitFreq,
      targetMonsterKey: "gpurplepro",
    });
    const noOnHit = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities,
      playerHitFrequency: 0,
      targetMonsterKey: "gpurplepro",
    });
    expect(plain.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(plain.totalDps).toBeGreaterThan(noOnHit.totalDps * 1.1);
  });

  it("reads putrid from G.abilities when present", () => {
    const keys = collectMonsterOnHitPlayerConditionKeys({
      putrid: { poison: true, curse: false },
    });
    expect(keys).toEqual(["poisoned"]);
  });
});
