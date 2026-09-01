import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
  targetIsInvincible,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("target invincible condition", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const mage = { className: "mage", ...G.classes.mage };
  const gear = { mainhand: matrixItemAtLevel("froststaff", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: mage,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntityFromG(G, G.monsters.ent);

  it("zeros auto-attack DPS when target is invincible", () => {
    const normal = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      playerLevel: 80,
    });
    const invincible = estimateTotalDps(stats, { ...ent, invincible: true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
    });
    expect(normal.totalDps).toBeGreaterThan(0);
    expect(invincible.totalDps).toBe(0);
    expect(invincible.hitDamage).toBe(0);
    expect(invincible.debuffLines?.some((l) => l.key === "invincible")).toBe(true);
  });

  it("pure mana burst still deals skill DPS on invincible target", () => {
    const invincible = estimateTotalDps(stats, { ...ent, invincible: true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      useSkillRotation: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(invincible.hitDamage).toBe(0);
    expect(invincible.autoAttackDps).toBe(0);
    expect(invincible.abilityLines?.some((l) => l.key === "skill:burst" && l.dps > 0)).toBe(true);
    expect(invincible.totalDps).toBeGreaterThan(0);
  });

  it("invincible overrides 1hp damage floor", () => {
    const oneHp = estimateTotalDps(stats, { ...ent, "1hp": true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
    });
    const invincibleOneHp = estimateTotalDps(
      stats,
      { ...ent, "1hp": true, invincible: true },
      G,
      gear,
      { classKey: "mage", playerLevel: 80 },
    );
    expect(oneHp.hitDamage).toBeGreaterThan(0);
    expect(invincibleOneHp.hitDamage).toBe(0);
    expect(invincibleOneHp.totalDps).toBe(0);
  });

  it("monster spawn s.invincible sets invincible flag", () => {
    const spawned = monsterToCombatEntityFromG(G, {
      ...G.monsters.ent,
      s: { invincible: true },
    });
    expect(targetIsInvincible(spawned)).toBe(true);
  });

  it("event sim zeros auto DPS vs invincible target", () => {
    const normal = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      mode: "event",
      durationMs: 5000,
      rng: () => 0.5,
    });
    const invincible = estimateTotalDps(stats, { ...ent, invincible: true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      mode: "event",
      durationMs: 5000,
      rng: () => 0.5,
    });
    expect(normal.totalDps).toBeGreaterThan(0);
    expect(invincible.totalDps).toBe(0);
    expect(invincible.hitDamage).toBe(0);
    expect(invincible.debuffLines?.some((l) => l.key === "invincible")).toBe(true);
  });

  it("event sim keeps pure burst DPS vs invincible target", () => {
    const invincible = estimateTotalDps(stats, { ...ent, invincible: true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      mode: "event",
      durationMs: 60_000,
      useSkillRotation: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0,
    });
    expect(invincible.hitDamage).toBe(0);
    expect(invincible.autoAttackDps).toBe(0);
    expect(invincible.abilityLines?.some((l) => l.key === "skill:burst" && l.dps > 0)).toBe(true);
    expect(invincible.totalDps).toBeGreaterThan(0);
  });
});
