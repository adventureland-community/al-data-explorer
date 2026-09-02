import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("resolveCombatStatsFromLoadout weapon loadouts", () => {
  const G = loadCombatTestG();

  it("rogue dual identical daggers sums offhand attack at 0.7× (server item_attack)", () => {
    const rogue = combatTestClass(G, "rogue");
    const dagger = matrixItemAtLevel("dagger", 0);
    const mainOnly = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: { mainhand: dagger },
      G,
    });
    const dual = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: { mainhand: dagger, offhand: dagger },
      G,
    });
    expect(dual.attack / mainOnly.attack).toBeCloseTo(1.7, 1);
  });

  it("warrior doublehand axe applies G.classes.warrior.doublehand.axe slot mods", () => {
    const warrior = combatTestClass(G, "warrior");
    const doublehand = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("bataxe", 0) },
      G,
    });
    const oneHand = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("vsword", 0) },
      G,
    });
    const doublehandMods = G.classes.warrior.doublehand?.axe;
    expect(doublehandMods?.frequency).toBe(-10);
    expect(doublehandMods?.mp_cost).toBe(6);
    expect(doublehand.frequency).toBeDefined();
    expect(oneHand.frequency).toBeDefined();
    expect(oneHand.frequency! - doublehand.frequency!).toBeCloseTo(0.1, 5);
  });

  it("matrixItemAtLevel axe alias resolves to bataxe weapon stats from G", () => {
    const warrior = combatTestClass(G, "warrior");
    const viaAlias = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("axe", 0) },
      G,
    });
    const explicit = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("bataxe", 0) },
      G,
    });
    expect(viaAlias.attack).toBe(explicit.attack);
    expect(viaAlias.frequency).toBe(explicit.frequency);
  });
});
