import {
  calculateAttackMpCost,
  cleaveAoeTargetMultiplier,
  estimateTotalDps,
  fearAttackMultiplier,
  fearFromTargetPack,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  resolveSimAttackMpCost,
  resolveSkillCastMpConsumes,
  resolveSkillCastMpCost,
  resolveAttackSwingMpConsumes,
  skillHitsPerCast,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("skill MP costs", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("cleave bills 2% attack MP per AoE hit plus G.skills.cleave.mp once", () => {
    const skill = G.skills.cleave;
    expect(skill.mp).toBe(720);
    expect(resolveSkillCastMpCost("cleave", skill, 50)).toBe(1 + 720);
    expect(resolveSkillCastMpCost("cleave", skill, 100)).toBe(2 + 720);
    expect(resolveSkillCastMpCost("cleave", skill, 100, 0, { splashTargetCount: 3 })).toBe(
      2 * 4 + 720,
    );
  });

  it("cleave 2% commence bills respect mp_reduction like consume_mp", () => {
    const skill = G.skills.cleave;
    // 50% reduction: floor(2*0.5)=1 per hit + floor(720*0.5)=360
    expect(resolveSkillCastMpCost("cleave", skill, 100, 50)).toBe(1 + 360);
    expect(resolveSkillCastMpCost("cleave", skill, 100, 50, { splashTargetCount: 1 })).toBe(
      1 * 2 + 360,
    );
  });

  it("cleave/shadowstrike PvE G.mp bills skip humanoid restore_mp target", () => {
    expect(
      resolveSkillCastMpConsumes("cleave", G.skills.cleave, 100, { splashTargetCount: 0 }),
    ).toStrictEqual([
      { rawMp: 2, useTargetHumanoid: true },
      { rawMp: 720, useTargetHumanoid: false },
    ]);
    expect(resolveSkillCastMpConsumes("shadowstrike", G.skills.shadowstrike, 100)).toStrictEqual([
      { rawMp: G.skills.shadowstrike.mp, useTargetHumanoid: false },
    ]);
    expect(resolveSkillCastMpConsumes("3shot", G.skills["3shot"], 100)).toStrictEqual([
      { rawMp: G.skills["3shot"].mp, useTargetHumanoid: true },
    ]);
    expect(resolveSkillCastMpConsumes("fanofknives", G.skills.fanofknives, 100)).toStrictEqual([
      { rawMp: G.skills.fanofknives.mp, useTargetHumanoid: true },
    ]);
    expect(resolveSkillCastMpConsumes("quickstab", G.skills.quickstab, 100)).toStrictEqual([
      { rawMp: G.skills.quickstab.mp, useTargetHumanoid: true },
    ]);
  });

  it("attack-share swings bill G.skills.mp instead of auto attack MP", () => {
    expect(resolveAttackSwingMpConsumes(G, 50)).toStrictEqual([
      { rawMp: 50, useTargetHumanoid: false },
    ]);
    expect(resolveAttackSwingMpConsumes(G, 50, "3shot")).toStrictEqual([
      { rawMp: G.skills["3shot"].mp, useTargetHumanoid: true },
    ]);
    expect(resolveAttackSwingMpConsumes(G, 50, "piercingshot")).toStrictEqual([
      { rawMp: G.skills.piercingshot.mp, useTargetHumanoid: true },
    ]);
  });

  it("skillHitsPerCast mirrors server multi-target commence_attack", () => {
    expect(skillHitsPerCast(G, "cleave", 0)).toBe(1);
    expect(skillHitsPerCast(G, "cleave", 3)).toBe(4);
    expect(skillHitsPerCast(G, "shadowstrike", 2)).toBe(3);
    expect(skillHitsPerCast(G, "cburst", 5)).toBe(6);
    expect(skillHitsPerCast(G, "3shot", 2)).toBe(3);
    expect(skillHitsPerCast(G, "burst", 3)).toBe(1);
  });

  it("3shot/5shot/fanofknives/shadowstrike charge G.skills.mp once (commence mp_mult is 0)", () => {
    expect(resolveSkillCastMpCost("3shot", G.skills["3shot"], 100)).toBe(G.skills["3shot"].mp);
    expect(resolveSkillCastMpCost("5shot", G.skills["5shot"], 100)).toBe(G.skills["5shot"].mp);
    expect(resolveSkillCastMpCost("fanofknives", G.skills.fanofknives, 100)).toBe(
      G.skills.fanofknives.mp,
    );
    expect(resolveSkillCastMpCost("shadowstrike", G.skills.shadowstrike, 100)).toBe(
      G.skills.shadowstrike.mp,
    );
  });

  it("resolveSimAttackMpCost applies buff deltas and rounds at 1", () => {
    expect(resolveSimAttackMpCost(50, -200)).toBe(1);
    expect(resolveSimAttackMpCost(250, -200)).toBe(50);
    expect(resolveSimAttackMpCost(100, -20, -10)).toBe(70);
    expect(resolveSimAttackMpCost(10, 0.6)).toBe(11);
  });

  it("calculateAttackMpCost rounds like calculate_player_stats (not floor)", () => {
    // level 1, base 8 → 8 + 1*(8/10) = 8.8 → round 9 (floor would be 8)
    expect(
      calculateAttackMpCost({
        level: 1,
        baseMpCost: 8,
        damageType: "physical",
      }),
    ).toBe(9);
    // piercing 9 at level 80 base 1: 1 + 80*0.1 + 9/15 = 9.6 → round 10
    expect(
      calculateAttackMpCost({
        level: 80,
        baseMpCost: 1,
        apiercing: 9,
        damageType: "physical",
      }),
    ).toBe(10);
  });

  it("resolveCombatStats exposes attack mp_cost for warriors", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("axe", 0) },
      G,
    });
    expect(stats.mp_cost).toBeGreaterThan(1);
    expect(
      calculateAttackMpCost({
        level: 80,
        baseMpCost: 1,
        aMpCost: 6,
        damageType: "physical",
      }),
    ).toBeGreaterThan(6);
  });

  it("charge glove assumeChargeBuffs lowers attack mp_cost in skill cast math", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const gear = {
      mainhand: matrixItemAtLevel("axe", 0),
      gloves: matrixItemAtLevel("powerglove", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const withCharge = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeChargeBuffs: true,
    });
    const powerLine = withCharge.abilityLines?.find((l) => l.key === "power");
    expect(powerLine?.detail).toMatch(/-200 attack mp_cost/);
    // Lower attack MP (cleave %) frees casts when MP is the bottleneck — total DPS rises from freq + cheaper skills.
    expect(withCharge.totalDps).toBeGreaterThan(without.totalDps);
  });
  it("sugarrush ability line includes attack mp_cost while buff is up", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const gear = { mainhand: matrixItemAtLevel("candycanesword", 0) };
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
      mainhandWtype: "short_sword",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const line = bd.abilityLines?.find((l) => l.key === "sugarrush");
    expect(line).toBeDefined();
    expect(line?.detail).toMatch(/-200 attack mp_cost while up/);
  });
});

describe("cleave AoE scaling", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const warrior = { className: "warrior", ...data.classes.warrior };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("cleave DPS scales with nearby splash targets", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      splashTargetCount: 3,
      // Pack of 3 does not trigger server mobbing combo (targets > 3).
      mobPackSize: 3,
    });
    const soloCleave = solo.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    const mobCleave = mob.abilityLines?.find((l) => l.key === "skill:cleave")?.dps ?? 0;
    expect(mobCleave).toBeGreaterThan(soloCleave);
    expect(mobCleave / soloCleave).toBeCloseTo(cleaveAoeTargetMultiplier(3));
  });
});

describe("shadowstrike AoE scaling", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const rogue = { className: "rogue", ...data.classes.rogue };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: rogue,
    level: 80,
    gear,
    G,
  });

  it("shadowstrike DPS scales with nearby splash targets like cleave", () => {
    const solo = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      splashTargetCount: 0,
    });
    const mob = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      splashTargetCount: 3,
      // Pack of 3 does not trigger server mobbing combo (targets > 3).
      mobPackSize: 3,
    });
    const soloLine = solo.abilityLines?.find((l) => l.key === "skill:shadowstrike")?.dps ?? 0;
    const mobLine = mob.abilityLines?.find((l) => l.key === "skill:shadowstrike")?.dps ?? 0;
    expect(soloLine).toBeGreaterThan(0);
    const damageType = ent.damage_type ?? "physical";
    const fearSolo = fearAttackMultiplier(
      fearFromTargetPack({
        splashTargetCount: 0,
        targetDamageType: damageType,
        courage: stats.courage,
      }).fear,
    );
    const fearMob = fearAttackMultiplier(
      fearFromTargetPack({
        splashTargetCount: 3,
        targetDamageType: damageType,
        courage: stats.courage,
      }).fear,
    );
    // complete_attack ceils (fear-scaled attack) so mob/solo is not exactly linear.
    expect(mobLine / soloLine).toBeCloseTo(cleaveAoeTargetMultiplier(3) * (fearMob / fearSolo), 1);
  });
});
