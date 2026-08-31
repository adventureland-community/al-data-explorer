import { readFileSync } from "fs";
import { join } from "path";

import {
  averageMerchantPreCapAttack,
  merchantCappedAttack,
  merchantGoldCostPerHit,
  merchantHitWithGold,
} from "../merchantCombat";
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

    const { avgPreCapAttack, goldSpentTotal } = averageMerchantPreCapAttack(
      500,
      2,
      10_000,
      30_000,
    );
    expect(goldSpentTotal).toBeGreaterThan(0);
    expect(avgPreCapAttack).toBeLessThanOrEqual(500);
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
