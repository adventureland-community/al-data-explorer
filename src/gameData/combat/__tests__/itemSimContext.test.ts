import { computeMatrixItemSim, getItemSimEquipNotes } from "../itemSimContext";
import { matrixItemAtLevel } from "../resolveCombatStats";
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
    expect(withPort!.breakdown.autoAttackDps).toBe(0);
    expect(withPort!.breakdown.totalDps).toBe(0);
    expect(dampened!.breakdown.autoAttackDps).toBeGreaterThan(0);
    expect(dampened!.breakdown.debuffLines?.some((l) => l.key === "dampened")).toBe(true);
  });

  it("loadout sim notes dual wield when offhand weapon equipped", () => {
    const rogue = combatTestClass(G, "rogue");
    const dagger = matrixItemAtLevel("dagger", 0);
    const notes = getItemSimEquipNotes({
      gItem: G.items.dagger,
      characterClass: rogue,
      className: "rogue",
      simScope: "loadout",
      resolvedGear: { mainhand: dagger, offhand: dagger },
      items: G.items,
    });
    expect(notes.some((n) => n.text.includes("Dual wield"))).toBe(true);
  });
});
