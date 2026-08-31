import { readFileSync } from "fs";
import { join } from "path";

import { estimateHitDamage, estimateTotalDps, pureFirstAttackDamage, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel, monsterToCombatEntity } from "../resolveCombatStats";

describe("pure first_attack damage", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("ignores incdmgamp on target", () => {
    const cursed = { ...ent, incdmgamp: 50 };
    const pure = estimateHitDamage(
      { attack: 2000, frequency: 0, damage_type: "pure" },
      cursed,
    );
    const magical = estimateHitDamage(
      { attack: 2000, frequency: 0, damage_type: "magical" },
      cursed,
    );
    expect(pure.damage).toBe(2000);
    expect(magical.damage).toBeGreaterThan(pure.damage);
  });

  it("bypasses invincible (server resets to first_attack after invincible check)", () => {
    const invincible = { ...ent, invincible: true };
    const pure = estimateHitDamage(
      { attack: 2000, frequency: 0, damage_type: "pure" },
      invincible,
    );
    const magical = estimateHitDamage(
      { attack: 2000, frequency: 0, damage_type: "magical" },
      invincible,
    );
    expect(pure.damage).toBe(2000);
    expect(magical.damage).toBe(0);
  });

  it("pureFirstAttackDamage rounds up base attack", () => {
    expect(pureFirstAttackDamage(1999.2, ent, {})).toBe(2000);
  });
});

describe("paladin purify on invincible target", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const paladin = { className: "paladin", ...G.classes.paladin };
  const gear = { mainhand: matrixItemAtLevel("mace", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: paladin,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("still deals pure skill DPS when target is invincible", () => {
    const bd = estimateTotalDps(stats, { ...ent, invincible: true }, G, gear, {
      classKey: "paladin",
      playerLevel: 80,
      useSkillRotation: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.hitDamage).toBe(0);
    expect(bd.abilityLines?.some((l) => l.key === "skill:purify" && l.dps > 0)).toBe(true);
    expect(bd.totalDps).toBeGreaterThan(0);
  });
});
