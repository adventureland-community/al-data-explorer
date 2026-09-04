import {
  expectedOutgoingReflectionSelfDamage,
  reflectionSelfDamageMitigationMult,
  rollOutgoingReflectionSelfDamage,
} from "../reflectionSelfDamage";
import { damageMultiplier } from "../damageMultiplier";

describe("reflectionSelfDamage", () => {
  it("mitigation uses player resistance − monster rp − player rp", () => {
    const mit = reflectionSelfDamageMitigationMult(
      { resistance: 200, rpiercing: 40 },
      { rpiercing: 20 },
    );
    expect(mit).toBe(damageMultiplier(200 - 20 - 40));
  });

  it("expected self-damage is below raw commence when player has resistance", () => {
    const commence = 500;
    const rawish = expectedOutgoingReflectionSelfDamage(
      commence,
      { resistance: 0, rpiercing: 0 },
      { rpiercing: 0 },
    );
    const mitigated = expectedOutgoingReflectionSelfDamage(
      commence,
      { resistance: 400, rpiercing: 0 },
      { rpiercing: 0 },
    );
    expect(mitigated).toBeLessThan(rawish);
    expect(rawish).toBeGreaterThan(commence * 0.9);
  });

  it("roll applies rewrite then second complete_attack variance", () => {
    let n = 0;
    const rng = () => {
      n += 1;
      // rewrite mid (0.5 → 1.0), then avoid miss, then complete variance mid
      if (n === 1) return 0.5;
      return 0.5;
    };
    const dmg = rollOutgoingReflectionSelfDamage(
      100,
      rng,
      { resistance: 0, rpiercing: 0 },
      { rpiercing: 0 },
    );
    // rewrite ceil(100*1)=100; complete ceil(100*1)=100
    expect(dmg).toBe(100);
  });
});
