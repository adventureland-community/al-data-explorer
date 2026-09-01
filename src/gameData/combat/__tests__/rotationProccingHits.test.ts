import {
  collectRotationProccingSkillLines,
  rotationProccingHitFrequency,
} from "../rotationProccingHits";
import {
  loadCombatTestG,
  combatTestClass,
  combatTestMonsterEntityPlain,
} from "../testing/combatTestFixtures";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { resolveCombatStatsFromLoadout } from "../index";

describe("rotationProccingHits", () => {
  const G = loadCombatTestG();
  const ent = combatTestMonsterEntityPlain(G, "ent");

  it("collectRotationProccingSkillLines includes slot-gated zapperzap", () => {
    const mage = combatTestClass(G, "mage");
    const gear = { ring1: matrixItemAtLevel("zapper", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const withoutGear = collectRotationProccingSkillLines(G, stats, ent, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const withZapper = collectRotationProccingSkillLines(G, stats, ent, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      gear,
      assumeConsumables: true,
    });
    expect(withZapper.some((line) => line.key === "skill:zapperzap")).toBe(true);
    expect(withoutGear.some((line) => line.key === "skill:zapperzap")).toBe(false);
  });

  it("rotationProccingHitFrequency adds proccing rogue skills beyond autos", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const autoFreq = stats.frequency ?? 0;
    const withRotation = rotationProccingHitFrequency(G, stats, ent, autoFreq, {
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
