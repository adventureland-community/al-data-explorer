import { readFileSync } from "fs";
import { join } from "path";

import {
  collectUnsimulatedOnHitEffects,
  estimateTotalDps,
  expectedMpDeltaFromConsume,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  restoreMpProcChance,
  restoreMpUpliftPerConsume,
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

  it("marks humanoid on vampire monsters from G", () => {
    expect(monsterToCombatEntity(G.monsters.fvampire).humanoid).toBe(true);
    expect(monsterToCombatEntity(G.monsters.ent).humanoid).toBeUndefined();
  });
});
