import { tryRollBurnProcOnHit, tryRollStunStatProc } from "../abilityProc";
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

describe("tryRollStunStatProc", () => {
  const debuffProcs: Record<string, number> = {};

  beforeEach(() => {
    for (const key of Object.keys(debuffProcs)) {
      delete debuffProcs[key];
    }
  });

  it("records stunned when stun stat procs on a non-lethal hit", () => {
    tryRollStunStatProc(
      50,
      { stun: 100, damage_type: "physical" },
      { hp: 10_000, armor: 0 },
      debuffProcs,
      () => 0,
    );
    expect(debuffProcs.stunned).toBe(1);
  });

  it("skips stunned on lethal hits", () => {
    tryRollStunStatProc(
      500,
      { stun: 100, damage_type: "physical" },
      { hp: 100, armor: 0 },
      debuffProcs,
      () => 0,
    );
    expect(debuffProcs.stunned).toBeUndefined();
  });
});
