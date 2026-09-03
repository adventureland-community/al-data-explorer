import { readFileSync } from "fs";
import { join } from "path";

import { blendedPoisonProcRate } from "../abilityProc";
import { estimatePoisonousBuffUptime } from "../classBuffDps";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("blendedPoisonProcRate", () => {
  it("guarantees poison while poisonous buff is fully up", () => {
    expect(blendedPoisonProcRate(0.01, 1)).toBe(1);
  });

  it("blends gear proc with partial pcoat uptime", () => {
    expect(blendedPoisonProcRate(0.2, 0.1)).toBeCloseTo(0.28);
  });
});

describe("pcoat poisonous buff target poison", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ent = monsterToCombatEntity(G.monsters.ent);
  const rogue = { className: "rogue", ...G.classes.rogue };

  it("adds target poisoned debuff from pcoat without poison gear", () => {
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    });
    const poisoned = bd.debuffLines?.find((line) => line.key === "poisoned");
    expect(poisoned).toBeDefined();
    expect(poisoned?.detail).toContain("pcoat");
    const uptime = estimatePoisonousBuffUptime(G, {
      classKey: "rogue",
      playerLevel: 80,
      playerMp: stats.mp,
      assumeConsumables: true,
      useSkillRotation: true,
    });
    expect(poisoned?.detail).toContain(`${(uptime * 100).toFixed(0)}%`);
  });

  it("raises effective poison proc above gear-only when pcoat is active", () => {
    const gear = { mainhand: matrixItemAtLevel("pclaw", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const withoutPcoat = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: false,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const withPcoat = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    });
    const gearOnlyPct = Number(
      withoutPcoat.debuffLines
        ?.find((line) => line.key === "poisoned")
        ?.detail.match(/^(\d+)%/)?.[1],
    );
    const blendedPct = Number(
      withPcoat.debuffLines?.find((line) => line.key === "poisoned")?.detail.match(/^(\d+)%/)?.[1],
    );
    expect(blendedPct).toBeGreaterThan(gearOnlyPct);
  });
});
