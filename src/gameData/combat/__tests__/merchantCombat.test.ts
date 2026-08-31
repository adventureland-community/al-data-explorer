import {
  averageMerchantPreCapAttack,
  merchantCappedAttack,
  merchantGoldCostPerHit,
  merchantHitWithGold,
} from "../merchantCombat";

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
