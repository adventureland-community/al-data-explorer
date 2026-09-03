import { incomingProccingHitFrequency } from "../incomingHitFrequency";
import {
  loadCombatTestG,
  combatTestClass,
  combatTestMonsterEntityPlain,
} from "../testing/combatTestFixtures";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { resolveCombatStatsFromLoadout } from "../index";

describe("incomingProccingHitFrequency", () => {
  const G = loadCombatTestG();
  const ent = combatTestMonsterEntityPlain(G, "ent");

  it("returns auto frequency when skill rotation is off", () => {
    const warrior = combatTestClass(G, "warrior");
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const autoFreq = stats.frequency ?? 0;
    expect(incomingProccingHitFrequency(G, stats, ent, autoFreq, { useSkillRotation: false })).toBe(
      autoFreq,
    );
  });

  it("adds proccing skill hit rate for rogue rotation", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const autoFreq = stats.frequency ?? 0;
    const withRotation = incomingProccingHitFrequency(G, stats, ent, autoFreq, {
      useSkillRotation: true,
      classKey: "rogue",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
      mainhandWtype: "dagger",
      gear,
      assumeConsumables: true,
    });
    expect(withRotation).toBeGreaterThan(autoFreq);
  });
});
