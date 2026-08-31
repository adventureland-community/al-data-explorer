import {
  calculateAttackMpCost,
  cleaveAoeTargetMultiplier,
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  resolveSkillCastMpCost,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("skill MP costs", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("cleave costs 2% of attack MP, not full skill MP", () => {
    const skill = G.skills.cleave;
    expect(resolveSkillCastMpCost("cleave", skill, 50)).toBe(1);
    expect(resolveSkillCastMpCost("cleave", skill, 100)).toBe(2);
  });

  it("shadowstrike costs no MP on cast", () => {
    const skill = G.skills.shadowstrike;
    expect(resolveSkillCastMpCost("shadowstrike", skill, 100)).toBe(0);
  });

  it("resolveCombatStats exposes attack mp_cost for warriors", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("axe", 0) },
      G,
    });
    expect(stats.mp_cost).toBeGreaterThan(1);
    expect(
      calculateAttackMpCost({
        level: 80,
        baseMpCost: 1,
        aMpCost: 6,
        damageType: "physical",
      }),
    ).toBeGreaterThan(6);
  });
});

describe("cleave AoE scaling", () => {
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

  it("cleave DPS scales with nearby splash targets", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 3,
    });
    const soloCleave = solo.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    const mobCleave = mob.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    expect(mobCleave).toBeGreaterThan(soloCleave);
    expect(mobCleave / soloCleave).toBeCloseTo(cleaveAoeTargetMultiplier(3));
  });
});

describe("shadowstrike AoE scaling", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const rogue = { className: "rogue", ...data.classes.rogue };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: rogue,
    level: 80,
    gear,
    G,
  });

  it("shadowstrike DPS scales with nearby splash targets like cleave", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      splashTargetCount: 3,
    });
    const soloLine = solo.abilityLines?.find((l) => l.key === "skill:shadowstrike")?.dps ?? 0;
    const mobLine = mob.abilityLines?.find((l) => l.key === "skill:shadowstrike")?.dps ?? 0;
    expect(soloLine).toBeGreaterThan(0);
    expect(mobLine / soloLine).toBeCloseTo(cleaveAoeTargetMultiplier(3));
  });
});
