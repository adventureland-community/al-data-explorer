import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  serverSkillDef,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

/** design/monsters.js bee_worker ability (not in public/data.json). */
const BEE_STING_ABILITY = {
  bee_sting: {
    cooldown: 2500,
    range: 40,
    self_damage_percent: 0.05,
    self_damage_chance: 0.35,
  },
};

describe("bee_sting monster ability", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const bee = monsterToCombatEntity(G.monsters.bee);
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("server override supplies G.skills.bee_sting damage", () => {
    expect(G.skills.bee_sting).toBeUndefined();
    expect(serverSkillDef("bee_sting")?.damage).toBe(150);
  });

  it("adds incoming ability DPS and poisoned debuff line", () => {
    const plain = estimateIncomingDps(bee, stats);
    const withSting = estimateIncomingDps(bee, stats, {
      G,
      abilities: BEE_STING_ABILITY,
    });
    expect(withSting.totalDps).toBeGreaterThan(plain.totalDps);
    expect(withSting.abilityLines?.some((l) => l.key === "mability:bee_sting")).toBe(true);
    expect(withSting.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
  });

  it("poisoned from bee_sting slows player outgoing DPS", () => {
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsBee = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: BEE_STING_ABILITY,
    });
    expect(vsBee.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    // 5000ms poison / 2500ms sting cd → ~90% freq from G.conditions.poisoned.frequencym
    expect(vsBee.totalDps / vsEnt.totalDps).toBeCloseTo(0.9, 1);
  });
});
