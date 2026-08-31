import { readFileSync } from "fs";
import { join } from "path";

import { estimateTotalDps, monsterToCombatEntity } from "../index";
import { estimateHitDamage } from "../estimateHitDamage";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { targetIncDmgAmpBonus, withAssumedTargetDebuffs } from "../targetDebuffs";

describe("targetIncDmgAmpBonus", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("weights marked amp by huntersmark uptime from G", () => {
    const amp = targetIncDmgAmpBonus(G, {
      useSkillRotation: true,
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    expect(amp).toBeCloseTo(10);
  });

  it("weights curse amp by skill cooldown/duration from G", () => {
    const amp = targetIncDmgAmpBonus(G, {
      useSkillRotation: true,
      classKey: "priest",
      playerLevel: 80,
      mainhandWtype: "wand",
    });
    expect(amp).toBeCloseTo(20);
  });

  it("assumeMarked adds full marked amp without rotation", () => {
    expect(targetIncDmgAmpBonus(G, { assumeMarked: true })).toBe(10);
  });

  it("applies weighted curse incdmgamp to hit damage", () => {
    const target = withAssumedTargetDebuffs({ armor: 0 }, G, {
      useSkillRotation: true,
      classKey: "priest",
      playerLevel: 80,
      mainhandWtype: "wand",
    });
    const plain = estimateHitDamage({ attack: 100, damage_type: "physical" }, { armor: 0 });
    const cursed = estimateHitDamage({ attack: 100, damage_type: "physical" }, target);
    expect(cursed.damage / plain.damage).toBeCloseTo(1.2, 2);
  });
});

describe("dual wield DPS", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ent = monsterToCombatEntity(G.monsters.ent);
  const rogue = { className: "rogue", ...G.classes.rogue };

  it("rogue dual daggers increases total DPS over mainhand only", () => {
    const mainGear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const dualGear = {
      mainhand: matrixItemAtLevel("dagger", 0),
      offhand: matrixItemAtLevel("dagger", 0),
    };
    const mainStats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: mainGear,
      G,
    });
    const dualStats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: dualGear,
      G,
    });
    const mainDps = estimateTotalDps(mainStats, ent, G, mainGear, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
    });
    const dualDps = estimateTotalDps(dualStats, ent, G, dualGear, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
    });
    expect(dualStats.attack).toBeGreaterThan(mainStats.attack);
    expect(dualDps.totalDps).toBeGreaterThan(mainDps.totalDps);
  });

  it("stars mainhand with non-stars offhand applies server item_attack / 3 penalty", () => {
    const starsMain = matrixItemAtLevel("throwingstars", 0);
    const starsDual = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: { mainhand: starsMain, offhand: matrixItemAtLevel("firestars", 0) },
      G,
    });
    const penalized = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: { mainhand: starsMain, offhand: matrixItemAtLevel("dagger", 0) },
      G,
    });
    expect(penalized.attack).toBeLessThan(starsDual.attack);
  });
});
