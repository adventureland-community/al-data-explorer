import { readFileSync } from "fs";
import { join } from "path";

import {
  burstCastsInDuration,
  collectUnsimulatedOnHitEffects,
  estimateTotalDps,
  expectedMpAfterConsume,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  restoreMpProcChance,
  restoreMpUpliftPerConsume,
  expectedMpDeltaFromConsume,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

function loadG() {
  return JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
}

describe("restore_mp", () => {
  const G = loadG();

  it("uses ×5 proc chance vs humanoid skill targets", () => {
    expect(restoreMpProcChance(2)).toBeCloseTo(0.02);
    expect(restoreMpProcChance(2, true)).toBeCloseTo(0.1);
  });

  it("expected delta matches consume_mp proc math", () => {
    const rawMp = 100;
    const attr0 = 2;
    const p = 0.02;
    const spent = 100;
    const expected = p * 200 + (1 - p) * -spent;
    expect(expectedMpDeltaFromConsume({ rawMp, attr0 })).toBeCloseTo(expected, 5);
    expect(restoreMpUpliftPerConsume({ rawMp, attr0 })).toBeCloseTo(p * (200 + spent), 5);
  });

  it("adds MP sustain line and is not flagged unsimulated", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = {
      mainhand: matrixItemAtLevel("staff", 0),
      gloves: matrixItemAtLevel("mpxgloves", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
    });
    expect(bd.sustainLines?.some((l) => l.key === "ability-restore_mp")).toBe(true);
    const unsim = collectUnsimulatedOnHitEffects(gear, G, "mage", "magical", 0, false, false);
    expect(unsim.some((u) => u.key === "ability-restore_mp")).toBe(false);
  });

  it("event sim credits restore_mp sustain from auto attack consume_mp", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = {
      mainhand: matrixItemAtLevel("staff", 0),
      gloves: matrixItemAtLevel("mpxgloves", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      mode: "event",
      durationMs: 60_000,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mpReduction: stats.mp_reduction,
      rng: () => 0.01,
    });
    const formLine = formulation.sustainLines?.find((l) => l.key === "ability-restore_mp");
    const eventLine = event.sustainLines?.find((l) => l.key === "ability-restore_mp");
    expect(formLine).toBeDefined();
    expect(eventLine).toBeDefined();
    expect(eventLine!.perSecond).toBeGreaterThan(0);
    expect(eventLine!.detail).toContain("autos + skills");

    const withoutGloves = estimateTotalDps(
      stats,
      ent,
      G,
      { mainhand: gear.mainhand },
      {
        classKey: "mage",
        mode: "event",
        durationMs: 60_000,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
        rng: () => 0.01,
      },
    );
    expect(withoutGloves.sustainLines?.some((l) => l.key === "ability-restore_mp")).toBeFalsy();
  });

  it("marks humanoid on vampire monsters from G", () => {
    expect(monsterToCombatEntity(G.monsters.fvampire).humanoid).toBe(true);
    expect(monsterToCombatEntity(G.monsters.ent).humanoid).toBeUndefined();
  });

  it("expectedMpAfterConsume leaves more MP on humanoid ×5 proc", () => {
    const maxMp = 1000;
    const vsHumanoid = expectedMpAfterConsume({
      currentMp: maxMp,
      rawMp: maxMp,
      maxMp,
      attr0: 2,
      humanoidSkillTarget: true,
    });
    const vsBeast = expectedMpAfterConsume({
      currentMp: maxMp,
      rawMp: maxMp,
      maxMp,
      attr0: 2,
      humanoidSkillTarget: false,
    });
    // 10% × maxMp leftover vs 2% × maxMp
    expect(vsHumanoid).toBeCloseTo(0.1 * maxMp, 5);
    expect(vsBeast).toBeCloseTo(0.02 * maxMp, 5);
    expect(vsHumanoid).toBeGreaterThan(vsBeast);
  });

  it("burst casts more often vs humanoid when only skill restore_mp leftovers refill", () => {
    const maxMp = 1000;
    const common = {
      maxMp,
      cooldownMs: 6000,
      durationMs: 60_000,
      hitDamage: 0,
      frequency: 0,
      restoreMpAttr0: 2,
      attackMpCost: 0,
    };
    const vsVampire = burstCastsInDuration({ ...common, humanoidSkillTarget: true });
    const vsEnt = burstCastsInDuration({ ...common, humanoidSkillTarget: false });
    // No auto recovery: leftover from ×5 (10%) vs ×1 (2%) enables extra casts.
    expect(vsVampire).toBeGreaterThan(vsEnt);
    expect(vsVampire).toBeGreaterThan(1);
  });
});
