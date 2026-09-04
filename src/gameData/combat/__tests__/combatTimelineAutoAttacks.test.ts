import { processDueTimelineAutoAttacks } from "../combatTimelineAutoAttacks";
import { applyTimelineAura } from "../combatTimelineEvents";
import { splashSecondaryHitDamage } from "../splashSecondary";
import { baseTimelineTickState, makeTimelineTickContext } from "../testing/makeTimelineTickContext";
import { applyWovenProc } from "../wovenStackEventSim";

describe("processDueTimelineAutoAttacks", () => {
  it("skips damage when evasion roll succeeds", () => {
    let roll = 0;
    const ctx = makeTimelineTickContext({
      evasionChance: 50,
      rng: () => {
        roll += 1;
        // roll 1: variance, roll 2: evasion proc
        return roll === 2 ? 0.1 : 0.9;
      },
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(0);
    expect(tickState.autoDamage).toBe(0);
    expect(tickState.nextAttackAt).toBeGreaterThan(0);
  });

  it("lands hit when evasion roll fails", () => {
    let roll = 0;
    const ctx = makeTimelineTickContext({
      evasionChance: 50,
      rng: () => {
        roll += 1;
        return roll === 2 ? 0.9 : 0.5;
      },
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBeGreaterThan(0);
  });

  it("skips damage on magical reflection proc", () => {
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 10, damage_type: "magical" },
      reflectionChance: 100,
      rng: () => 0.1,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(0);
    expect(tickState.autoDamage).toBe(0);
    expect(tickState.reflectionSelfDamageTotal).toBeGreaterThan(0);
  });

  it("scales reflection self-damage by live selfBuffOutputMultAt", () => {
    const plain = makeTimelineTickContext({
      source: { attack: 100, frequency: 10, damage_type: "magical", range: 50 },
      attackBeforeMitigationBase: 200,
      reflectionChance: 100,
      selfBuffOutputMultAt: () => 1,
      rng: () => 0.5,
    });
    const boosted = makeTimelineTickContext({
      source: { attack: 100, frequency: 10, damage_type: "magical", range: 50 },
      attackBeforeMitigationBase: 200,
      reflectionChance: 100,
      selfBuffOutputMultAt: () => 1.625,
      rng: () => 0.5,
    });
    const plainTick = baseTimelineTickState();
    const boostedTick = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, plainTick, plain);
    processDueTimelineAutoAttacks(0, boostedTick, boosted);
    expect(boostedTick.reflectionSelfDamageTotal).toBeGreaterThan(
      plainTick.reflectionSelfDamageTotal,
    );
    expect(boostedTick.reflectionSelfDamageTotal / plainTick.reflectionSelfDamageTotal).toBeCloseTo(
      1.625,
      1,
    );
  });

  it("scales dreturn self-damage by live selfBuffOutputMultAt", () => {
    const plain = makeTimelineTickContext({
      source: { attack: 100, frequency: 10, damage_type: "physical", range: 32 },
      target: { armor: 0, resistance: 0, hp: 10_000, dreturn: 50 },
      attackBeforeMitigationBase: 200,
      selfBuffOutputMultAt: () => 1,
      rng: () => 0.95,
    });
    const boosted = makeTimelineTickContext({
      source: { attack: 100, frequency: 10, damage_type: "physical", range: 32 },
      target: { armor: 0, resistance: 0, hp: 10_000, dreturn: 50 },
      attackBeforeMitigationBase: 200,
      selfBuffOutputMultAt: () => 1.5,
      rng: () => 0.95,
    });
    const plainTick = baseTimelineTickState({ playerHpRemaining: 5000, playerHpMax: 5000 });
    const boostedTick = baseTimelineTickState({ playerHpRemaining: 5000, playerHpMax: 5000 });
    processDueTimelineAutoAttacks(0, plainTick, plain);
    processDueTimelineAutoAttacks(0, boostedTick, boosted);
    expect(plainTick.dreturnSelfDamageTotal).toBeGreaterThan(0);
    expect(boostedTick.dreturnSelfDamageTotal).toBe(
      Math.ceil(plainTick.dreturnSelfDamageTotal * 1.5),
    );
  });

  it("scales merchant hits by remaining gold", () => {
    const ctx = makeTimelineTickContext({
      merchantPreCapAttack: 1000,
      scaledBaseHit: 1000,
      rng: () => 0.95,
    });
    const tickState = baseTimelineTickState({ goldRemaining: 100 });
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBeLessThan(1000);
    expect(tickState.goldSpentTotal).toBeGreaterThan(0);
  });

  it("zeros hit damage vs invincible target", () => {
    const ctx = makeTimelineTickContext({
      target: { armor: 0, resistance: 0, hp: 10_000, invincible: true },
      rng: () => 0.95,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBe(0);
  });

  it("skips splash damage when primary hit is zeroed (invincible)", () => {
    const ctx = makeTimelineTickContext({
      target: { armor: 0, resistance: 0, hp: 10_000, invincible: true },
      splashTargetCount: 2,
      splashFactorPerPrimaryHit: 0.2,
      rng: () => 0.95,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.splashDamage).toBe(0);
  });

  it("applies dynamic mobbing combo mult on auto hits", () => {
    const ctx = makeTimelineTickContext({
      dynamicMobbingCombo: true,
      baseAutoHit: 100,
      scaledBaseHit: 100,
      source: { attack: 200, frequency: 10, damage_type: "physical" },
      rng: () => 0.95,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBeGreaterThan(100);
    expect(tickState.mobbingComboProcCount).toBe(1);
  });

  it("applies warp_on_hit downtime on surviving auto hits", () => {
    const ctx = makeTimelineTickContext({
      warpOnHitChance: 1,
      rng: () => 0,
    });
    const tickState = baseTimelineTickState({ remainingHp: 50_000 });
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.warpOnHitCount).toBe(1);
    expect(tickState.warpOnHitDowntimeMs).toBeGreaterThan(0);
  });

  it("lengthens warp_on_hit chase while tangled aura is open", () => {
    const plainCtx = makeTimelineTickContext({
      warpOnHitChance: 1,
      options: { targetMonsterKey: "harpy" },
      rng: () => 0,
    });
    const plainState = baseTimelineTickState({ remainingHp: 50_000 });
    processDueTimelineAutoAttacks(0, plainState, plainCtx);

    const tangledCtx = makeTimelineTickContext({
      warpOnHitChance: 1,
      options: { targetMonsterKey: "harpy" },
      rng: () => 0,
    });
    const tangledState = baseTimelineTickState({ remainingHp: 50_000 });
    applyTimelineAura(tangledState.timelineAuras, "tangled", "Tangled", "target", 0, 5000);
    processDueTimelineAutoAttacks(0, tangledState, tangledCtx);

    expect(plainState.warpOnHitCount).toBe(1);
    expect(tangledState.warpOnHitCount).toBe(1);
    expect(tangledState.warpOnHitDowntimeMs).toBeGreaterThan(plainState.warpOnHitDowntimeMs);
  });

  it("lengthens warp_on_hit chase with live woven stacks", () => {
    const plainCtx = makeTimelineTickContext({
      warpOnHitChance: 1,
      options: { targetMonsterKey: "harpy" },
      rng: () => 0,
    });
    const plainState = baseTimelineTickState({ remainingHp: 50_000 });
    processDueTimelineAutoAttacks(0, plainState, plainCtx);

    const wovenCtx = makeTimelineTickContext({
      warpOnHitChance: 1,
      options: { targetMonsterKey: "harpy" },
      rng: () => 0,
    });
    const wovenState = baseTimelineTickState({ remainingHp: 50_000 });
    applyWovenProc(wovenCtx.G, wovenState.targetWoven, 0, undefined, true);
    for (let i = 0; i < 9; i += 1) {
      applyWovenProc(wovenCtx.G, wovenState.targetWoven, 0, undefined, true);
    }
    processDueTimelineAutoAttacks(0, wovenState, wovenCtx);

    expect(plainState.warpOnHitCount).toBe(1);
    expect(wovenState.warpOnHitCount).toBe(1);
    expect(wovenState.warpOnHitDowntimeMs).toBeGreaterThan(plainState.warpOnHitDowntimeMs);
  });

  it("skips warp_on_hit when monster is disabled (server is_disabled)", () => {
    const ctx = makeTimelineTickContext({
      warpOnHitChance: 1,
      rng: () => 0,
      monsterDisabledAt: () => true,
    });
    const tickState = baseTimelineTickState({ remainingHp: 50_000 });
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.warpOnHitCount).toBe(0);
  });

  it("rolls avoidance per splash secondary target", () => {
    let roll = 0;
    const landAllRng = () => {
      roll += 1;
      if (roll <= 2) return 0.9;
      return 0.9;
    };
    const ctx = makeTimelineTickContext({
      target: { armor: 0, resistance: 0, hp: 10_000, avoidance: 50 },
      avoidChance: 50,
      splashTargetCount: 4,
      splashFactorPerPrimaryHit: 0.5,
      rng: landAllRng,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    const primaryHit = tickState.autoDamage;
    expect(tickState.hits).toBe(1);
    expect(primaryHit).toBeGreaterThan(0);
    expect(tickState.splashDamage).toBeCloseTo(splashSecondaryHitDamage(primaryHit, 0.5) * 4, 0);

    roll = 0;
    const blockSecondariesRng = () => {
      roll += 1;
      if (roll <= 2) return 0.9;
      return 0.1;
    };
    const blockedCtx = makeTimelineTickContext({
      target: { armor: 0, resistance: 0, hp: 10_000, avoidance: 50 },
      avoidChance: 50,
      splashTargetCount: 4,
      splashFactorPerPrimaryHit: 0.5,
      rng: blockSecondariesRng,
    });
    const blockedState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, blockedState, blockedCtx);
    expect(blockedState.hits).toBe(1);
    expect(blockedState.autoDamage).toBeGreaterThan(0);
    expect(blockedState.splashDamage).toBe(0);
  });

  it("1hp splash secondaries deal 1", () => {
    const ctx = makeTimelineTickContext({
      oneHp: true,
      splashTargetCount: 3,
      splashFactorPerPrimaryHit: 0.5,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.splashDamage).toBe(3);
  });
});
