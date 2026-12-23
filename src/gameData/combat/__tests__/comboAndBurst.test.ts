import { comboDamageMultiplier } from "../comboMultiplier";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("comboDamageMultiplier", () => {
  it("returns 1 for single stack", () => {
    expect(comboDamageMultiplier(1, 100)).toBe(1);
  });

  it("ramps at combo 2 and caps by attack", () => {
    expect(comboDamageMultiplier(2, 100)).toBeCloseTo(1.62);
    expect(comboDamageMultiplier(2, 1000)).toBeCloseTo(1.2);
  });

  it("uses combo/4 above 10 stacks", () => {
    expect(comboDamageMultiplier(12, 50)).toBeCloseTo(3);
  });
});

describe("combo in estimateTotalDps", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const warrior = { className: "warrior", ...data.classes.warrior };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("increases auto DPS with mobbing combo stacks", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, { classKey: "warrior", comboStacks: 1 });
    const mob = estimateTotalDps(stats, ent, G, gear, { classKey: "warrior", comboStacks: 5 });
    expect(mob.autoAttackDps).toBeGreaterThan(solo.autoAttackDps);
  });

  it("formulation auto combo uses complete_attack ceil not linear multiply", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      comboStacks: 1,
      expectedEvasion: false,
      expectedCrit: false,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      comboStacks: 5,
      expectedEvasion: false,
      expectedCrit: false,
    });
    expect(mob.autoAttackDps).toBeGreaterThan(solo.autoAttackDps);
    const linear = solo.autoAttackDps * comboDamageMultiplier(5, stats.attack);
    expect(mob.autoAttackDps).not.toBeCloseTo(linear, 5);
  });

  it("combo mult skips skills without G.skills.*.procs (burst, purify)", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const mageGear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const mageStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: mageGear,
      G,
    });
    const opts = {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: mageStats.mp,
      playerAttackMpCost: mageStats.mp_cost,
    };
    const solo = estimateTotalDps(mageStats, ent, G, mageGear, { ...opts, comboStacks: 1 });
    const mob = estimateTotalDps(mageStats, ent, G, mageGear, { ...opts, comboStacks: 5 });
    const burstSolo = solo.abilityLines?.find((l) => l.key === "skill:burst")?.dps ?? 0;
    const burstMob = mob.abilityLines?.find((l) => l.key === "skill:burst")?.dps ?? 0;
    expect(burstMob).toBeCloseTo(burstSolo, 5);
    expect(mob.autoAttackDps).toBeGreaterThan(solo.autoAttackDps);
  });

  it("event sim applies combo to proccing skills only", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const palGear = { mainhand: matrixItemAtLevel("mace", 0) };
    const palStats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear: palGear,
      G,
    });
    const base = {
      classKey: "paladin",
      useSkillRotation: true,
      mode: "event" as const,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: palStats.mp,
      playerAttackMpCost: palStats.mp_cost,
      durationMs: 60_000,
      assumePlayerInvincible: true,
      rng: () => 0.5,
    };
    const solo = estimateTotalDps(palStats, ent, G, palGear, { ...base, comboStacks: 1 });
    const mob = estimateTotalDps(palStats, ent, G, palGear, { ...base, comboStacks: 5 });
    const smashSolo = solo.abilityLines?.find((l) => l.key === "skill:smash")?.dps ?? 0;
    const smashMob = mob.abilityLines?.find((l) => l.key === "skill:smash")?.dps ?? 0;
    const purifySolo = solo.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    const purifyMob = mob.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    expect(smashMob).toBeGreaterThan(smashSolo * 1.1);
    const purifyBothPresent = purifySolo > 0 && purifyMob > 0;
    expect(purifyBothPresent ? purifyMob : 0).toBeCloseTo(purifyBothPresent ? purifySolo : 0, 5);
  });
  it("formulation combo scales proccing skills via complete_attack not post-multiply", () => {
    const w = { className: "warrior", ...data.classes.warrior };
    const testGear = { mainhand: matrixItemAtLevel("axe", 0) };
    const testStats = resolveCombatStatsFromLoadout({
      characterClass: w,
      level: 80,
      gear: testGear,
      G,
    });
    const opts = {
      classKey: "warrior" as const,
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: testStats.mp,
      playerAttackMpCost: testStats.mp_cost,
    };
    const solo = estimateTotalDps(testStats, ent, G, testGear, { ...opts, comboStacks: 1 });
    const mob = estimateTotalDps(testStats, ent, G, testGear, { ...opts, comboStacks: 5 });
    const cleaveSolo = solo.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    const cleaveMob = mob.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    expect(cleaveSolo).toBeGreaterThan(0);
    expect(cleaveMob).toBeGreaterThan(cleaveSolo);
    const linear = cleaveSolo * comboDamageMultiplier(5, testStats.attack);
    expect(cleaveMob).not.toBeCloseTo(linear, 5);
  });
});

describe("burst skill rotation", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const mage = { className: "mage", ...data.classes.mage };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: mage,
    level: 80,
    gear,
    G,
  });

  it("mage burst adds skill DPS when MP pool is set", () => {
    const withBurst = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const without = estimateTotalDps(stats, ent, G, gear, { classKey: "mage" });
    expect(withBurst.abilityLines?.some((l) => l.key === "skill:burst")).toBe(true);
    expect(withBurst.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("mage cburst adds skill DPS at level 80 with MP pool", () => {
    const withCburst = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const cburst = withCburst.abilityLines?.find((l) => l.key === "skill:cburst");
    expect(cburst).toBeDefined();
    expect(cburst?.dps).toBeGreaterThan(0);
    expect(cburst?.detail).toContain("MP channeled");
  });

  it("cburst DPS scales with attacker rpiercing vs resistant targets", () => {
    const resistant = { ...ent, resistance: 600, armor: 0 };
    const lowRp = estimateTotalDps({ ...stats, rpiercing: 0, crit: 0 }, resistant, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const highRp = estimateTotalDps({ ...stats, rpiercing: 200, crit: 0 }, resistant, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const lowLine = lowRp.abilityLines?.find((l) => l.key === "skill:cburst")?.dps ?? 0;
    const highLine = highRp.abilityLines?.find((l) => l.key === "skill:cburst")?.dps ?? 0;
    expect(highLine).toBeGreaterThan(lowLine * 1.15);
    const burstLow = lowRp.abilityLines?.find((l) => l.key === "skill:burst")?.dps ?? 0;
    const burstHigh = highRp.abilityLines?.find((l) => l.key === "skill:burst")?.dps ?? 0;
    expect(burstHigh).toBeCloseTo(burstLow, 5);
  });
});
