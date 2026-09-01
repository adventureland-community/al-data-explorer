import { processDueTimelineAutoAttacks } from "../combatTimelineAutoAttacks";
import { createKillBuffEventState } from "../killBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { loadCombatTestG } from "../testing/combatTestFixtures";

function makeCtx(
  overrides: Partial<TimelineTickContext> & { rng?: () => number },
): TimelineTickContext {
  const G = loadCombatTestG();
  const rng = overrides.rng ?? (() => 0.5);
  return {
    G,
    source: { attack: 100, frequency: 10, damage_type: "physical" },
    skillSource: { attack: 100, frequency: 10, damage_type: "physical" },
    target: { armor: 0, resistance: 0, hp: 10_000 },
    abilities: {},
    rng,
    timedSkills: [],
    oneHp: false,
    hitMult: 1,
    comboMult: 1,
    scaledBaseHit: 100,
    attackBeforeMitigation: 100,
    evasionChance: 0,
    reflectionChance: 0,
    missChance: 0,
    avoidChance: 0,
    merchantPreCapAttack: null,
    sneakCooldownMs: 0,
    splashTargetCount: 0,
    splashFactorPerPrimaryHit: 0,
    burnAbility: undefined,
    restoreMpAttr0: 0,
    attackMpCostAt: () => 0,
    currentFreq: () => 10,
    killBuffEvent: createKillBuffEventState(null, 100),
    playerOutgoingMultAt: () => ({
      frequencyMultiplier: 1,
      attackMultiplier: 1,
      skillBlockMultiplier: 1,
    }),
    targetAmpMultAt: () => 1,
    forcePoison: false,
    sugarrushDuration: 0,
    onTargetCondition: () => {},
    ...overrides,
  };
}

function baseTickState(): TimelineTickState {
  return {
    nextAttackAt: 0,
    nextSkillAt: {},
    autoDamage: 0,
    abilityDamage: 0,
    splashDamage: 0,
    hits: 0,
    physicalSkillHits: 0,
    magicalSkillHits: 0,
    remainingHp: 10_000,
    rogueHitIndex: 0,
    rogueStackBonusDamage: 0,
    sneakBonusDamage: 0,
    nextSneakAt: 0,
    restoreMpAutoTotal: 0,
    restoreMpSkillTotal: 0,
    skillKillMpTotal: 0,
    sustainHp: 0,
    manastealMpTotal: 0,
    targetMpRemaining: undefined,
    goldSpentTotal: 0,
    burns: [],
    fixedDots: [],
    sugarrushUntil: 0,
    abilityTotals: {},
    debuffProcCounts: {},
    dreturnSelfDamageTotal: 0,
    reflectionSelfDamageTotal: 0,
    splashAutoHits: 0,
  };
}

describe("processDueTimelineAutoAttacks", () => {
  it("skips damage when evasion roll succeeds", () => {
    let roll = 0;
    const ctx = makeCtx({
      evasionChance: 50,
      rng: () => {
        roll += 1;
        // roll 1: variance, roll 2: evasion proc
        return roll === 2 ? 0.1 : 0.9;
      },
    });
    const tickState = baseTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(0);
    expect(tickState.autoDamage).toBe(0);
    expect(tickState.nextAttackAt).toBeGreaterThan(0);
  });

  it("lands hit when evasion roll fails", () => {
    let roll = 0;
    const ctx = makeCtx({
      evasionChance: 50,
      rng: () => {
        roll += 1;
        return roll === 2 ? 0.9 : 0.5;
      },
    });
    const tickState = baseTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBeGreaterThan(0);
  });

  it("skips damage on magical reflection proc", () => {
    const ctx = makeCtx({
      source: { attack: 100, frequency: 10, damage_type: "magical" },
      reflectionChance: 100,
      rng: () => 0.1,
    });
    const tickState = baseTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(0);
    expect(tickState.autoDamage).toBe(0);
    expect(tickState.reflectionSelfDamageTotal).toBeGreaterThan(0);
  });

  it("scales merchant hits by remaining gold", () => {
    const ctx = makeCtx({
      merchantPreCapAttack: 1000,
      scaledBaseHit: 1000,
      rng: () => 0.95,
    });
    const tickState = { ...baseTickState(), goldRemaining: 100 };
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBeLessThan(1000);
    expect(tickState.goldSpentTotal).toBeGreaterThan(0);
  });

  it("zeros hit damage vs invincible target", () => {
    const ctx = makeCtx({
      target: { armor: 0, resistance: 0, hp: 10_000, invincible: true },
      rng: () => 0.95,
    });
    const tickState = baseTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.autoDamage).toBe(0);
  });

  it("accumulates dreturn self-damage on explosion splash targets", () => {
    const ctx = makeCtx({
      source: { attack: 100, frequency: 10, damage_type: "physical", range: 18 },
      target: { armor: 0, resistance: 0, hp: 10_000, dreturn: 30 },
      splashTargetCount: 2,
      splashFactorPerPrimaryHit: 0.15,
      rng: () => 0.95,
    });
    const tickState = baseTickState();
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.hits).toBe(1);
    expect(tickState.splashAutoHits).toBe(2);
    const perHit = Math.ceil((100 * 30) / 100);
    expect(tickState.dreturnSelfDamageTotal).toBe(perHit * 3);
  });
});
