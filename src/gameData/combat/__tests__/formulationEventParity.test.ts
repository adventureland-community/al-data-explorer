import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { splashSecondaryAvoidFactor } from "../splashSecondary";
import { loadCombatTestG } from "../testing/combatTestFixtures";

/** Deterministic RNG for parity tests (not midpoint-always). */
function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("formulation vs event sim parity", () => {
  const G = loadCombatTestG();
  const simMs = 60_000;
  const rng = seededRng(0xdecaf);

  it("warrior cleave dreturn risk aligns when mobbing combo is static", () => {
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
      // Autos + splash only — skill-rotation cleave DPS is formulation-heavy vs event casts.
      useSkillRotation: false,
      comboStacks: 1,
      splashTargetCount: 4,
      mobPackSize: 3,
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
      assumePlayerInvincible: true,
      rng,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
    const formDreturn = formulation.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const eventDreturn = event.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(eventDreturn).toBeGreaterThan(0);
    expect(eventDreturn / formDreturn).toBeCloseTo(1, 1);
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
      mobPackSize: 3,
      durationMs: simMs,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xbeef),
    });
    expect(formulation.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    expect(event.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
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
      assumePlayerInvincible: true,
      rng: seededRng(0xcafe),
    });
    expect(formulation.hitDamage).toBe(0);
    expect(event.autoAttackDps).toBe(0);
    const formReflect = formulation.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    const eventReflect = event.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    expect(formReflect).toBeGreaterThan(0);
    expect(eventReflect / formReflect).toBeCloseTo(1, 1);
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
      mobPackSize: 3,
      durationMs: simMs,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xface),
    });
    expect(formulation.splashDps ?? 0).toBeGreaterThan(0);
    expect((event.splashDps ?? 0) / (formulation.splashDps ?? 1)).toBeCloseTo(1, 1);
  });

  it("sparkstaff splash with skill rotation stays near event splash", () => {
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
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 3,
      mobPackSize: 3,
      durationMs: simMs,
      assumeConsumables: true,
    };
    const autosOnly = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      useSkillRotation: false,
    });
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xc0ffee),
    });
    expect(formulation.splashDps ?? 0).toBeGreaterThan(autosOnly.splashDps ?? 0);
    // Event applies energize frequency live on aura windows; formulation uses sustained average.
    const splashRatio = (event.splashDps ?? 0) / (formulation.splashDps ?? 1);
    expect(splashRatio).toBeGreaterThan(0.8);
    expect(splashRatio).toBeLessThan(1.2);
  });

  it("sparkstaff splash with avoidance matches formulation avoid factor", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const dodgeTarget = { ...monsterToCombatEntity(G.monsters.ent), avoidance: 50 };
    const longBase = {
      classKey: "mage" as const,
      splashTargetCount: 3,
      mobPackSize: 3,
      durationMs: 300_000,
    };
    const formulation = estimateTotalDps(stats, dodgeTarget, G, gear, longBase);
    const plain = estimateTotalDps(stats, monsterToCombatEntity(G.monsters.ent), G, gear, longBase);
    const avoidFactor = splashSecondaryAvoidFactor(dodgeTarget);
    // Primary hitDamage and each secondary both scale with the same target avoidance.
    expect((formulation.splashDps ?? 0) / (plain.splashDps ?? 1)).toBeCloseTo(
      avoidFactor * avoidFactor,
      1,
    );

    const event = estimateTotalDps(stats, dodgeTarget, G, gear, {
      ...longBase,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xabad),
    });
    expect((event.splashDps ?? 0) / (formulation.splashDps ?? 1)).toBeCloseTo(1, 1);
  });

  it("warrior mobbing event and formulation both ramp combo when pack > 3", () => {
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
      classKey: "warrior" as const,
      splashTargetCount: 4,
      comboStacks: 1,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xc0ba),
    });
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
    expect(
      formulation.abilityLines?.some(
        (l) => l.key === "combo" && (l.detail?.includes("proc hits") ?? false),
      ),
    ).toBe(true);
    expect(
      event.abilityLines?.some(
        (l) => l.key === "combo" && (l.detail?.includes("proc hits") ?? false),
      ),
    ).toBe(true);
  });

  it("rogue dual daggers formulation and event sim align within tolerance", () => {
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = {
      mainhand: matrixItemAtLevel("dagger", 0),
      offhand: matrixItemAtLevel("dagger", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const base = {
      classKey: "rogue" as const,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xda01),
    });
    expect(formulation.totalDps).toBeGreaterThan(0);
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
  });

  it("harpy warp_on_hit event sim shows warp breakdown line", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const harpy = monsterToCombatEntity(G.monsters.harpy);
    const base = {
      classKey: "warrior" as const,
      targetMonsterKey: "harpy" as const,
      monsterAbilities: G.monsters.harpy.abilities as Record<string, MonsterAbilityDef>,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, harpy, G, gear, base);
    const event = estimateTotalDps(stats, harpy, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xc0ffee),
    });
    expect(formulation.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(event.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(event.totalDps).toBeLessThan(formulation.totalDps * 1.05);
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
  });

  it("stun on target suppresses harpy warp_on_hit in event sim", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const baseStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const stunStats = { ...baseStats, stun: 100 };
    const harpy = monsterToCombatEntity(G.monsters.harpy);
    const base = {
      classKey: "warrior" as const,
      targetMonsterKey: "harpy" as const,
      monsterAbilities: G.monsters.harpy.abilities as Record<string, MonsterAbilityDef>,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: baseStats.mp,
      playerAttackMpCost: baseStats.mp_cost,
      mode: "event" as const,
      assumePlayerInvincible: true,
      rng: () => 0,
    };
    const withWarp = estimateTotalDps(baseStats, harpy, G, gear, base);
    const withStun = estimateTotalDps(stunStats, harpy, G, gear, base);
    expect(withWarp.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(withStun.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(false);
    expect(withStun.totalDps).toBeGreaterThan(withWarp.totalDps);
  });

  it("formulation stun reduces harpy warp_on_hit chase penalty", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const baseStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const stunStats = { ...baseStats, stun: 100 };
    const harpy = monsterToCombatEntity(G.monsters.harpy);
    const base = {
      classKey: "warrior" as const,
      targetMonsterKey: "harpy" as const,
      monsterAbilities: G.monsters.harpy.abilities as Record<string, MonsterAbilityDef>,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: baseStats.mp,
      playerAttackMpCost: baseStats.mp_cost,
    };
    const plain = estimateTotalDps(baseStats, harpy, G, gear, base);
    const stunned = estimateTotalDps(stunStats, harpy, G, gear, base);
    expect(plain.abilityLines?.some((l) => l.key === "mability:warp_on_hit")).toBe(true);
    expect(stunned.totalDps).toBeGreaterThan(plain.totalDps);
    const plainWarp = plain.abilityLines?.find((l) => l.key === "mability:warp_on_hit");
    const stunWarp = stunned.abilityLines?.find((l) => l.key === "mability:warp_on_hit");
    expect(plainWarp).toBeDefined();
    if (stunWarp) {
      expect(stunWarp.detail).toContain("disabled uptime");
    }
  });

  it("stun vs harpy aligns formulation and event sim within tolerance", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const baseStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const stunStats = { ...baseStats, stun: 100 };
    const harpy = monsterToCombatEntity(G.monsters.harpy);
    const base = {
      classKey: "warrior" as const,
      targetMonsterKey: "harpy" as const,
      monsterAbilities: G.monsters.harpy.abilities as Record<string, MonsterAbilityDef>,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: baseStats.mp,
      playerAttackMpCost: baseStats.mp_cost,
    };
    const formulation = estimateTotalDps(stunStats, harpy, G, gear, base);
    const event = estimateTotalDps(stunStats, harpy, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xbadc0de),
    });
    expect(formulation.totalDps).toBeGreaterThan(
      estimateTotalDps(baseStats, harpy, G, gear, base).totalDps,
    );
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
  });

  it("escapist tinyp formulation and event sim align within tolerance", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const tinyp = monsterToCombatEntity(G.monsters.tinyp);
    const base = {
      classKey: "warrior" as const,
      targetMonsterKey: "tinyp" as const,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(stats, tinyp, G, gear, base);
    const event = estimateTotalDps(stats, tinyp, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xfae17),
    });
    expect(formulation.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(true);
    expect(event.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(true);
    expect(formulation.totalDps).toBe(0);
    expect(event.totalDps).toBe(0);
    expect(formulation.autoAttackDps).toBe(0);
    expect(event.autoAttackDps).toBe(0);
  });

  it("fieldgen dampening on tinyp removes escapist penalty and shows dampened debuff", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const tinyp = monsterToCombatEntity(G.monsters.tinyp);
    const dampened = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
      assumeFieldgenDampening: true,
    });
    const withPort = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
    });
    const eventWithPort = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xfeed),
    });
    const eventDampened = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
      assumeFieldgenDampening: true,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0xfeed),
    });
    expect(dampened.debuffLines?.some((l) => l.key === "dampened")).toBe(true);
    expect(dampened.abilityLines?.some((l) => l.key === "monster:escapist")).toBe(false);
    expect(dampened.totalDps).toBeGreaterThan(withPort.totalDps);
    expect(eventDampened.debuffLines?.some((l) => l.key === "dampened")).toBe(true);
    expect(eventDampened.abilityLines ?? []).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "monster:escapist" })]),
    );
    expect(eventDampened.totalDps).toBeGreaterThan(eventWithPort.totalDps);
    expect(eventDampened.totalDps / dampened.totalDps).toBeCloseTo(1, 1);
  });

  it("rogue pcoat poisoned debuff appears in formulation and event sim", () => {
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const base = {
      classKey: "rogue" as const,
      useSkillRotation: true,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const event = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0x91500),
    });
    const formPoison = formulation.debuffLines?.find((line) => line.key === "poisoned");
    const eventPoison = event.debuffLines?.find((line) => line.key === "poisoned");
    expect(formPoison).toBeDefined();
    expect(formPoison?.detail).toContain("pcoat");
    expect(eventPoison).toBeDefined();
    expect(eventPoison?.detail).toContain("pcoat");
    expect(eventPoison?.detail).toContain("procs rolled");
    const formRate = Number(formPoison?.detail.match(/^(\d+)%/)?.[1] ?? 0) / 100;
    const eventProcs = Number(eventPoison?.detail.match(/(\d+) procs rolled/)?.[1] ?? 0);
    expect(eventProcs).toBeGreaterThan(0);
    expect(eventProcs).toBeGreaterThanOrEqual(
      formRate * (stats.frequency ?? 0) * (simMs / 1000) * 0.5,
    );
  });

  it("crit ranger vs armored target aligns formulation and event sim", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const critStats = { ...stats, crit: 80, critdamage: 50 };
    const armored = { ...monsterToCombatEntity(G.monsters.armadillo), armor: 600 };
    const base = {
      classKey: "ranger" as const,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const formulation = estimateTotalDps(critStats, armored, G, gear, base);
    const event = estimateTotalDps(critStats, armored, G, gear, {
      ...base,
      mode: "event",
      assumePlayerInvincible: true,
      rng: seededRng(0x600d),
    });
    expect(formulation.totalDps).toBeGreaterThan(0);
    console.log("DEBUG_CLEAVE", {
      form: formulation.totalDps,
      event: event.totalDps,
      formAuto: formulation.autoAttackDps,
      eventAuto: event.autoAttackDps,
      formRisk: formulation.riskLines,
      eventRisk: event.riskLines,
      formAbil: formulation.abilityLines?.slice(0, 8),
      eventSecs: event.secondsToKill,
      formSecs: formulation.secondsToKill,
    });
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
  });

  it("rogue firestars burn DPS aligns formulation stacked sim with event sim", () => {
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("firestars", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const base = {
      classKey: "rogue" as const,
      useSkillRotation: true,
      durationMs: simMs,
      playerLevel: 80,
      mainhandWtype: "stars",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    };
    const formulation = estimateTotalDps(stats, ent, G, gear, base);
    const formBurn = formulation.abilityLines?.find((line) => line.key === "burn")?.dps ?? 0;
    let eventBurnAvg = 0;
    const burnSamples = 16;
    for (let i = 0; i < burnSamples; i++) {
      const eventRun = estimateTotalDps(stats, ent, G, gear, {
        ...base,
        mode: "event",
      assumePlayerInvincible: true,
        rng: seededRng(0xb0000000 + i * 0x9e3779b9),
      });
      eventBurnAvg += eventRun.abilityLines?.find((line) => line.key === "burn")?.dps ?? 0;
    }
    eventBurnAvg /= burnSamples;
    expect(formBurn).toBeGreaterThan(0);
    expect(eventBurnAvg).toBeGreaterThan(0);
    expect(eventBurnAvg / formBurn).toBeCloseTo(1, 0);
  });
});
