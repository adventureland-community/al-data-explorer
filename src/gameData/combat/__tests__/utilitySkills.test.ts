import { readFileSync } from "fs";
import { join } from "path";

import { cburstTargetCount } from "../mpPoolModel";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("utility skill debuffs", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("warrior stomp adds stunned debuff line with basher", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("basher", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "basher",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    expect(bd.unsimulatedEffects?.some((e) => e.key === "skill:stomp")).toBeFalsy();
  });

  it("mage entangle adds tangled debuff when essenceofnature is available", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["essenceofnature"],
    });
    expect(bd.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
    const tangledLines = bd.debuffLines?.filter((l) => l.key === "tangled") ?? [];
    expect(tangledLines).toHaveLength(1);
    const tangledLine = tangledLines[0];
    expect(tangledLine?.detail).toContain("~13% uptime");
    expect(bd.unsimulatedEffects?.some((e) => e.key === "skill:entangle")).toBeFalsy();
  });

  it("heartwood tangle applies tangled via server entangle duration", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("heartwood", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const without = estimateTotalDps(
      stats,
      ent,
      G,
      { mainhand: matrixItemAtLevel("sword", 0) },
      {
        classKey: "warrior",
        useSkillRotation: true,
        playerLevel: 80,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
      },
    );
    const withHeartwood = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(G.skills.tangle.condition).toBeFalsy();
    expect(withHeartwood.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
    expect(without.debuffLines?.some((l) => l.key === "tangled")).toBeFalsy();
    expect(withHeartwood.unsimulatedEffects?.some((e) => e.key === "ability-tangle")).toBeFalsy();
    expect(withHeartwood.debuffLines?.find((l) => l.key === "tangled")?.detail).toMatch(/8%/);
  });

  it("mage entangle vs harpy lengthens warp chase via tangled speed cap", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const harpy = monsterToCombatEntity(data.monsters.harpy);
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const without = estimateTotalDps(stats, harpy, G, gear, {
      classKey: "mage",
      useSkillRotation: false,
      playerLevel: 80,
      targetMonsterKey: "harpy",
      monsterAbilities: data.monsters.harpy.abilities,
    });
    const withEntangle = estimateTotalDps(stats, harpy, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: false,
      inventory: ["essenceofnature"],
      targetMonsterKey: "harpy",
      monsterAbilities: data.monsters.harpy.abilities,
    });
    expect(withEntangle.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
    const plainWarp = without.abilityLines?.find((l) => l.key === "mability:warp_on_hit");
    const tangledWarp = withEntangle.abilityLines?.find((l) => l.key === "mability:warp_on_hit");
    expect(plainWarp).toBeDefined();
    expect(tangledWarp).toBeDefined();
    // Longer chase → lower sustained DPS multiplier in the warp line detail.
    const plainMult = Number(plainWarp!.detail?.match(/([\d.]+)×/)?.[1]);
    const tangledMult = Number(tangledWarp!.detail?.match(/([\d.]+)×/)?.[1]);
    expect(tangledMult).toBeLessThan(plainMult);
  });
});

describe("cburst multi-target", () => {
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

  it("cburst target count follows splash nearby mobs (max 16)", () => {
    expect(cburstTargetCount(0)).toBe(1);
    expect(cburstTargetCount(3)).toBe(4);
    expect(cburstTargetCount(20)).toBe(16);
  });

  it("cburst total DPS unchanged when MP is split across targets", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 3,
    });
    const soloLine = solo.abilityLines?.find((l) => l.key === "skill:cburst");
    const mobLine = mob.abilityLines?.find((l) => l.key === "skill:cburst");
    expect(soloLine?.dps).toBeCloseTo(mobLine?.dps ?? 0, 5);
    expect(mobLine?.detail).toContain("4 targets (MP split)");
  });
});

describe("priest curse debuff", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("curse in rotation boosts DPS via +20% damage taken", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const withCurse = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      useSkillRotation: false,
      playerLevel: 80,
    });
    expect(withCurse.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(withCurse.totalDps).toBeGreaterThan(without.totalDps);
  });
});
