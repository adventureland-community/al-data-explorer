import { readFileSync } from "fs";
import { join } from "path";

import { estimateTotalDps, monsterToCombatEntity, resolveBestAutoSwing, collectUnsimulatedOnHitEffects } from "../index";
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
    expect(withoutBelt.skillKey).not.toBe("fanofknives");
  });

  it("does not flag fanofknives as unsimulated when skill rotation is on", () => {
    const gear = { mainhand: dagger, belt: knifebelt };
    const unsim = collectUnsimulatedOnHitEffects(gear, G, "rogue", "physical", 0, false, true);
    expect(unsim.some((u) => u.key === "ability-fanofknives")).toBe(false);
  });
});
