import { estimateTotalDps, monsterToCombatEntity } from "../index";
import { estimateHitDamage } from "../estimateHitDamage";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import {
  dedupeDebuffLines,
  targetIncDmgAmpBonus,
  withAssumedTargetDebuffs,
} from "../targetDebuffs";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("dedupeDebuffLines", () => {
  it("merges duplicate condition keys from utility and rotation sources", () => {
    const merged = dedupeDebuffLines([
      { key: "tangled", label: "Tangled", detail: "entangle ~13% uptime" },
      { key: "tangled", label: "Tangled", detail: "entangle ~13% uptime" },
      { key: "cursed", label: "Cursed", detail: "curse ~20% uptime" },
      { key: "cursed", label: "Cursed", detail: "priest rotation" },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((l) => l.key === "tangled")?.detail).toBe("entangle ~13% uptime");
    expect(merged.find((l) => l.key === "cursed")?.detail).toContain("·");
  });
});

describe("targetIncDmgAmpBonus", () => {
  const G = loadCombatTestG();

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
    const target = withAssumedTargetDebuffs({ armor: 0, incdmgamp: 0 }, G, {
      useSkillRotation: true,
      classKey: "priest",
      playerLevel: 80,
      mainhandWtype: "wand",
    });
    const plain = estimateHitDamage(
      { attack: 100, frequency: 1, damage_type: "physical" },
      { armor: 0 },
    );
    const cursed = estimateHitDamage(
      { attack: 100, frequency: 1, damage_type: "physical" },
      target,
    );
    expect(cursed.damage / plain.damage).toBeCloseTo(1.2, 2);
  });
});

describe("dual wield DPS", () => {
  const G = loadCombatTestG();
  const ent = monsterToCombatEntity(G.monsters.ent);
  const rogue = combatTestClass(G, "rogue");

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
