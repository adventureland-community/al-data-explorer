import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateTotalDps,
  monsterToCombatEntity,
  resolveBestAutoSwing,
  collectUnsimulatedOnHitEffects,
} from "../index";
import { estimateHitDamage } from "../estimateHitDamage";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";

function loadG() {
  return JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8")) as {
    classes: Record<string, unknown>;
    monsters: Record<string, unknown>;
  };
}

describe("resolveBestAutoSwing", () => {
  const data = loadG();
  const G = data as never;
  const ranger = { className: "ranger", ...(data.classes.ranger as object) } as never;
  const gear = { mainhand: matrixItemAtLevel("bow", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: ranger,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("piercingshot beats plain attack vs heavily armored target", () => {
    const armored = { ...ent, armor: 800 };
    const swing = resolveBestAutoSwing(stats, armored, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    expect(swing.skillKey).toBe("piercingshot");
    expect(swing.perSwingDamage).toBeGreaterThan(0);
  });

  it("plain attack beats piercingshot vs lightly armored ent", () => {
    const swing = resolveBestAutoSwing(stats, ent, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    expect(swing.skillKey).not.toBe("piercingshot");
  });

  it("3shot gains DPS with nearby splash targets", () => {
    const solo = resolveBestAutoSwing(stats, ent, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 0,
    });
    const mobbing = resolveBestAutoSwing(stats, ent, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 2,
    });
    expect(mobbing.perSwingDamage).toBeGreaterThan(solo.perSwingDamage);
    expect(mobbing.skillKey).toBe("3shot");
    expect(mobbing.hitsPerSwing).toBe(3);
    expect(mobbing.procs).toBe(true);
  });
});

describe("attack-share in estimateTotalDps", () => {
  const data = loadG();
  const G = data as never;
  const ranger = { className: "ranger", ...(data.classes.ranger as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);
  const gear = { mainhand: matrixItemAtLevel("bow", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: ranger,
    level: 80,
    gear,
    G,
  });

  it("skill rotation uses piercingshot vs heavy armor", () => {
    const armored = { ...ent, armor: 800 };
    const withShare = estimateTotalDps(stats, armored, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    const plain = estimateTotalDps(stats, armored, G, gear, { classKey: "ranger" });
    expect(withShare.abilityLines?.some((l) => l.key === "skill:piercingshot")).toBe(true);
    expect(withShare.autoAttackDps).toBeGreaterThan(plain.autoAttackDps);
  });

  it("3shot multi-target scales lifesteal with nearby commence_attack hits", () => {
    const leech = { ...stats, lifesteal: 20 };
    const mpCost = (stats as { mp_cost?: number }).mp_cost ?? 1;
    const solo = estimateTotalDps(leech, ent, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 0,
      playerMp: leech.mp,
      playerAttackMpCost: mpCost,
    });
    const pack = estimateTotalDps(leech, ent, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 2,
      playerMp: leech.mp,
      playerAttackMpCost: mpCost,
    });
    expect(pack.abilityLines?.some((l) => l.key === "skill:3shot")).toBe(true);
    const lsSolo = solo.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    const lsPack = pack.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    // Fear from the pack cuts attack, but three proccing commence_attacks still beat a solo auto.
    expect(lsPack).toBeGreaterThan(lsSolo);
    expect(pack.sustainLines?.find((l) => l.key === "lifesteal")?.detail).toMatch(/procs/);
  });
});

describe("fanofknives belt requirement", () => {
  const data = loadG();
  const G = data as never;
  const rogue = { className: "rogue", ...(data.classes.rogue as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);
  const dagger = matrixItemAtLevel("dagger", 0);
  const knifebelt = matrixItemAtLevel("knifebelt", 0);
  const stats = resolveCombatStatsFromLoadout({
    characterClass: rogue,
    level: 80,
    gear: { mainhand: dagger, belt: knifebelt },
    G,
  });

  it("requires knifebelt for fanofknives attack share", () => {
    const withBelt = resolveBestAutoSwing(stats, ent, G, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
      splashTargetCount: 3,
      gear: { mainhand: dagger, belt: knifebelt },
    });
    const withoutBelt = resolveBestAutoSwing(stats, ent, G, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
      splashTargetCount: 3,
      gear: { mainhand: dagger },
    });
    expect(withBelt.skillKey).toBe("fanofknives");
    expect(withBelt.procs).toBe(false);
    expect(withoutBelt.skillKey).not.toBe("fanofknives");
  });

  it("does not flag fanofknives as unsimulated when skill rotation is on", () => {
    const gear = { mainhand: dagger, belt: knifebelt };
    const unsim = collectUnsimulatedOnHitEffects(gear, G, "rogue", "physical", 0, false, true);
    expect(unsim.some((u) => u.key === "ability-fanofknives")).toBe(false);
  });

  it("does not apply expected crit when skill.procs is false", () => {
    const gear = { mainhand: dagger, belt: knifebelt };
    const critty = { ...stats, crit: 50, critdamage: 50 };
    const noCrit = estimateHitDamage(critty, ent, { expectedCrit: false });
    const withCrit = estimateHitDamage(critty, ent, { expectedCrit: true });
    expect(withCrit.damage).toBeGreaterThan(noCrit.damage);
    const swing = resolveBestAutoSwing(critty, ent, G, {
      classKey: "rogue",
      playerLevel: 80,
      mainhandWtype: "dagger",
      splashTargetCount: 4,
      gear,
    });
    expect(swing.skillKey).toBe("fanofknives");
    // max_targets 5 → 1 primary + 4 splash
    expect(swing.perSwingDamage).toBeCloseTo(noCrit.damage * 0.85 * 5, 5);
    expect(swing.perSwingDamage).toBeLessThan(withCrit.damage * 0.85 * 5);
  });
});
