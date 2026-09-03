import {
  estimateTotalDps,
  expectedSkillDamageMultiplier,
  matrixItemAtLevel,
  resolveCombatStatsFromLoadout,
  rollSkillDamageMultiplier,
} from "../index";
import { collectTimedClassSkills } from "../timedSkillRotation";
import {
  combatTestClass,
  combatTestMonsterEntityPlain,
  loadCombatTestG,
} from "../testing/combatTestFixtures";

describe("timed skill damage multipliers", () => {
  const G = loadCombatTestG();

  it("cleave uses server random range average 0.45", () => {
    const skill = G.skills.cleave;
    expect(expectedSkillDamageMultiplier("cleave", skill)).toBeCloseTo(0.45);
    expect(rollSkillDamageMultiplier("cleave", skill, () => 0)).toBeCloseTo(0.1);
    expect(rollSkillDamageMultiplier("cleave", skill, () => 1)).toBeCloseTo(0.9);
  });

  it("shadowstrike uses server jackpot average", () => {
    const skill = G.skills.shadowstrike;
    expect(expectedSkillDamageMultiplier("shadowstrike", skill)).toBeCloseTo(1.24);
    let calls = 0;
    const noJackpot = () => {
      calls += 1;
      return calls === 1 ? 0 : 0.5;
    };
    expect(rollSkillDamageMultiplier("shadowstrike", skill, noJackpot)).toBeCloseTo(0.2);
    calls = 0;
    const jackpotRng = () => {
      calls += 1;
      return calls === 1 ? 5 / 6 : 0;
    };
    expect(rollSkillDamageMultiplier("shadowstrike", skill, jackpotRng)).toBeCloseTo(1.2 * 12);
  });
});

describe("cleave and shadowstrike skill lines", () => {
  const G = loadCombatTestG();
  const ent = combatTestMonsterEntityPlain(G, "ent");

  it("warrior axe cleave adds skill DPS when MP is sufficient", () => {
    const warrior = combatTestClass(G, "warrior");
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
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
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const cleave = bd.abilityLines?.find((l) => l.key === "skill:cleave");
    expect(cleave).toBeDefined();
    expect(cleave?.dps).toBeGreaterThan(0);
  });

  it("rogue shadowstrike adds skill DPS at level 80", () => {
    const rogue = combatTestClass(G, "rogue");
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
    });
    const line = bd.abilityLines?.find((l) => l.key === "skill:shadowstrike");
    expect(line).toBeDefined();
    expect(line?.dps).toBeGreaterThan(0);
  });

  it("event sim rolls timed class skills", () => {
    const rogue = combatTestClass(G, "rogue");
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
      mode: "event",
      durationMs: 30_000,
      rng: () => 0.25,
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:quickstab")).toBe(true);
    expect(bd.abilityDps).toBeGreaterThan(0);
  });

  it("collectTimedClassSkills includes mage entangle with essenceofnature", () => {
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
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
      assumeConsumables: false,
      inventory: ["essenceofnature"],
    });
    expect(timed.some((s) => s.key === "entangle")).toBe(true);
  });

  it("event sim consumes G.skills[key].mp on timed skill casts", () => {
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const plenty = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mode: "event",
      durationMs: 10_000,
      rng: () => 1,
    });
    const starved = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: 50,
      playerAttackMpCost: stats.mp_cost,
      mode: "event",
      durationMs: 10_000,
      rng: () => 1,
    });
    const plentyQuickstab = plenty.abilityLines?.find((l) => l.key === "skill:quickstab")?.dps ?? 0;
    const starvedQuickstab =
      starved.abilityLines?.find((l) => l.key === "skill:quickstab")?.dps ?? 0;
    expect(plentyQuickstab).toBeGreaterThan(0);
    expect(starvedQuickstab).toBeLessThan(plentyQuickstab);
  });
});

describe("skill procs gate crit", () => {
  const G = loadCombatTestG();
  const ent = combatTestMonsterEntityPlain(G, "ent");

  it("skills without G.skills.*.procs do not get expected crit uplift", () => {
    expect(G.skills.mentalburst.procs).toBeFalsy();
    expect(G.skills.smash.procs).toBe(true);

    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const withCrit = { ...stats, crit: 100, critdamage: 100 };
    const noCrit = { ...stats, crit: 0, critdamage: 0 };

    const burstWith = estimateTotalDps(withCrit, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: withCrit.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const burstWithout = estimateTotalDps(noCrit, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: noCrit.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const mentalWith = burstWith.abilityLines?.find((l) => l.key === "skill:mentalburst")?.dps ?? 0;
    const mentalWithout =
      burstWithout.abilityLines?.find((l) => l.key === "skill:mentalburst")?.dps ?? 0;
    expect(mentalWith).toBeCloseTo(mentalWithout, 5);
  });
});

describe("timed skill complete_attack", () => {
  const G = loadCombatTestG();

  it("event supershot vs 1hp crits for 2", () => {
    const ranger = combatTestClass(G, "ranger");
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const critty = { ...stats, crit: 100, critdamage: 0 };
    const oneHp = { armor: 9999, resistance: 0, hp: 1, "1hp": true as const };
    const timed = collectTimedClassSkills(critty, oneHp, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const supershot = timed.find((skill) => skill.key === "supershot");
    expect(supershot).toBeDefined();
    const damage = supershot!.rollDamage(
      critty,
      oneHp,
      {
        kind: "event",
        comboMult: 1.6,
        ampMult: 2,
        rogueStackBonus: 0,
      },
      () => 0,
    );
    expect(damage).toBe(2);
  });
});
