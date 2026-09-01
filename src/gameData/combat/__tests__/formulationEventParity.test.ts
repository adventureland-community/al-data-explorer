import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("formulation vs event sim parity", () => {
  const G = loadCombatTestG();
  const simMs = 60_000;
  const rng = () => 0.5;

  it("warrior mobbing: combo and cleave dreturn risk align", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const armadillo = monsterToCombatEntity(G.monsters.armadillo);
    const base = {
      classKey: "warrior" as const,
      useSkillRotation: true,
      comboStacks: 5,
      splashTargetCount: 4,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, armadillo, G, gear, base);
    const event = estimateTotalDps(stats, armadillo, G, gear, {
      ...base,
      mode: "event",
      rng,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 0);
    expect(event.abilityLines?.some((l) => l.key === "combo")).toBe(true);
    const formDreturn = formulation.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const eventDreturn = event.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(eventDreturn).toBeGreaterThan(0);
    expect(eventDreturn / formDreturn).toBeCloseTo(1, 0);
  });

  it("mage pack fear overlay and DPS align", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const base = {
      classKey: "mage" as const,
      splashTargetCount: 8,
      durationMs: simMs,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      rng,
    });
    expect(formulation.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    expect(event.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 0);
  });

  it("mage vs reflective tiger: zero hit DPS and reflection risk align", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const tiger = monsterToCombatEntity(G.monsters.tiger);
    const base = {
      classKey: "mage" as const,
      durationMs: simMs,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, tiger, G, gear, base);
    const event = estimateTotalDps(stats, tiger, G, gear, {
      ...base,
      mode: "event",
      rng,
    });
    expect(formulation.hitDamage).toBe(0);
    expect(event.autoAttackDps).toBe(0);
    const formReflect = formulation.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    const eventReflect = event.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    expect(formReflect).toBeGreaterThan(0);
    expect(eventReflect / formReflect).toBeCloseTo(1, 0);
  });

  it("sparkstaff splash formulation matches event sim with nearby targets", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const base = {
      classKey: "mage" as const,
      splashTargetCount: 3,
      durationMs: simMs,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      rng,
    });
    expect(formulation.splashDps ?? 0).toBeGreaterThan(0);
    expect((event.splashDps ?? 0) / (formulation.splashDps ?? 1)).toBeCloseTo(1, 0);
  });
});
