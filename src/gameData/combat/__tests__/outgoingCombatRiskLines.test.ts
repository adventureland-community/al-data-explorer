import { buildOutgoingCombatRiskLines } from "../outgoingCombatRiskLines";
import { expectedOutgoingReflectionSelfDamage } from "../reflectionSelfDamage";

describe("buildOutgoingCombatRiskLines", () => {
  it("includes dreturn for physical melee vs dreturn target", () => {
    const lines = buildOutgoingCombatRiskLines(
      { damage_type: "physical", attack: 100, range: 18 },
      { dreturn: 30 },
      {
        hitDamageBeforeReflection: 80,
        attackBeforeMitigation: 100,
        hitFrequency: 2,
      },
    );
    expect(lines.some((l) => l.key === "dreturn")).toBe(true);
    expect(lines.find((l) => l.key === "dreturn")?.perSecond).toBe(Math.ceil(30) * 2);
  });

  it("includes reflection for magical vs reflective target", () => {
    const source = {
      damage_type: "magical" as const,
      attack: 200,
      range: 120,
      resistance: 0,
      rpiercing: 0,
    };
    const target = { reflection: 30, rpiercing: 0 };
    const lines = buildOutgoingCombatRiskLines(source, target, {
      hitDamageBeforeReflection: 150,
      attackBeforeMitigation: 200,
      hitFrequency: 1.5,
    });
    const selfHit = expectedOutgoingReflectionSelfDamage(200, source, target);
    expect(lines.some((l) => l.key === "reflection")).toBe(true);
    expect(lines.find((l) => l.key === "reflection")?.perSecond).toBeCloseTo(
      selfHit * 1.5 * 0.3,
      5,
    );
  });

  it("returns empty for incompatible matchups", () => {
    expect(
      buildOutgoingCombatRiskLines(
        { damage_type: "magical", attack: 100, range: 120 },
        { dreturn: 50 },
        {
          hitDamageBeforeReflection: 80,
          attackBeforeMitigation: 100,
          hitFrequency: 2,
        },
      ),
    ).toStrictEqual([]);
  });

  it("does not scale auto dreturn risk with splashTargetCount (server first=false on splash)", () => {
    const solo = buildOutgoingCombatRiskLines(
      { damage_type: "physical", attack: 200, range: 18 },
      { dreturn: 30 },
      {
        hitDamageBeforeReflection: 150,
        attackBeforeMitigation: 200,
        hitFrequency: 2,
        autoHitFrequency: 2,
        splashTargetCount: 0,
      },
    );
    const mob = buildOutgoingCombatRiskLines(
      { damage_type: "physical", attack: 200, range: 18 },
      { dreturn: 30 },
      {
        hitDamageBeforeReflection: 150,
        attackBeforeMitigation: 200,
        hitFrequency: 2,
        autoHitFrequency: 2,
        splashTargetCount: 3,
      },
    );
    expect(mob.find((l) => l.key === "dreturn")?.perSecond).toBe(
      solo.find((l) => l.key === "dreturn")?.perSecond,
    );
  });
});
