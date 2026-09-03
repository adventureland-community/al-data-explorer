import {
  advanceMobbingCombo,
  comboMultiplierForMobbingHit,
  createMobbingComboState,
  expectedMobbingComboMultiplier,
  mobbingComboEligible,
  mobPackSizeFromOptions,
  MOBBING_COMBO_STALE_MS,
  recordMobbingComboProc,
  resolveHitComboMult,
  isDynamicMobbingCombo,
} from "../comboMobbing";
import { comboDamageMultiplier } from "../comboMultiplier";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("comboMobbing", () => {
  it("mobbing requires pack size > 3", () => {
    expect(mobbingComboEligible(3)).toBe(false);
    expect(mobbingComboEligible(4)).toBe(true);
    expect(mobPackSizeFromOptions({ splashTargetCount: 3 })).toBe(4);
  });

  it("advances combo like complete_attack", () => {
    const state = createMobbingComboState();
    expect(advanceMobbingCombo(state, 0)).toBe(2);
    expect(advanceMobbingCombo(state, 100)).toBe(3);
    expect(advanceMobbingCombo(state, 100 + MOBBING_COMBO_STALE_MS + 1)).toBe(2);
  });

  it("comboMultiplierForMobbingHit matches comboDamageMultiplier table", () => {
    const state = createMobbingComboState();
    const mult = comboMultiplierForMobbingHit(state, 0, 100);
    expect(mult).toBeCloseTo(comboDamageMultiplier(2, 100), 8);
  });

  it("uses dynamic mobbing when pack > 3", () => {
    expect(isDynamicMobbingCombo({ splashTargetCount: 3 })).toBe(true);
    expect(isDynamicMobbingCombo({ splashTargetCount: 2 })).toBe(false);
    expect(isDynamicMobbingCombo({ mobPackSize: 4 })).toBe(true);
  });

  it("expectedMobbingComboMultiplier averages the complete_attack ramp", () => {
    const { comboMult, procCount } = expectedMobbingComboMultiplier(100, 1, 5000);
    expect(procCount).toBe(5);
    expect(comboMult).toBeGreaterThan(1);
    expect(comboMult).toBeLessThan(comboDamageMultiplier(6, 100));
  });

  it("resolveHitComboMult uses static combo when dynamic mobbing is off", () => {
    const state = createMobbingComboState();
    const ctx = {
      dynamicMobbingCombo: false,
      comboMult: 1.5,
      source: { attack: 100, frequency: 1, damage_type: "physical" as const },
    };
    expect(resolveHitComboMult(ctx, { mobbingCombo: state }, 0, true)).toBe(1.5);
    expect(resolveHitComboMult(ctx, { mobbingCombo: state }, 0, false)).toBe(1);
  });

  it("recordMobbingComboProc tracks dynamic mobbing proc hits", () => {
    const tickState = { mobbingComboMultSum: 0, mobbingComboProcCount: 0 };
    recordMobbingComboProc(tickState, true, 1.4);
    expect(tickState.mobbingComboMultSum).toBeCloseTo(1.4);
    expect(tickState.mobbingComboProcCount).toBe(1);
    recordMobbingComboProc(tickState, false, 2);
    expect(tickState.mobbingComboProcCount).toBe(1);
  });
});

describe("dynamic mobbing combo in estimateTotalDps event sim", () => {
  const G = loadCombatTestG();
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntity(G.monsters.ent);
  const base = {
    classKey: "warrior",
    mode: "event" as const,
    durationMs: 30_000,
    playerLevel: 80,
    mainhandWtype: "axe",
    playerMp: stats.mp,
    playerAttackMpCost: stats.mp_cost,
    rng: () => 0.5,
  };

  it("ramps DPS above solo but below steady max-stack mobbing", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      splashTargetCount: 0,
      comboStacks: 1,
    });
    const ramping = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      splashTargetCount: 3,
      comboStacks: 5,
    });
    const steadyMid = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      splashTargetCount: 0,
      comboStacks: 5,
    });
    expect(ramping.totalDps).toBeGreaterThan(solo.totalDps);
    expect(ramping.totalDps).toBeGreaterThanOrEqual(steadyMid.totalDps);
    expect(
      ramping.abilityLines?.some(
        (l) => l.key === "combo" && (l.detail?.includes("proc hits") ?? false),
      ),
    ).toBe(true);
  });
});

describe("dynamic mobbing combo in formulation", () => {
  const G = loadCombatTestG();
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("ramps when pack > 3 even if comboStacks is 1", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      splashTargetCount: 0,
      comboStacks: 1,
    });
    const ramping = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      splashTargetCount: 3,
      comboStacks: 1,
    });
    const sliderIgnored = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      splashTargetCount: 3,
      comboStacks: 12,
    });
    expect(sliderIgnored.autoAttackDps).toBeCloseTo(ramping.autoAttackDps, 5);
    expect(solo.abilityLines?.some((l) => l.key === "combo")).toBeFalsy();
    expect(
      ramping.abilityLines?.some(
        (l) => l.key === "combo" && (l.detail?.includes("proc hits") ?? false),
      ),
    ).toBe(true);
  });

  it("counts rotation proc skills in the formulation combo ramp", () => {
    const pack = {
      classKey: "warrior" as const,
      splashTargetCount: 3,
      comboStacks: 1,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      durationMs: 30_000,
    };
    const autosOnly = estimateTotalDps(stats, ent, G, gear, pack);
    const withRotation = estimateTotalDps(stats, ent, G, gear, {
      ...pack,
      useSkillRotation: true,
    });
    const autosHits = Number(
      autosOnly.abilityLines?.find((l) => l.key === "combo")?.detail?.match(/(\d+) proc hits/)?.[1],
    );
    const rotHits = Number(
      withRotation.abilityLines
        ?.find((l) => l.key === "combo")
        ?.detail?.match(/(\d+) proc hits/)?.[1],
    );
    expect(autosHits).toBeGreaterThan(0);
    expect(rotHits).toBeGreaterThan(autosHits);
  });
});
