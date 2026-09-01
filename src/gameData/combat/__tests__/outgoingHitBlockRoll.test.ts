import { outgoingHitBlocked } from "../outgoingHitBlockRoll";

describe("outgoingHitBlocked", () => {
  const baseCtx = {
    evasionChance: 50,
    reflectionChance: 50,
    missChance: 50,
    avoidChance: 50,
    rng: () => 0.1,
  };

  it("blocks magical hits on reflection proc", () => {
    expect(outgoingHitBlocked(baseCtx, "magical")).toBe(true);
  });

  it("blocks physical hits on evasion proc", () => {
    expect(outgoingHitBlocked(baseCtx, "physical")).toBe(true);
  });

  it("skips reflection for physical damage", () => {
    expect(
      outgoingHitBlocked(
        { ...baseCtx, evasionChance: 0, missChance: 0, avoidChance: 0 },
        "physical",
      ),
    ).toBe(false);
  });

  it("skips evasion for magical damage", () => {
    expect(
      outgoingHitBlocked(
        { ...baseCtx, reflectionChance: 0, missChance: 0, avoidChance: 0 },
        "magical",
      ),
    ).toBe(false);
  });

  it("blocks on miss or avoidance for any damage type", () => {
    expect(
      outgoingHitBlocked(
        { ...baseCtx, reflectionChance: 0, evasionChance: 0, rng: () => 0.1 },
        "pure",
      ),
    ).toBe(true);
  });
});
