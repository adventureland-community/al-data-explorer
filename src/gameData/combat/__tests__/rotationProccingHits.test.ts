import {
  buildDamagingHitTimeline,
  buildProccingHitSchedule,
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

  it("buildProccingHitSchedule uses lower quickstab damage than autos", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const autoHit = 500;
    const schedule = buildProccingHitSchedule(G, stats, ent, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
      gear,
      assumeConsumables: true,
      autoFrequency: 2,
      autoHitDamage: autoHit,
      simDurationMs: 10_000,
      comboMult: 1,
      mitigationMult: 1,
    });
    const autosOnly = Math.floor(10_000 / (1000 / 2));
    expect(schedule.length).toBeGreaterThan(autosOnly);
    const minHit = Math.min(...schedule.map((tick) => tick.hitDamage));
    const maxHit = Math.max(...schedule.map((tick) => tick.hitDamage));
    expect(minHit).toBeLessThan(maxHit * 0.45);
  });

  it("buildDamagingHitTimeline limits snowball cadence when MP starved", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("firestars", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const timeline = buildDamagingHitTimeline(G, stats, ent, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "stars",
      playerMp: 120,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
      gear,
      assumeConsumables: true,
      autoFrequency: stats.frequency ?? 0,
      autoHitDamage: 100,
      simDurationMs: 10_000,
      comboMult: 1,
      mitigationMult: 1,
    });
    const snowballHits = timeline.filter(
      (tick) => tick.procs === false && tick.hitDamage > 0 && tick.hitDamage < 50,
    );
    expect(snowballHits.length).toBeGreaterThan(0);
    expect(snowballHits.length).toBeLessThan(10_000 / 180);
  });
});
