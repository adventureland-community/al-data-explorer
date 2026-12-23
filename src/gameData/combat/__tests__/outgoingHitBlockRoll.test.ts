import {
  landedMultiTargetSkillHits,
  resolveMultiTargetSkillHits,
  rollAvoidanceLanded,
  rollOutgoingHitOutcome,
  rollReflectionSelfDamage,
} from "../outgoingHitBlockRoll";

describe("rollOutgoingHitOutcome (blocking gates)", () => {
  const baseCtx = {
    evasionChance: 50,
    reflectionChance: 50,
    missChance: 50,
    avoidChance: 50,
    rng: () => 0.1,
  };

  it("blocks magical hits on reflection proc", () => {
    expect(!rollOutgoingHitOutcome(baseCtx, "magical").landed).toBe(true);
  });

  it("blocks physical hits on evasion proc", () => {
    expect(!rollOutgoingHitOutcome(baseCtx, "physical").landed).toBe(true);
  });

  it("skips reflection for physical damage", () => {
    expect(
      !rollOutgoingHitOutcome(
        { ...baseCtx, evasionChance: 0, missChance: 0, avoidChance: 0 },
        "physical",
      ).landed,
    ).toBe(false);
  });

  it("skips evasion for magical damage", () => {
    expect(
      !rollOutgoingHitOutcome(
        { ...baseCtx, reflectionChance: 0, missChance: 0, avoidChance: 0 },
        "magical",
      ).landed,
    ).toBe(false);
  });

  it("blocks on miss or avoidance for any damage type", () => {
    expect(
      !rollOutgoingHitOutcome(
        { ...baseCtx, reflectionChance: 0, evasionChance: 0, rng: () => 0.1 },
        "pure",
      ).landed,
    ).toBe(true);
  });
});

describe("rollOutgoingHitOutcome", () => {
  it("returns reflection self-damage when magical reflection procs", () => {
    const outcome = rollOutgoingHitOutcome(
      {
        reflectionChance: 100,
        evasionChance: 0,
        missChance: 0,
        avoidChance: 0,
        rng: () => 0.5,
      },
      "magical",
      100,
    );
    expect(outcome.landed).toBe(false);
    expect(outcome.reflectionSelfDamage).toBeGreaterThan(0);
  });

  it("applies second complete_attack mitigation when reflectionSelf is set", () => {
    const outcome = rollOutgoingHitOutcome(
      {
        reflectionChance: 100,
        evasionChance: 0,
        missChance: 0,
        avoidChance: 0,
        rng: () => 0.5,
        reflectionSelf: {
          player: { resistance: 400, rpiercing: 0 },
          monster: { rpiercing: 0 },
        },
      },
      "magical",
      200,
    );
    expect(outcome.landed).toBe(false);
    const rewriteOnly = rollReflectionSelfDamage(200, () => 0.5);
    expect(outcome.reflectionSelfDamage).toBeLessThan(rewriteOnly);
  });

  it("lands without reflection self-damage when reflection misses", () => {
    const outcome = rollOutgoingHitOutcome(
      {
        reflectionChance: 0,
        evasionChance: 0,
        missChance: 0,
        avoidChance: 0,
        rng: () => 0.5,
      },
      "magical",
      100,
    );
    expect(outcome).toStrictEqual({ landed: true, reflectionSelfDamage: 0 });
  });
});

describe("rollReflectionSelfDamage", () => {
  it("matches server variance band ceil(attack × (0.9..1.1))", () => {
    expect(rollReflectionSelfDamage(100, () => 0)).toBe(90);
    expect(rollReflectionSelfDamage(100, () => 1)).toBe(111);
  });
});

describe("landedMultiTargetSkillHits", () => {
  it("rolls hit gates independently per target", () => {
    let roll = 0;
    const ctx = {
      reflectionChance: 50,
      evasionChance: 0,
      missChance: 0,
      avoidChance: 0,
      rng: () => {
        roll += 1;
        return roll === 1 ? 0.1 : 0.9;
      },
    };
    expect(landedMultiTargetSkillHits(ctx, "magical", 2)).toBe(1);
  });
});

describe("resolveMultiTargetSkillHits", () => {
  it("accumulates reflection self-damage across targets", () => {
    let roll = 0;
    const ctx = {
      reflectionChance: 100,
      evasionChance: 0,
      missChance: 0,
      avoidChance: 0,
      rng: () => {
        roll += 1;
        return 0.5;
      },
    };
    const outcome = resolveMultiTargetSkillHits(ctx, "magical", 2, 100);
    expect(outcome.landedHits).toBe(0);
    expect(outcome.reflectionSelfDamageTotal).toBeGreaterThan(0);
    expect(roll).toBeGreaterThan(0);
  });
});

describe("rollAvoidanceLanded", () => {
  it("blocks when avoidance procs", () => {
    expect(rollAvoidanceLanded({ avoidChance: 50, rng: () => 0.1 })).toBe(false);
    expect(rollAvoidanceLanded({ avoidChance: 50, rng: () => 0.9 })).toBe(true);
  });
});

describe("rollAvoidanceLanded (splash secondary gate)", () => {
  it("only rolls avoidance (not evasion or reflection)", () => {
    expect(
      rollAvoidanceLanded({
        avoidChance: 0,
        rng: () => 0,
      }),
    ).toBe(true);
  });

  it("blocks when avoidance procs", () => {
    expect(
      rollAvoidanceLanded({
        avoidChance: 50,
        rng: () => 0.1,
      }),
    ).toBe(false);
    expect(
      rollAvoidanceLanded({
        avoidChance: 50,
        rng: () => 0.9,
      }),
    ).toBe(true);
  });
});
