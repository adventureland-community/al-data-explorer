import { tryRollBurnProcOnHit } from "../abilityProc";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("tryRollBurnProcOnHit", () => {
  const G = loadCombatTestG();
  const burnAbility = { key: "burn", attr0: 100 };

  it("applies burn when proc roll succeeds", () => {
    const burns = tryRollBurnProcOnHit([], 500, burnAbility, { hp: 10_000, armor: 0 }, G, () => 0);
    expect(burns).toHaveLength(1);
    expect(burns[0]?.intensity).toBeGreaterThan(0);
  });

  it("skips burn on lethal hits (server target.hp > attack)", () => {
    const burns = tryRollBurnProcOnHit([], 500, burnAbility, { hp: 100, armor: 0 }, G, () => 0);
    expect(burns).toHaveLength(0);
  });

  it("skips burn when proc roll fails", () => {
    const burns = tryRollBurnProcOnHit([], 500, burnAbility, { hp: 10_000, armor: 0 }, G, () => 1);
    expect(burns).toHaveLength(0);
  });
});
