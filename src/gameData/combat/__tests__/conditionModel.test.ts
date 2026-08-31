import { burnTickDamage, burnTicksInDuration, burnTotalDamageFromProc } from "../conditionModel";
import { collectSplashHitStats, splashRadiusFromIntensity } from "../abilityProc";
import { damageMultiplier } from "../damageMultiplier";
import { estimateHitDamage } from "../estimateHitDamage";

describe("conditionModel burn", () => {
  it("tick damage is ceil(intensity/5)", () => {
    expect(burnTickDamage(100)).toBe(20);
    expect(burnTickDamage(101)).toBe(21);
  });

  it("full burn window has 23 ticks at 210ms interval", () => {
    expect(burnTicksInDuration(5000)).toBe(23);
  });

  it("burn total scales with hit damage", () => {
    const small = burnTotalDamageFromProc(50);
    const large = burnTotalDamageFromProc(200);
    expect(large).toBeGreaterThan(small);
    expect(small).toBe(burnTickDamage(50) * 23);
  });
});

describe("estimateHitDamage crit", () => {
  it("uses expected crit multiplier before mitigation semantics", () => {
    const source = {
      attack: 100,
      frequency: 1,
      damage_type: "physical" as const,
      crit: 50,
      critdamage: 100,
    };
    const target = { armor: 0, resistance: 0 };
    const { damage } = estimateHitDamage(source, target);
    // 50% crit at 3x → E[mult] = 1 + 0.5 * 2 = 2.0
    expect(damage).toBeCloseTo(200, 1);
  });
});

describe("splash mitigation", () => {
  it("scales splash with primary hit damage and defense-only mitigation", () => {
    const primaryHit = 800;
    const stats = collectSplashHitStats({ damage_type: "magical" }, { resistance: 100 }, [
      { key: "blast", label: "Blast", intensity: 40 },
    ], primaryHit);
    const mult = damageMultiplier(100);
    expect(stats[0].damagePerTarget).toBeCloseTo((primaryHit * mult * 40) / 100, 4);
  });

  it("splash factor is zero when primary hit is zero", () => {
    const stats = collectSplashHitStats({ damage_type: "magical" }, { resistance: 100 }, [
      { key: "blast", label: "Blast", intensity: 40 },
    ], 0);
    expect(stats[0].damagePerTarget).toBe(0);
  });

  it("splash radius matches server intensity / 3.6", () => {
    expect(splashRadiusFromIntensity(36)).toBeCloseTo(10, 5);
    expect(splashRadiusFromIntensity(72)).toBeCloseTo(20, 5);
    const stats = collectSplashHitStats({ damage_type: "physical" }, { armor: 0 }, [
      { key: "explosion", label: "Explosion", intensity: 36 },
    ], 100);
    expect(stats[0].radius).toBeCloseTo(10, 5);
  });
});
