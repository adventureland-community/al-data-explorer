import { estimateSkillRotationDps } from "../skillRotationDps";
import { monsterToCombatEntity, resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../index";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("skillRotationDps", () => {
  const G = loadCombatTestG();
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("does not flag attack-share multi skills as unsimulated", () => {
    const ranger = combatTestClass(G, "ranger");
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const rotation = estimateSkillRotationDps(stats, ent, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 2,
    });
    expect(rotation.unsimulated.some((u) => u.key === "skill:3shot")).toBe(false);
    expect(rotation.unsimulated.some((u) => u.key === "skill:5shot")).toBe(false);
  });
});
