import { computeMatrixItemSim } from "../itemSimContext";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("computeMatrixItemSim", () => {
  const G = loadCombatTestG();

  it("fieldgen dampening raises DPS vs escapist tinyp", () => {
    const warrior = combatTestClass(G, "warrior");
    const withPort = computeMatrixItemSim({
      itemKey: "bataxe",
      upgradeLevel: 0,
      characterClass: warrior,
      playerLevel: 80,
      targetMonsterKey: "tinyp",
      G,
      assumeFieldgenDampening: false,
    });
    const dampened = computeMatrixItemSim({
      itemKey: "bataxe",
      upgradeLevel: 0,
      characterClass: warrior,
      playerLevel: 80,
      targetMonsterKey: "tinyp",
      G,
      assumeFieldgenDampening: true,
    });
    expect(withPort).not.toBeNull();
    expect(dampened).not.toBeNull();
    expect(withPort!.breakdown.totalDps).toBe(0);
    expect(dampened!.breakdown.totalDps).toBeGreaterThan(0);
    expect(dampened!.breakdown.debuffLines?.some((l) => l.key === "dampened")).toBe(true);
  });
});
