import { readFileSync } from "fs";
import { join } from "path";
import {
  avoidanceHitFactor,
  averageRogueStackBonus,
  applyRogueStackHit,
  buildSustainLines,
  buildSustainLinesFromProcHits,
  evasionHitFactor,
  incDmgAmpMult,
  missHitFactor,
  rogueStackMaxFromG,
} from "../hitModifiers";
import { SERVER_ROGUE_STACK_MS } from "../serverCombatOverrides";
import { estimateHitDamage } from "../estimateHitDamage";
import { expectedCompleteAttackMitigatedDamage } from "../completeAttackDamage";
import { estimateTotalDps } from "../estimateTotalDps";
import {
  matrixItemAtLevel,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../resolveCombatStats";
import type { CombatEntity } from "../types";

describe("miss and avoidance", () => {
  it("missHitFactor reduces expected hit rate", () => {
    expect(missHitFactor({ miss: 20 })).toBeCloseTo(0.8);
    expect(missHitFactor({})).toBe(1);
  });

  it("avoidanceHitFactor reduces expected hit rate", () => {
    expect(avoidanceHitFactor({ avoidance: 10 })).toBeCloseTo(0.9);
  });

  it("combined miss and avoidance multiply in estimateHitDamage", () => {
    const source: CombatEntity = {
      attack: 100,
      frequency: 1,
      damage_type: "physical",
      miss: 20,
    };
    const target = { armor: 0, avoidance: 10 };
    const { damage } = estimateHitDamage(source, target);
    const core = expectedCompleteAttackMitigatedDamage({
      preComboAttack: 100,
      comboMult: 1,
      mitigationMult: 1,
      forMult: 1,
      ampMult: 1,
    });
    expect(damage).toBeCloseTo(core * 0.8 * 0.9);
  });

  it("monster reflection zeros expected magical hit damage", () => {
    const source: CombatEntity = {
      attack: 100,
      frequency: 1,
      damage_type: "magical",
    };
    const core = expectedCompleteAttackMitigatedDamage({
      preComboAttack: 100,
      comboMult: 1,
      mitigationMult: 1,
      forMult: 1,
      ampMult: 1,
    });
    const full = estimateHitDamage(source, { resistance: 0, reflection: 100 });
    expect(full.damage).toBe(0);
    expect(full.damageBeforeReflection).toBeCloseTo(core);
    expect(full.reflectionFactor).toBe(0);

    const partial = estimateHitDamage(source, { resistance: 0, reflection: 30 });
    expect(partial.damage).toBeCloseTo(core * 0.7);
    expect(partial.damageBeforeReflection).toBeCloseTo(core);
    expect(partial.reflectionFactor).toBeCloseTo(0.7);

    const physical = estimateHitDamage(
      { ...source, damage_type: "physical" },
      { armor: 0, reflection: 100 },
    );
    expect(physical.damage).toBeCloseTo(core);
    expect(physical.reflectionFactor).toBe(1);
  });
});

describe("evasion caps", () => {
  it("does not cap monster evasion when the attacker is a player", () => {
    expect(evasionHitFactor({ damage_type: "physical" }, { evasion: 99 }, true)).toBeCloseTo(0.01);
    expect(evasionHitFactor({ damage_type: "physical" }, { evasion: 80 }, true)).toBeCloseTo(0.2);
  });

  it("caps player evasion at 50 when the attacker is a monster", () => {
    expect(evasionHitFactor({ damage_type: "physical" }, { evasion: 90 }, false)).toBeCloseTo(0.5);
    expect(evasionHitFactor({ damage_type: "physical" }, { evasion: 40 }, false)).toBeCloseTo(0.6);
  });

  it("player DPS vs high-evasion frog uses uncapped monster evasion", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const frog = monsterToCombatEntity(G.monsters.frog);
    expect(frog.evasion).toBeGreaterThan(50);
    const source: CombatEntity = { attack: 1000, frequency: 1, damage_type: "physical" };
    const { evasionFactor } = estimateHitDamage(source, frog);
    expect(evasionFactor).toBeCloseTo(1 - (frog.evasion ?? 0) / 100, 5);
    expect(evasionFactor).toBeLessThan(0.5);
  });
});

describe("incdmgamp", () => {
  it("amplifies damage taken on cursed targets", () => {
    expect(incDmgAmpMult({ incdmgamp: 20 })).toBeCloseTo(1.2);
    const source: CombatEntity = { attack: 100, frequency: 1, damage_type: "physical" };
    const base = estimateHitDamage(source, { armor: 0 }).damage;
    const cursed = estimateHitDamage(source, { armor: 0, incdmgamp: 20 }).damage;
    expect(cursed / base).toBeCloseTo(1.2);
  });
});

describe("rogue stack max from G", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("reads G.skills.stack.max", () => {
    expect(rogueStackMaxFromG(G)).toBe(G.skills.stack.max);
    expect(rogueStackMaxFromG(G)).toBe(2000);
  });

  it("caps average bonus at stack max", () => {
    expect(averageRogueStackBonus(5000, 10)).toBeCloseTo(5.5);
  });

  it("uses server 10s stack refresh (G.conditions.stack has no duration)", () => {
    expect(SERVER_ROGUE_STACK_MS).toBe(10_000);
    expect(G.conditions.stack.duration).toBeUndefined();
    let state = { rogueHitIndex: 0, rogueStackUntil: 0 };
    const hit = (tMs: number) => {
      const next = applyRogueStackHit({ ...state, tMs, stackMax: 2000 });
      state = { rogueHitIndex: next.rogueHitIndex, rogueStackUntil: next.rogueStackUntil };
      return next.bonus;
    };
    expect(hit(0)).toBe(1);
    expect(hit(500)).toBe(2);
    // Intermediate hits refresh the 10s window; expire only after a gap ≥ window.
    expect(hit(500 + SERVER_ROGUE_STACK_MS)).toBe(1);
  });
});

describe("rogue stack formulation", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("includes damaging skill hit rate when skill rotation is on", () => {
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const withSkills = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const autosOnly = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: false,
      playerLevel: 80,
    });
    const stackWithSkills = withSkills.abilityLines?.find((l) => l.key === "stack")?.dps ?? 0;
    const stackAutosOnly = autosOnly.abilityLines?.find((l) => l.key === "stack")?.dps ?? 0;
    expect(stackWithSkills).toBeGreaterThan(stackAutosOnly);
    expect(withSkills.abilityLines?.find((l) => l.key === "stack")?.detail).toContain("skills");
  });
});

describe("lifesteal on info.procs hits", () => {
  it("sums ceil sustain across the proc schedule, not autos alone", () => {
    const source = { lifesteal: 10, manasteal: 20 };
    const autoOnly = buildSustainLines(source, 100, 1, 10_000);
    const withSkills = buildSustainLinesFromProcHits(
      source,
      [{ hitDamage: 100 }, { hitDamage: 200 }],
      1000,
      10_000,
    );
    expect(autoOnly.find((l) => l.key === "lifesteal")?.perSecond).toBe(10);
    expect(withSkills.find((l) => l.key === "lifesteal")?.perSecond).toBe(30);
    expect(withSkills.find((l) => l.key === "manasteal")?.perSecond).toBe(60);
  });

  it("caps sequential lifesteal by remaining target HP", () => {
    const lines = buildSustainLinesFromProcHits(
      { lifesteal: 50 },
      [{ hitDamage: 100 }, { hitDamage: 100 }],
      1000,
      80,
    );
    expect(lines.find((l) => l.key === "lifesteal")?.perSecond).toBe(40);
  });

  it("caps sequential manasteal by remaining target MP", () => {
    const lines = buildSustainLinesFromProcHits(
      { manasteal: 50 },
      [{ hitDamage: 100 }, { hitDamage: 100 }],
      1000,
      10_000,
      { targetMp: 60 },
    );
    expect(lines.find((l) => l.key === "manasteal")?.perSecond).toBe(60);
    expect(lines.find((l) => l.key === "manasteal")?.detail).toMatch(/capped by monster MP 60/);
  });

  it("includes expected splash secondary steals on procs hits", () => {
    const primaryOnly = buildSustainLinesFromProcHits(
      { lifesteal: 10 },
      [{ hitDamage: 100 }],
      1000,
      10_000,
    );
    const withSplash = buildSustainLinesFromProcHits(
      { lifesteal: 10 },
      [{ hitDamage: 100 }],
      1000,
      10_000,
      {
        splashSecondaries: [{ factor: 0.5, avoidFactor: 1 }],
        splashTargetHp: 10_000,
      },
    );
    // primary 10 + splash ceil(50)*10% = 5 → 15 HP/s
    expect(primaryOnly.find((l) => l.key === "lifesteal")?.perSecond).toBe(10);
    expect(withSplash.find((l) => l.key === "lifesteal")?.perSecond).toBe(15);
    expect(withSplash.find((l) => l.key === "lifesteal")?.detail).toMatch(/splash hits/);
  });

  it("formulation rotation lifesteal includes proccing skill hits", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    stats.lifesteal = 10;
    const ent = monsterToCombatEntity(G.monsters.ent);
    const withSkills = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const autosOnly = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: false,
      playerLevel: 80,
    });
    const lsSkills = withSkills.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    const lsAutos = autosOnly.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    expect(lsSkills).toBeGreaterThan(lsAutos);
    expect(withSkills.sustainLines?.find((l) => l.key === "lifesteal")?.detail).toMatch(
      /procs hits/,
    );
  });
});
