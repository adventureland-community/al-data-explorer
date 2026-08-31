import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateInvisSneakDps,
  fearAttackMultiplier,
  fearFromTargetPack,
  outgoingDreturnRisk,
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
      outgoingDreturnRisk(
        { damage_type: "physical", attack: 100, range: 120 },
        { dreturn: 30 },
        2,
      ),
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
});
