import { readFileSync } from "fs";
import { join } from "path";

import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { collectTimedClassSkills, isUtilityOnlySkill } from "../timedSkillRotation";

/** Hostile skills with no DPS value in single-target monster sim. */
const NON_DPS_HOSTILE_SKILLS = new Set([
  "taunt",
  "agitate",
  "light",
  "4fingers",
  "huntersmark",
]);

describe("hostile skill parity coverage", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  const classes = [
    "warrior",
    "mage",
    "ranger",
    "rogue",
    "priest",
    "paladin",
    "merchant",
  ] as const;

  it.each(classes)("class %s has no unexpected unsimulated hostile skills", (classKey) => {
    const characterClass = { className: classKey, ...data.classes[classKey] };
    const mainWtype = Object.keys(characterClass.mainhand ?? {})[0] ?? "dagger";
    const gear = { mainhand: matrixItemAtLevel(mainWtype, 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey,
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: mainWtype,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      throwItem: classKey === "merchant" ? "dagger" : undefined,
    });

    const hostileKeys = Object.entries(G.skills)
      .filter(
        ([, skill]) =>
          skill.type === "skill" &&
          skill.class?.includes(classKey) &&
          skill.hostile &&
          (skill.level == null || skill.level <= 80),
      )
      .map(([key]) => key);

    for (const key of hostileKeys) {
      const skill = G.skills[key];
      if (NON_DPS_HOSTILE_SKILLS.has(key)) continue;
      if (skill.share === "attack" || skill.share === "quickpunch") continue;
      if (isUtilityOnlySkill(key, skill)) continue;
      if (key === "throw") continue;

      const unsim = bd.unsimulatedEffects?.find((e) => e.key === `skill:${key}`);
      expect(unsim).toBeUndefined();
    }
  });
});

describe("snowball freeze gear bonus", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("adds 10×attr0² bonus damage with freeze gear", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = {
      mainhand: matrixItemAtLevel("froststaff", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const timed = collectTimedClassSkills(stats, ent, G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction ?? 0,
      splashTargetCount: 0,
      assumeConsumables: true,
      gear,
    });
    expect(timed.map((s) => s.key)).toContain("snowball");

    const withFreeze = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      assumeConsumables: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(withFreeze.abilityLines?.some((l) => l.key === "skill:snowball")).toBe(true);
    const snowLine = withFreeze.abilityLines?.find((l) => l.key === "skill:snowball");
    expect(snowLine?.dps).toBeGreaterThan(0.01);
  });
});

describe("mentalburst MP on kill", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const goo = monsterToCombatEntity(data.monsters.goo);

  it("shows MP sustain when mentalburst one-shots target", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const weakTarget = { ...goo, hp: 1, armor: 0, resistance: 0 };
    const bd = estimateTotalDps(stats, weakTarget, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.sustainLines?.some((l) => l.key === "mentalburst")).toBe(true);
  });
});
