import {
  avoidanceHitFactor,
  averageRogueStackBonus,
  incDmgAmpMult,
  missHitFactor,
  rogueStackMaxFromG,
} from "../hitModifiers";
import { estimateHitDamage } from "../estimateHitDamage";
import type { CombatEntity } from "../types";
import { readFileSync } from "fs";
import { join } from "path";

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
    expect(damage).toBeCloseTo(100 * 0.8 * 0.9);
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
});
