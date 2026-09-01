import { readFileSync } from "fs";
import { join } from "path";

import {
  averageMerchantPreCapAttack,
  merchantCappedAttack,
  merchantGoldCostPerHit,
  merchantHitWithGold,
} from "../merchantCombat";
import { EXPECTED_MONSTER_GOLDSTEAL_PER_HIT, monsterGoldstealAmount } from "../monsterGoldsteal";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("merchant gold combat", () => {
  it("caps attack at gold / 2", () => {
    expect(merchantCappedAttack(1000, 100)).toBe(50);
    expect(merchantCappedAttack(40, 100)).toBe(40);
  });

  it("charges 2× pre-cap attack per hit", () => {
    expect(merchantGoldCostPerHit(500)).toBe(1000);
  });

  it("depletes gold over repeated hits", () => {
    const first = merchantHitWithGold(500, 10_000);
    expect(first.damage).toBe(500);
    expect(first.goldRemaining).toBe(9000);

    const { avgPreCapAttack, merchantGoldSpent } = averageMerchantPreCapAttack(
      500,
      2,
      10_000,
      30_000,
    );
    expect(merchantGoldSpent).toBeGreaterThan(0);
    expect(avgPreCapAttack).toBeLessThanOrEqual(500);
  });

  it("rolls 1–12 gold stolen per monster hit", () => {
    expect(monsterGoldstealAmount(() => 0)).toBe(1);
    expect(monsterGoldstealAmount(() => 0.999)).toBe(12);
    expect(EXPECTED_MONSTER_GOLDSTEAL_PER_HIT).toBe(6.5);
  });

  it("incoming goldsteal lowers average merchant attack", () => {
    const without = averageMerchantPreCapAttack(500, 2, 5000, 30_000);
    const withSteal = averageMerchantPreCapAttack(500, 2, 5000, 30_000, {
      monsterAttackFrequency: 0.5,
      monsterGoldsteal: true,
    });
    expect(withSteal.goldStolenTotal).toBeGreaterThan(0);
    expect(withSteal.avgPreCapAttack).toBeLessThan(without.avgPreCapAttack);
    expect(withSteal.merchantGoldSpent + withSteal.goldStolenTotal).toBeLessThanOrEqual(5000);
  });

  it("formulation goldsteal uses independent monster clock vs merchant swings", () => {
    const windowAligned = averageMerchantPreCapAttack(400, 0.5, 8000, 30_000, {
      monsterAttackFrequency: 0.5,
      monsterGoldsteal: true,
    });
    const mismatchedFreq = averageMerchantPreCapAttack(400, 2, 8000, 30_000, {
      monsterAttackFrequency: 0.5,
      monsterGoldsteal: true,
    });
    expect(windowAligned.goldStolenTotal).toBeGreaterThan(0);
    expect(mismatchedFreq.goldStolenTotal).toBeGreaterThan(0);
    expect(mismatchedFreq.avgPreCapAttack).not.toBe(windowAligned.avgPreCapAttack);
  });
});

describe("merchant damage_type from G mainhand", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("dartgun overrides class damage_type none → physical", () => {
    expect(G.classes.merchant.damage_type).toBe("none");
    expect(G.items.dartgun.damage_type).toBe("physical");
    const merchant = { className: "merchant", ...G.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    expect(stats.damage_type).toBe("physical");
  });
});
