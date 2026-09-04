import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("resolveCombatStatsFromLoadout weapon loadouts", () => {
  const G = loadCombatTestG();

  it("rogue dual identical daggers: offhand item_attack ×0.7 plus full a_attack (server)", () => {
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
    // Server apply_stats maps attack→a_attack for every weapon, and also folds attack into
    // item_attack (offhand ×0.7). Total attack ratio is not 1.7 once class base + a_attack count.
    const weaponAtk = G.items.dagger.attack as number;
    const dex = mainOnly.dex ?? 0;
    const classAtk = G.classes.rogue.attack as number;
    const expectedMain = Math.round(classAtk + Math.max(weaponAtk, 5) * (dex / 20) + weaponAtk);
    const expectedDual = Math.round(
      classAtk + Math.max(weaponAtk + weaponAtk * 0.7, 5) * (dex / 20) + weaponAtk * 2,
    );
    expect(mainOnly.a_attack).toBe(weaponAtk);
    expect(dual.a_attack).toBe(weaponAtk * 2);
    expect(mainOnly.attack).toBe(expectedMain);
    expect(dual.attack).toBe(expectedDual);
    expect(dual.attack).toBeGreaterThan(mainOnly.attack ?? 0);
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
