import { readFileSync } from "fs";
import { join } from "path";
import { ItemKey } from "typed-adventureland";

import {
  avoidanceHitFactor,
  estimateTotalDps,
  matrixItemAtLevel,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  resolveCombatStatsWithSwap,
  collectSplashIntensities,
  collectSplashHitStats,
  totalSplashPerHit,
} from "../index";
import { buildSplashBreakdown } from "../totalDpsSplash";
import { splashSecondaryHitDamage } from "../splashSecondary";

function loadG() {
  return JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8")) as {
    items: Record<string, unknown>;
    classes: Record<string, unknown>;
    monsters: Record<string, unknown>;
    sets: Record<string, unknown>;
  };
}

describe("resolveCombatStatsFromLoadout", () => {
  const data = loadG();
  const G = data as never;
  const priest = { className: "priest", ...(data.classes.priest as object) } as never;

  it("scales priest weapon attack by int, not raw item attack", () => {
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("harbringer", 8) },
      G,
    });
    expect(stats.attack).toBeGreaterThan(0);
    expect(stats.attack).not.toBe(42.5);
    expect(stats.rpiercing).toBeGreaterThan(10);
  });

  it("worldroot crook has higher base rpiercing than harbringer +0", () => {
    const crook = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("worldrootcrook", 0) },
      G,
    });
    const harb = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("harbringer", 0) },
      G,
    });
    expect(crook.rpiercing).toBeGreaterThan(harb.rpiercing ?? 0);
  });
});

describe("estimateAutoAttackDps", () => {
  const data = loadG();
  const G = data as never;
  const priest = { className: "priest", ...(data.classes.priest as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("priest worldroot crook DPS can exceed harbringer +8 vs a sample target", () => {
    const crookStats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("worldrootcrook", 0) },
      G,
    });
    const harbStats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("harbringer", 8) },
      G,
    });
    const crookDps = estimateTotalDps(
      crookStats,
      ent,
      G,
      { mainhand: matrixItemAtLevel("worldrootcrook", 0) },
      {
        mode: "event",
        durationMs: 20_000,
        assumePlayerInvincible: true,
        useSkillRotation: false,
        rng: () => 0.5,
      },
    ).totalDps;
    const harbDps = estimateTotalDps(
      harbStats,
      ent,
      G,
      { mainhand: matrixItemAtLevel("harbringer", 8) },
      {
        mode: "event",
        durationMs: 20_000,
        assumePlayerInvincible: true,
        useSkillRotation: false,
        rng: () => 0.5,
      },
    ).totalDps;
    expect(crookDps).toBeGreaterThan(0);
    expect(harbDps).toBeGreaterThan(0);
    // Worldroot trades raw weapon attack for int/rpiercing — net DPS should be competitive.
    expect(crookDps).toBeGreaterThan(harbDps * 0.5);
  });

  it("resolveCombatStatsWithSwap swaps mainhand only", () => {
    const base = resolveCombatStatsWithSwap({
      characterClass: priest,
      level: 50,
      gear: { mainhand: matrixItemAtLevel("staff", 0) },
      G,
      slot: "mainhand",
      itemInfo: matrixItemAtLevel("worldrootcrook" as ItemKey, 0),
    });
    expect(base.attack).toBeGreaterThan(0);
  });

  it("skips class-restricted item stats for wrong class", () => {
    const warrior = { className: "warrior", ...(data.classes.warrior as object) } as never;
    const withSlime = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("slimestaff", 0) },
      G,
    });
    const naked = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
    });
    expect(withSlime.attack).toBe(naked.attack);
  });
});

describe("damageMultiplier sanity", () => {
  it("matches server formula at sample defense values", () => {
    const { damageMultiplier } = require("../damageMultiplier");
    expect(damageMultiplier(0)).toBeCloseTo(1, 5);
    expect(damageMultiplier(100)).toBeCloseTo(0.9, 5);
    expect(damageMultiplier(500)).toBeCloseTo(0.533, 2);
    expect(damageMultiplier(-50)).toBeCloseTo(1.05, 5);
    expect(damageMultiplier(2000)).toBeCloseTo(0.05, 5);
  });
});

describe("estimateTotalDps event mode", () => {
  const data = loadG();
  const G = data as never;
  const mage = { className: "mage", ...(data.classes.mage as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("includes ability DPS on top of event auto timeline", () => {
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 5000,
      rng: () => 0.01,
    });
    expect(bd.abilityDps).toBeGreaterThan(0);
    expect(bd.totalDps).toBeGreaterThan(bd.autoAttackDps);
  });
});

describe("estimateStatWeights", () => {
  const data = loadG();
  const G = data as never;
  const priest = { className: "priest", ...(data.classes.priest as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("ranks int above zero for priest with worldroot crook", () => {
    const { estimateStatWeights } = require("../estimateStatWeights");
    const gear = { mainhand: matrixItemAtLevel("worldrootcrook", 0) };
    const weights = estimateStatWeights({
      characterClass: priest,
      level: 80,
      gear,
      G,
      target: ent,
      classKey: "priest",
    });
    const intWeight = weights.find((w: { stat: string }) => w.stat === "int");
    expect(intWeight?.dpsPer10).toBeGreaterThan(0);
  });
});

describe("estimateTotalDps abilities", () => {
  const data = loadG();
  const G = data as never;
  const mage = { className: "mage", ...(data.classes.mage as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("firestaff burn adds ability DPS over a staff without burn", () => {
    const fireGear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const staffGear = { mainhand: matrixItemAtLevel("staff", 0) };
    const fireStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: fireGear,
      G,
    });
    const staffStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: staffGear,
      G,
    });
    const fireDps = estimateTotalDps(fireStats, ent, G, fireGear, { classKey: "mage" });
    const staffDps = estimateTotalDps(staffStats, ent, G, staffGear, { classKey: "mage" });
    expect(fireDps.abilityDps).toBeGreaterThan(0);
    expect(fireDps.abilityLines?.some((l) => l.key === "burn")).toBe(true);
    expect(fireDps.totalDps).toBeGreaterThan(staffDps.totalDps);
  });

  it("gear burn DPS scales with proccing skill hits in rotation", () => {
    const rogue = { className: "rogue", ...(data.classes.rogue as object) } as never;
    const gear = { mainhand: matrixItemAtLevel("firestars", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const base = {
      classKey: "rogue" as const,
      playerLevel: 80,
      mainhandWtype: "stars",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    };
    const autosOnly = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      useSkillRotation: false,
    });
    const withRotation = estimateTotalDps(stats, ent, G, gear, {
      ...base,
      useSkillRotation: true,
    });
    const burnAutos = autosOnly.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    const burnRotation = withRotation.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    expect(burnAutos).toBeGreaterThan(0);
    expect(burnRotation).toBeGreaterThan(burnAutos);
  });

  it("sparkstaff blast is unsimulated without nearby splash targets", () => {
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, { classKey: "mage", splashTargetCount: 0 });
    expect(bd.unsimulatedEffects?.some((e) => e.key.startsWith("blast"))).toBe(true);
    expect(bd.splashDps ?? 0).toBe(0);
  });

  it("sparkstaff blast adds splash DPS with nearby targets", () => {
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, { classKey: "mage", splashTargetCount: 3 });
    expect(bd.splashDps).toBeGreaterThan(0);
    expect(bd.splashLines?.some((l) => l.key.startsWith("blast"))).toBe(true);
    expect(bd.unsimulatedEffects ?? []).toHaveLength(0);
    expect(bd.totalDps).toBeGreaterThan(bd.autoAttackDps);
  });

  it("splash DPS accounts for per-target defense when secondary targets differ", () => {
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const softTarget = { armor: 0, resistance: 0, hp: 1_000_000 };
    const uniform = estimateTotalDps(stats, softTarget, G, gear, {
      classKey: "mage",
      splashTargetCount: 2,
    });
    const mixed = estimateTotalDps(stats, softTarget, G, gear, {
      classKey: "mage",
      splashTargetCount: 2,
      splashSecondaryTargets: [
        { armor: 0, resistance: 0 },
        { armor: 0, resistance: 200 },
      ],
    });
    expect((mixed.splashDps ?? 0) < (uniform.splashDps ?? 0)).toBe(true);
    expect(mixed.splashLines?.[0]?.detail).toContain("mixed defenses");
  });

  it("splash DPS equals primary hit × freq × targets × server splash factor", () => {
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const splashTargetCount = 3;
    const bd = estimateTotalDps(stats, ent, G, gear, { classKey: "mage", splashTargetCount });
    const intensities = collectSplashIntensities(gear, G, "mage", stats.damage_type);
    const splashFactor = totalSplashPerHit(collectSplashHitStats(stats, ent, intensities, 1));
    const expectedSplashDps =
      stats.frequency *
      splashTargetCount *
      splashSecondaryHitDamage(bd.hitDamage, splashFactor) *
      avoidanceHitFactor(ent);
    expect(bd.splashDps).toBeCloseTo(expectedSplashDps, 0);
  });

  it("splash secondary targets roll avoidance independently of primary hit", () => {
    const gear = { mainhand: matrixItemAtLevel("sparkstaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const target = { ...ent, avoidance: 50 };
    const opts = { classKey: "mage" as const, splashTargetCount: 3 };
    const withAvoid = buildSplashBreakdown(stats, target, gear, G, opts, stats.frequency ?? 1, 200);
    const withoutAvoid = buildSplashBreakdown(
      stats,
      { ...ent, avoidance: 0 },
      gear,
      G,
      opts,
      stats.frequency ?? 1,
      200,
    );
    expect((withAvoid.splashDps ?? 0) / (withoutAvoid.splashDps ?? 1)).toBeCloseTo(0.5, 2);
  });

  it("power glove is not unsimulated when charge buff is assumed", () => {
    const gear = { mainhand: matrixItemAtLevel("powerglove", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const without = estimateTotalDps(stats, ent, G, gear, { classKey: "mage" });
    const withCharge = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: true,
    });
    expect(without.unsimulatedEffects?.some((e) => e.key === "ability-power")).toBe(true);
    expect(withCharge.unsimulatedEffects?.some((e) => e.key === "ability-power")).toBeFalsy();
    expect(withCharge.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("secondchance gear is not flagged unsimulated (modeled on incoming TTD)", () => {
    const gear = { mainhand: matrixItemAtLevel("merry", 0) };
    const ranger = { className: "ranger", ...(data.classes.ranger as object) } as never;
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, { classKey: "ranger" });
    expect(bd.unsimulatedEffects?.some((e) => e.key === "ability-secondchance")).toBeFalsy();
  });

  it("event sim rolls ability procs with deterministic rng", () => {
    const fireGear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: fireGear,
      G,
    });
    let roll = 0;
    const rng = () => {
      roll += 1;
      return roll % 2 === 0 ? 0.01 : 0.99;
    };
    const bd = estimateTotalDps(stats, ent, G, fireGear, {
      mode: "event",
      durationMs: 30_000,
      classKey: "mage",
      rng,
    });
    expect(bd.simIterations).toBeGreaterThan(0);
    expect(bd.abilityDps).toBeGreaterThan(0);
    expect(bd.abilityLines?.some((l) => l.key === "burn")).toBe(true);
  });

  it("poison gear lists debuff not DPS", () => {
    const gear = { mainhand: matrixItemAtLevel("oozingterror", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, { classKey: "mage" });
    expect(bd.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(bd.abilityLines?.some((l) => l.key === "poison")).toBeFalsy();
  });
});

describe("skill rotation DPS", () => {
  const data = loadG();
  const G = data as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);

  it("rogue dagger quickstab adds skill DPS", () => {
    const rogue = { className: "rogue", ...(data.classes.rogue as object) } as never;
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const withSkills = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
    });
    const without = estimateTotalDps(stats, ent, G, gear, { classKey: "rogue" });
    expect(withSkills.abilityLines?.some((l) => l.key === "skill:quickstab")).toBe(true);
    expect(withSkills.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("ranger supershot adds long-cooldown skill line", () => {
    const ranger = { className: "ranger", ...(data.classes.ranger as object) } as never;
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:supershot")).toBe(true);
  });
});
