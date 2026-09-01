import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateInvisSneakDps,
  fearAttackMultiplier,
  fearFromTargetPack,
  outgoingDreturnHitFrequency,
  outgoingDreturnRisk,
  outgoingDreturnRiskBlended,
  playerDreturnReturnDps,
} from "../fearAndSneak";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("fearAndSneak helpers", () => {
  it("maps fear stacks to server attack multipliers", () => {
    expect(fearAttackMultiplier(0)).toBe(1);
    expect(fearAttackMultiplier(1)).toBe(0.6);
    expect(fearAttackMultiplier(2)).toBe(0.4);
    expect(fearAttackMultiplier(3)).toBe(0.2);
  });

  it("computes fear from splash pack vs courage", () => {
    const warrior = fearFromTargetPack({
      splashTargetCount: 6,
      targetDamageType: "physical",
      courage: 5,
    });
    expect(warrior.targetCount).toBe(7);
    expect(warrior.fear).toBe(2);
  });

  it("estimates invis sneak DPS at 0.25×hit / 12s", () => {
    const sneak = estimateInvisSneakDps({
      classKey: "rogue",
      useSkillRotation: true,
      hitDamage: 1200,
      reuseCooldownMs: 12_000,
    });
    expect(sneak?.dps).toBeCloseTo((300 * 1000) / 12_000, 5);
  });

  it("models dreturn for physical melee", () => {
    const risk = outgoingDreturnRisk(
      { damage_type: "physical", attack: 100, range: 18 },
      { dreturn: 30 },
      2,
    );
    expect(risk?.perSecond).toBe(Math.ceil(30) * 2);
  });

  it("skips dreturn for ranged attackers", () => {
    expect(
      outgoingDreturnRisk({ damage_type: "physical", attack: 100, range: 120 }, { dreturn: 30 }, 2),
    ).toBeNull();
  });
});

describe("fear and sneak in total DPS", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);
  const armadillo = monsterToCombatEntity(data.monsters.armadillo);

  it("rogue invis adds sneak skill line with rotation", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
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
    expect(bd.abilityLines?.some((l) => l.key === "skill:invis")).toBe(true);
  });

  it("event sim shows invis sneak and rogue stack breakdown lines", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      mode: "event",
      durationMs: 30_000,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    });
    expect(event.abilityLines?.some((l) => l.key === "skill:invis")).toBe(true);
    expect(event.abilityLines?.some((l) => l.key === "stack")).toBe(true);
    const invis = event.abilityLines?.find((l) => l.key === "skill:invis");
    expect(invis?.detail).toContain("event sim");
  });

  it("event sim applies rogue stack on skill hits", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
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
      mode: "event",
      durationMs: 30_000,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    });
    const autosOnly = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: false,
      mode: "event",
      durationMs: 30_000,
      playerLevel: 80,
      rng: () => 0.5,
    });
    const stackLine = (bd: ReturnType<typeof estimateTotalDps>) =>
      bd.abilityLines?.find((l) => l.key === "stack")?.detail;
    const stackUplift = (detail?: string) => {
      const match = detail?.match(/\(~([\d.]+) DPS in totals\)/);
      return match ? Number(match[1]) : 0;
    };
    expect(stackUplift(stackLine(withSkills))).toBeGreaterThan(stackUplift(stackLine(autosOnly)));
  });

  it("fear from oversized pack reduces DPS vs courage budget", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: false,
      splashTargetCount: 0,
    });
    const pack = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: false,
      splashTargetCount: 8,
    });
    expect(pack.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    expect(pack.hitDamage).toBeLessThan(solo.hitDamage);
  });

  it("event sim shows fear line when pack exceeds courage", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: false,
      mode: "event",
      durationMs: 30_000,
      splashTargetCount: 8,
      rng: () => 0.5,
    });
    expect(event.abilityLines?.some((l) => l.key === "fear")).toBe(true);
    expect(event.abilityLines?.find((l) => l.key === "fear")?.detail).toContain("event sim");
  });

  it("merchant mcourage buff raises courage budget and reduces pack fear", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    // G.skills.mcourage.mp is 2400 — needs enough pool to cast.
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: 100,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 5,
      playerGold: 50_000_000,
    });
    const withCourage = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: 3000,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 5,
      playerGold: 50_000_000,
    });
    expect(G.conditions.mcourage.courage).toBe(5);
    expect(withCourage.abilityLines?.some((l) => l.key === "skill:mcourage")).toBe(true);
    expect(withCourage.totalDps).toBeGreaterThan(without.totalDps);
    // Base merchant courage 1 +5 buff → covers 6 targets (1 primary + 5 nearby)
    expect(withCourage.abilityLines?.some((l) => l.key === "fear")).toBeFalsy();
    expect(without.abilityLines?.some((l) => l.key === "fear")).toBe(true);
  });

  it("shows dreturn risk vs armadillo for melee", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, armadillo, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
    });
    expect(bd.riskLines?.some((l) => l.key === "dreturn")).toBe(true);
  });

  it("shows dreturn risk vs armadillo in event sim", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, armadillo, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
      mode: "event",
    });
    expect(bd.riskLines?.some((l) => l.key === "dreturn")).toBe(true);
  });

  it("dreturn risk includes physical skill hits with rotation", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const autosOnly = estimateTotalDps(stats, armadillo, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
    });
    const withCleave = estimateTotalDps(stats, armadillo, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mainhandWtype: "axe",
    });
    const autosRisk = autosOnly.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const rotRisk = withCleave.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(rotRisk).toBeGreaterThan(autosRisk);
  });

  it("dreturn hit frequency scales with cleave multi-target casts", () => {
    const lines = [{ key: "skill:cleave", dps: 100 }];
    const melee = { damage_type: "physical" as const, range: 32 };
    const soloFreq = outgoingDreturnHitFrequency(G, melee, 0, lines, 0);
    const mobFreq = outgoingDreturnHitFrequency(G, melee, 0, lines, 3);
    expect(mobFreq / soloFreq).toBeCloseTo(4, 5);
  });

  it("cleave commence i_attack lowers per-hit dreturn vs autos", () => {
    const lines = [{ key: "skill:cleave", dps: 100 }];
    const source = { damage_type: "physical" as const, attack: 1000, range: 32 };
    const target = { dreturn: 30 };
    const cleaveOnly = outgoingDreturnRiskBlended(G, source, target, 1000, 0, lines, 0);
    const cleavePerHit = Math.ceil(1000 * 0.45 * 0.3);
    const autoPerHit = Math.ceil(1000 * 0.3);
    expect(cleavePerHit).toBeLessThan(autoPerHit);
    expect(cleaveOnly?.perSecond).toBeCloseTo(
      cleavePerHit * (1000 / (G.skills.cleave.cooldown ?? 1000)),
      5,
    );
  });

  it("playerDreturnReturnDps credits melee physical only", () => {
    const melee = playerDreturnReturnDps(
      { dreturn: 9 },
      { attack: 1000, frequency: 2, damage_type: "physical", range: 32 },
    );
    expect(melee?.perHit).toBe(Math.ceil(1000 * 0.09));
    expect(melee?.dps).toBeCloseTo(Math.ceil(1000 * 0.09) * 2, 5);
    expect(
      playerDreturnReturnDps(
        { dreturn: 9 },
        { attack: 1000, frequency: 2, damage_type: "magical", range: 32 },
      ),
    ).toBeNull();
    expect(
      playerDreturnReturnDps(
        { dreturn: 9 },
        { attack: 1000, frequency: 2, damage_type: "physical", range: 120 },
      ),
    ).toBeNull();
  });

  it("vring dreturn adds outgoing DPS vs bscorpion", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const baseGear = { mainhand: matrixItemAtLevel("blade", 0) };
    const vringGear = {
      ...baseGear,
      ring1: matrixItemAtLevel("vring", 0),
    };
    const without = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: baseGear,
      G,
    });
    const withRing = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: vringGear,
      G,
    });
    expect((withRing.dreturn ?? 0) - (without.dreturn ?? 0)).toBe(9);

    const scorp = monsterToCombatEntity(data.monsters.bscorpion);
    expect(scorp.range).toBeLessThan(75);
    const bd = estimateTotalDps(withRing, scorp, G, vringGear, { classKey: "warrior" });
    const line = bd.abilityLines?.find((l) => l.key === "dreturn_return");
    expect(line).toBeTruthy();
    const expected = playerDreturnReturnDps({ dreturn: withRing.dreturn }, scorp);
    expect(line?.dps).toBeCloseTo(expected?.dps ?? 0, 5);
    expect(bd.totalDps).toBeGreaterThan(
      estimateTotalDps(without, scorp, G, baseGear, { classKey: "warrior" }).totalDps,
    );
  });
});

describe("class courage from attributes", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("warrior courage includes round(str/30) from server calculate_player_stats", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const baseCourage = data.classes.warrior.courage ?? 0;
    const fromStr = Math.round((stats.str ?? 0) / 30);
    expect(stats.courage).toBe(baseCourage + fromStr);
    expect(fromStr).toBeGreaterThan(0);
  });

  it("priest mcourage includes round(int/30)", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const base = data.classes.priest.mcourage ?? 0;
    expect(stats.mcourage).toBe(base + Math.round((stats.int ?? 0) / 30));
  });

  it("paladin pcourage includes round(str/30 + int/30)", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const base = data.classes.paladin.pcourage ?? 0;
    expect(stats.pcourage).toBe(base + Math.round((stats.str ?? 0) / 30 + (stats.int ?? 0) / 30));
  });

  it("higher courage reduces fear penalty vs large packs", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(data.monsters.ent);
    const withAttrCourage = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      splashTargetCount: 8,
    });
    const lowCourage = estimateTotalDps(
      { ...stats, courage: data.classes.warrior.courage },
      ent,
      G,
      gear,
      { classKey: "warrior", splashTargetCount: 8 },
    );
    expect(withAttrCourage.totalDps).toBeGreaterThan(lowCourage.totalDps);
  });
});
