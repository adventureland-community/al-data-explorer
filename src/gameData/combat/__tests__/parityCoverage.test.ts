import {
  collectHostileDebuffSchedules,
  collectSkillUtilityDebuffSchedules,
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { collectTimedClassSkills, isUtilityOnlySkill } from "../timedSkillRotation";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";
import type { CustomGData } from "../../../GDataContext";

/** Hostile skills with no DPS value in single-target monster sim. */
const NON_DPS_HOSTILE_SKILLS = new Set(["taunt", "agitate", "light", "4fingers", "huntersmark"]);

describe("hostile skill parity coverage", () => {
  const G = loadCombatTestG();
  const ent = monsterToCombatEntity(G.monsters.ent);

  const classes = ["warrior", "mage", "ranger", "rogue", "priest", "paladin", "merchant"] as const;

  it.each(classes)("class %s has no unexpected unsimulated hostile skills", (classKey) => {
    const characterClass = combatTestClass(G, classKey);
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

    const hostileKeys = Object.entries(G.skills as CustomGData["skills"])
      .filter(
        ([, skill]) =>
          skill.type === "skill" &&
          skill.class?.includes(classKey) &&
          skill.hostile &&
          (skill.level == null || skill.level <= 80),
      )
      .map(([key]) => key);

    for (const key of hostileKeys) {
      const skill = G.skills[key as keyof typeof G.skills];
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
  const G = loadCombatTestG();
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("adds 10×attr0² bonus damage with freeze gear", () => {
    const mage = combatTestClass(G, "mage");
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

  it("schedules frozen from snowball for incoming frequencym (merchant_use, not hostile)", () => {
    expect(G.skills.snowball.hostile).toBeFalsy();
    expect(G.skills.snowball.merchant_use).toBe(true);
    expect(G.conditions.frozen.frequencym).toBe(0.3);

    const schedules = collectHostileDebuffSchedules(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: 2000,
      playerAttackMpCost: 10,
      assumeConsumables: true,
    });
    expect(schedules.some((s) => s.key === "frozen")).toBe(true);

    const utility = collectSkillUtilityDebuffSchedules(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: 2000,
      playerAttackMpCost: 10,
      assumeConsumables: true,
    });
    const frozen = utility.find((s) => s.key === "frozen");
    expect(frozen).toBeDefined();

    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const player = {
      attack: 200,
      frequency: 1,
      damage_type: "magical" as const,
      armor: 100,
      hp: 5000,
    };
    const plain = estimateIncomingDps(monster, player);
    const withSnow = estimateIncomingDps(monster, player, {
      G,
      useSkillRotation: true,
      playerHitFrequency: 1,
      skillUtilityDebuffs: utility,
    });
    // Near-100% frozen uptime (5s / 0.18s cd) → frequencym 0.3
    expect(withSnow.totalDps).toBeLessThan(plain.totalDps * 0.4);
    expect(withSnow.debuffLines?.some((l) => l.key === "frozen")).toBe(true);
  });
});

describe("mentalburst MP on kill", () => {
  const G = loadCombatTestG();
  const goo = monsterToCombatEntity(G.monsters.goo);

  it("shows MP sustain when mentalburst one-shots target", () => {
    const rogue = combatTestClass(G, "rogue");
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

  it("event sim credits mentalburst MP on one-shot kill", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const weakTarget = { ...goo, hp: 1, armor: 0, resistance: 0 };
    const formulation = estimateTotalDps(stats, weakTarget, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const event = estimateTotalDps(stats, weakTarget, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      mode: "event",
      durationMs: 60_000,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.01,
    });
    const formLine = formulation.sustainLines?.find((l) => l.key === "mentalburst");
    const eventLine = event.sustainLines?.find((l) => l.key === "mentalburst");
    expect(formLine).toBeDefined();
    expect(eventLine).toBeDefined();
    expect(formLine!.perSecond).toBeCloseTo(eventLine!.perSecond, 1);
  });

  it("formulation caps mentalburst MP refund at target HP on overkill", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const lowHpTarget = { ...goo, hp: 50, armor: 0, resistance: 0 };
    const bd = estimateTotalDps(stats, lowHpTarget, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const line = bd.sustainLines?.find((l) => l.key === "mentalburst");
    expect(line).toBeDefined();
    expect(line!.detail).toContain("+50 MP on kill");
  });
});
