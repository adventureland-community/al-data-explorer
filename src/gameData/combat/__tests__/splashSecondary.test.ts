import { collectSplashHitStats } from "../abilityProc";
import {
  allocateSplashLines,
  expectedSplashDps,
  expectedSplashDpsPerTargets,
  rollSplashFromProcHits,
  rollSplashSecondariesDamage,
  rollSplashSecondariesDamagePerTarget,
  splashFactorPerPrimaryHitForTarget,
  splashSecondaryAvoidFactor,
  splashSecondaryHitDamage,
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
    const allLand = rollSplashSecondariesDamage({
      primaryHit: 100,
      splashFactorPerPrimaryHit: 0.5,
      splashTargetCount: 4,
      ctx: {
        avoidChance: 50,
        rng: () => 0.9,
      },
    });
    expect(allLand).toBeCloseTo(200, 5);

    const noneLand = rollSplashSecondariesDamage({
      primaryHit: 100,
      splashFactorPerPrimaryHit: 0.5,
      splashTargetCount: 4,
      ctx: {
        avoidChance: 50,
        rng: () => 0.1,
      },
    });
    expect(noneLand).toBe(0);
  });

  it("expectedSplashDpsPerTargets uses each target defense", () => {
    const soft = { armor: 0, resistance: 0 };
    const tough = { armor: 200, resistance: 0 };
    const intensities = [{ key: "explosion-a", label: "Explosion", intensity: 36 }];
    const softFactor = splashFactorPerPrimaryHitForTarget(
      { damage_type: "physical" },
      soft,
      intensities,
    );
    const toughFactor = splashFactorPerPrimaryHitForTarget(
      { damage_type: "physical" },
      tough,
      intensities,
    );
    expect(toughFactor).toBeLessThan(softFactor);
    const mixed = expectedSplashDpsPerTargets({
      freq: 2,
      primaryHit: 100,
      factorsPerTarget: [softFactor, toughFactor],
      targets: [soft, tough],
    });
    const uniform = expectedSplashDps({
      freq: 2,
      splashTargetCount: 2,
      perPrimarySplashTotal: 100 * softFactor,
      avoidFactor: 1,
    });
    expect(mixed).toBeLessThan(uniform);
  });

  it("rollSplashSecondariesDamagePerTarget applies per-target factors", () => {
    const total = rollSplashSecondariesDamagePerTarget({
      primaryHit: 100,
      factorsPerTarget: [0.5, 0.25],
      ctx: {
        avoidChances: [0, 0],
        oneHpPerTarget: [false, false],
        rng: () => 0.9,
      },
    });
    expect(total).toBeCloseTo(75, 5);
  });

  it("splashSecondaryHitDamage ceils o_attack * factor like complete_attack", () => {
    expect(splashSecondaryHitDamage(101, 0.5)).toBe(51);
    expect(splashSecondaryHitDamage(100, 0.5)).toBe(50);
    expect(splashSecondaryHitDamage(100, 0.5, true)).toBe(1);
    expect(splashSecondaryHitDamage(0, 0.5)).toBe(0);
  });

  it("expectedSplashDpsPerTargets ceils and 1hp secondaries deal 1", () => {
    expect(
      expectedSplashDpsPerTargets({
        freq: 2,
        primaryHit: 101,
        factorsPerTarget: [0.5, 0.5],
        targets: [
          { armor: 0, resistance: 0 },
          { armor: 0, resistance: 0 },
        ],
      }),
    ).toBe(2 * 51 * 2);
    expect(
      expectedSplashDpsPerTargets({
        freq: 1,
        primaryHit: 200,
        factorsPerTarget: [0.5],
        targets: [{ armor: 0, resistance: 0, "1hp": true }],
      }),
    ).toBe(1);
  });

  it("rollSplashFromProcHits rolls splash once per landed primary", () => {
    const once = rollSplashFromProcHits({
      primaryHitPerTarget: 101,
      landedHits: 1,
      factorsPerTarget: [0.5],
      ctx: { avoidChances: [0], oneHpPerTarget: [false], rng: () => 0.9 },
    });
    const four = rollSplashFromProcHits({
      primaryHitPerTarget: 101,
      landedHits: 4,
      factorsPerTarget: [0.5],
      ctx: { avoidChances: [0], oneHpPerTarget: [false], rng: () => 0.9 },
    });
    expect(once.total).toBe(51);
    expect(four.total).toBe(204);
    expect(once.secondaryDamages).toHaveLength(1);
    expect(four.secondaryDamages).toHaveLength(4);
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
