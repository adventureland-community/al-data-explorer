import { collectSplashHitStats } from "../abilityProc";
import {
  allocateSplashLines,
  expectedSplashDps,
  rollSplashSecondariesDamage,
  splashSecondaryAvoidFactor,
} from "../splashSecondary";

describe("splashSecondary", () => {
  it("expectedSplashDps applies avoidance factor per secondary", () => {
    const avoidFactor = splashSecondaryAvoidFactor({ avoidance: 40 });
    expect(
      expectedSplashDps({
        freq: 2,
        splashTargetCount: 3,
        perPrimarySplashTotal: 10,
        avoidFactor,
      }),
    ).toBeCloseTo(2 * 3 * 10 * avoidFactor, 5);
  });

  it("rollSplashSecondariesDamage rolls avoidance per target", () => {
    let roll = 0;
    const allLand = rollSplashSecondariesDamage({
      primaryHit: 100,
      splashFactorPerPrimaryHit: 0.5,
      splashTargetCount: 4,
      ctx: {
        avoidChance: 50,
        rng: () => {
          roll += 1;
          return 0.9;
        },
      },
    });
    expect(allLand).toBeCloseTo(200, 5);

    roll = 0;
    const noneLand = rollSplashSecondariesDamage({
      primaryHit: 100,
      splashFactorPerPrimaryHit: 0.5,
      splashTargetCount: 4,
      ctx: {
        avoidChance: 50,
        rng: () => {
          roll += 1;
          return 0.1;
        },
      },
    });
    expect(noneLand).toBe(0);
  });

  it("allocateSplashLines sums to measured splash DPS", () => {
    const stats = collectSplashHitStats(
      { damage_type: "magical" },
      { armor: 0, resistance: 50 },
      [{ key: "blast-a", label: "Blast A", intensity: 40 }],
      200,
    );
    const lines = allocateSplashLines(48, stats, " · test");
    expect(lines.reduce((sum, line) => sum + line.dps, 0)).toBeCloseTo(48, 5);
    expect(lines[0]?.detail).toContain("measured splash");
  });
});
