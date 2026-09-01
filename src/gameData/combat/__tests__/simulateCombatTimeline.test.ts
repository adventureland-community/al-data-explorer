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

  it("priest curse applies cursed in event sim", () => {
    const priest = combatTestClass(G, "priest");
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };
    const priestStats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const target = { ...baseEnt, hp: DEFAULT_COMBAT_TEST_HP };

    const bd = estimateTotalDps(priestStats, target, G, gear, {
      classKey: "priest",
      mode: "event",
      durationMs: 10_000,
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: priestStats.mp,
      playerAttackMpCost: priestStats.mp_cost,
      rng: () => 0.5,
    });

    expect(debuffProcCount(bd, "cursed")).toBeGreaterThan(0);
  });

  it("warrior stomp applies stunned in event sim", () => {
    const warrior = combatTestClass(G, "warrior");
    const gear = { mainhand: matrixItemAtLevel("basher", 0) };
    const warriorStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const target = { ...baseEnt, hp: DEFAULT_COMBAT_TEST_HP };

    const bd = estimateTotalDps(warriorStats, target, G, gear, {
      classKey: "warrior",
      mode: "event",
      durationMs: 30_000,
      mainhandWtype: "basher",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: warriorStats.mp,
      playerAttackMpCost: warriorStats.mp_cost,
      rng: () => 0.5,
    });

    expect(debuffProcCount(bd, "stunned")).toBeGreaterThan(0);
  });

  it("mage entangle applies tangled in event sim", () => {
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const mageStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const target = { ...baseEnt, hp: DEFAULT_COMBAT_TEST_HP };

    const bd = estimateTotalDps(mageStats, target, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 40_000,
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: mageStats.mp,
      playerAttackMpCost: mageStats.mp_cost,
      assumeConsumables: false,
      inventory: ["essenceofnature"],
      rng: () => 0.5,
    });

    expect(debuffProcCount(bd, "tangled")).toBeGreaterThan(0);
  });

  it("event sim blocks magical skill hits on reflection proc (complete_attack)", () => {
    const tiger = monsterToCombatEntity(G.monsters.tiger);
    expect(tiger.reflection).toBe(100);

    const vsTiger = estimateTotalDps(stats, tiger, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 30_000,
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      rng: () => 0.05,
    });
    expect(vsTiger.autoAttackDps).toBe(0);
    const reflectionRisk = vsTiger.riskLines?.find((l) => l.key === "reflection");
    expect(reflectionRisk?.perSecond).toBeGreaterThan(0);
    expect(reflectionRisk?.detail).toContain("measured");
  });

  it("event sim dreturn risk scales with cleave multi-target hits", () => {
    const warrior = combatTestClass(G, "warrior");
    const axeGear = { mainhand: matrixItemAtLevel("axe", 0) };
    const warriorStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: axeGear,
      G,
    });
    const armadillo = monsterToCombatEntity(G.monsters.armadillo);
    expect(armadillo.dreturn).toBeGreaterThan(0);

    const common = {
      classKey: "warrior" as const,
      mode: "event" as const,
      durationMs: 20_000,
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: warriorStats.mp,
      playerAttackMpCost: warriorStats.mp_cost,
      rng: () => 0.5,
    };
    const solo = estimateTotalDps(warriorStats, armadillo, G, axeGear, {
      ...common,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(warriorStats, armadillo, G, axeGear, {
      ...common,
      splashTargetCount: 3,
    });
    const soloRisk = solo.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const mobRisk = mob.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(mobRisk).toBeGreaterThan(soloRisk);
  });

  it("event sim dreturn risk scales with explosion splash auto hits", () => {
    const paladin = combatTestClass(G, "paladin");
    const gear = { mainhand: matrixItemAtLevel("vhammer", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const armadillo = monsterToCombatEntity(G.monsters.armadillo);
    expect(armadillo.dreturn).toBeGreaterThan(0);

    const common = {
      classKey: "paladin" as const,
      mode: "event" as const,
      durationMs: 20_000,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    };
    const solo = estimateTotalDps(stats, armadillo, G, gear, {
      ...common,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, armadillo, G, gear, {
      ...common,
      splashTargetCount: 3,
    });
    const soloRisk = solo.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const mobRisk = mob.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(mobRisk).toBeGreaterThan(soloRisk);
  });
});
