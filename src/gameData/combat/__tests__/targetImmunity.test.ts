import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateTotalDps,
  hostileSkillBlockedByImmunity,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("monster immune target", () => {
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
  const xmagex = monsterToCombatEntityFromG(G, G.monsters.xmagex);

  it("xmagex has immune flag from G", () => {
    expect(G.monsters.xmagex.immune).toBe(true);
    expect(xmagex.immune).toBe(true);
  });

  it("blocks hostile skills without pierces_immunity", () => {
    expect(hostileSkillBlockedByImmunity(G, "fireball", xmagex)).toBe(true);
    expect(hostileSkillBlockedByImmunity(G, "attack", xmagex)).toBe(false);
  });

  it("mage rotation vs immune target is mostly auto-attacks", () => {
    const withSkills = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      useSkillRotation: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const immuneOnlyAutos = estimateTotalDps(stats, { ...ent, immune: true }, G, gear, {
      classKey: "mage",
      playerLevel: 80,
      useSkillRotation: true,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(immuneOnlyAutos.debuffLines?.some((l) => l.key === "immune")).toBe(true);
    expect(immuneOnlyAutos.abilityLines?.some((l) => l.key === "skill:fireball")).toBeFalsy();
    expect(immuneOnlyAutos.abilityLines?.some((l) => l.key === "skill:cburst")).toBeFalsy();
    const hostileSkillLineDps = (lines: typeof withSkills.abilityLines) =>
      (lines ?? [])
        .filter((l) => {
          if (!l.key.startsWith("skill:")) return false;
          const skillKey = l.key.slice("skill:".length);
          return Boolean(G.skills[skillKey]?.hostile);
        })
        .reduce((sum, l) => sum + l.dps, 0);
    expect(hostileSkillLineDps(withSkills.abilityLines)).toBeGreaterThan(0);
    expect(hostileSkillLineDps(immuneOnlyAutos.abilityLines)).toBe(0);
    expect(immuneOnlyAutos.abilityLines?.some((l) => l.key === "skill:energize")).toBe(true);
    // Energize (and other non-hostile buffs) may appear as ability lines; autos still dominate.
    expect(immuneOnlyAutos.autoAttackDps / immuneOnlyAutos.totalDps).toBeGreaterThan(0.7);
  });
});
