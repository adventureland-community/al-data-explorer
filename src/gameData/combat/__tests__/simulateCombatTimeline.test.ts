import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import {
  combatTestClass,
  DEFAULT_COMBAT_TEST_HP,
  loadCombatTestG,
} from "../testing/combatTestFixtures";

function debuffProcCount(breakdown: ReturnType<typeof estimateTotalDps>, key: string): number {
  const line = breakdown.debuffLines?.find((l) => l.key === key);
  const match = line?.detail?.match(/(\d+) procs rolled/);
  return match ? Number(match[1]) : 0;
}

describe("simulateCombatTimeline live HP", () => {
  const G = loadCombatTestG();
  const mage = combatTestClass(G, "mage");
  const gear = { mainhand: matrixItemAtLevel("froststaff", 0) };
  const baseEnt = monsterToCombatEntity(G.monsters.ent);
  const stats = resolveCombatStatsFromLoadout({
    characterClass: mage,
    level: 80,
    gear,
    G,
  });

  it("skips freeze procs on lethal autos (server target.hp > attack)", () => {
    const rng = () => 0;
    const highHp = estimateTotalDps(stats, { ...baseEnt, hp: DEFAULT_COMBAT_TEST_HP }, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 5000,
      rng,
    });
    const lowHp = estimateTotalDps(stats, { ...baseEnt, hp: 100 }, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 5000,
      rng,
    });

    expect(debuffProcCount(highHp, "frozen")).toBeGreaterThan(0);
    expect(debuffProcCount(lowHp, "frozen")).toBe(0);
  });

  it("merchant essenceoffire throw applies eburn on 1hp targets", () => {
    const merchant = combatTestClass(G, "merchant");
    const throwGear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const merchantStats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear: throwGear,
      G,
    });
    const oneHpTarget = { ...baseEnt, hp: 1, "1hp": true as const };

    const bd = estimateTotalDps(merchantStats, oneHpTarget, G, throwGear, {
      classKey: "merchant",
      mode: "event",
      durationMs: 10_000,
      useSkillRotation: true,
      playerLevel: 80,
      throwItem: "essenceoffire",
      rng: () => 0.5,
    });

    expect(bd.abilityLines?.some((l) => l.key === "eburn")).toBe(true);
  });

  it("poisonarrow applies G.skills.poisonarrow.condition in event sim", () => {
    const ranger = combatTestClass(G, "ranger");
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const rangerStats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const target = { ...baseEnt, hp: DEFAULT_COMBAT_TEST_HP };

    const bd = estimateTotalDps(rangerStats, target, G, gear, {
      classKey: "ranger",
      mode: "event",
      durationMs: 10_000,
      mainhandWtype: "bow",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: rangerStats.mp,
      playerAttackMpCost: rangerStats.mp_cost,
      assumeConsumables: false,
      inventory: ["poison"],
      rng: () => 0.5,
    });

    expect(bd.abilityLines?.some((l) => l.key === "skill:poisonarrow")).toBe(true);
    expect(debuffProcCount(bd, "poisoned")).toBeGreaterThan(0);
  });
});
