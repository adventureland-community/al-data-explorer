import { readFileSync } from "fs";
import { join } from "path";

import { damageMultiplier, mitigationMultiplier } from "../damageMultiplier";
import { estimateHitDamage } from "../estimateHitDamage";
import { burstCastsInDuration, potionMpOverMs } from "../mpPoolModel";
import {
  estimateTotalDps,
  monsterToCombatEntity,
  resolveBestAutoSwing,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("1hp targets", () => {
  it("collapses hit damage to 1 (expected 1+critChance with crit)", () => {
    const source = { attack: 5000, frequency: 1, damage_type: "physical" as const, crit: 50 };
    const plain = estimateHitDamage(source, { armor: 0 });
    expect(plain.damage).toBeGreaterThan(1);
    const oneHp = estimateHitDamage(source, { armor: 9999, "1hp": true });
    expect(oneHp.damage).toBeCloseTo(1.5, 5);
  });

  it("pinkgoo total DPS uses ~1 damage per hit", () => {
    const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const G = data;
    const pinkgoo = monsterToCombatEntity(data.monsters.pinkgoo);
    expect(pinkgoo["1hp"]).toBe(true);
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, pinkgoo, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
    });
    expect(bd.hitDamage).toBeLessThanOrEqual(2);
  });
});

describe("piercingshot AP math", () => {
  it("subtracts skill AP once (not doubled via 2×pierce)", () => {
    const armor = 600;
    const playerPierce = 50;
    // Server: armor - pierce - (500 + pierce) = armor - 500 - 2*pierce
    const expected = damageMultiplier(armor - 500 - 2 * playerPierce);
    const got = mitigationMultiplier(
      { damage_type: "physical", apiercing: playerPierce },
      { armor },
      { extraPiercing: 500 },
    );
    expect(got).toBeCloseTo(expected, 10);
    // Double-counting skill AP as player pierce overstates mitigation (higher mult).
    const wrongDoubleSkill = mitigationMultiplier(
      { damage_type: "physical", apiercing: playerPierce + 500 },
      { armor },
    );
    expect(wrongDoubleSkill).toBeGreaterThan(got);
  });

  it("ranger piercingshot still preferred on armored targets", () => {
    const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const G = data;
    const ranger = { className: "ranger", ...data.classes.ranger };
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const armored = { armor: 800, resistance: 0, damage_type: "physical" as const };
    const swing = resolveBestAutoSwing(stats, armored, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
    });
    expect(swing.skillKey).toBe("piercingshot");
  });
});

describe("MP potion sustain", () => {
  it("counts +100 MP every 4s", () => {
    expect(potionMpOverMs(12_000)).toBeCloseTo(300, 5);
  });

  it("enables more burst casts without manasteal", () => {
    const without = burstCastsInDuration({
      maxMp: 2000,
      cooldownMs: 6000,
      durationMs: 30_000,
      hitDamage: 100,
      frequency: 1,
    });
    const withPots = burstCastsInDuration({
      maxMp: 2000,
      cooldownMs: 6000,
      durationMs: 30_000,
      hitDamage: 100,
      frequency: 1,
      assumeMpPotions: true,
    });
    expect(without).toBe(1);
    expect(withPots).toBeGreaterThan(without);
  });
});
