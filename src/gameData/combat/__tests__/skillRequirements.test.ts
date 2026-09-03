import {
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  skillConsumeRequirementsMet,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("skill consumable requirements", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("shadowstrike requires shadowstone when consumables not assumed", () => {
    const skill = G.skills.shadowstrike;
    expect(skillConsumeRequirementsMet(skill, { assumeConsumables: true })).toBe(true);
    expect(skillConsumeRequirementsMet(skill, { assumeConsumables: false })).toBe(false);
    expect(
      skillConsumeRequirementsMet(skill, {
        assumeConsumables: false,
        inventory: ["shadowstone"],
      }),
    ).toBe(true);
  });

  it("shadowstrike excluded from rotation without consumables", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const withStone = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["shadowstone"],
    });
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
    });
    expect(withStone.abilityLines?.some((l) => l.key === "skill:shadowstrike")).toBe(true);
    expect(without.abilityLines?.some((l) => l.key === "skill:shadowstrike")).toBeFalsy();
  });

  it("ranger poisonarrow adds fixed-damage skill line with poison consumable", () => {
    const ranger = { className: "ranger", ...data.classes.ranger };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["poison"],
    });
    const line = bd.abilityLines?.find((l) => l.key === "skill:poisonarrow");
    expect(line).toBeDefined();
    expect(line?.dps).toBeGreaterThan(0);
    expect(bd.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);

    const armored = { ...ent, armor: 600 };
    const lowPierce = estimateTotalDps({ ...stats, apiercing: 0, crit: 0 }, armored, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["poison"],
    });
    const highPierce = estimateTotalDps({ ...stats, apiercing: 200, crit: 0 }, armored, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["poison"],
    });
    const lowLine = lowPierce.abilityLines?.find((l) => l.key === "skill:poisonarrow")?.dps ?? 0;
    const highLine = highPierce.abilityLines?.find((l) => l.key === "skill:poisonarrow")?.dps ?? 0;
    expect(highLine).toBeGreaterThan(lowLine * 1.15);
  });
});
