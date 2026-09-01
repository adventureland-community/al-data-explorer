import type { CombatEntity } from "../types";
import { buildCombatTimelineBreakdown } from "../combatTimelineBreakdown";
import { createKillBuffEventState } from "../killBuffEventSim";
import { createTargetIncDmgAmpEventSim } from "../targetIncDmgAmpEventSim";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import type { TimelineTickState } from "../combatTimelineTickState";

function baseTickState(overrides: Partial<TimelineTickState> = {}): TimelineTickState {
  return {
    nextAttackAt: 0,
    nextSkillAt: {},
    autoDamage: 0,
    abilityDamage: 0,
    splashDamage: 0,
    hits: 0,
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
    ...overrides,
  };
}

describe("buildCombatTimelineBreakdown", () => {
  const G = loadCombatTestG();
  const source = { attack: 500, frequency: 2, damage_type: "physical" as const };
  const target = { armor: 0, resistance: 0, hp: 10_000 };
  const combatTarget = { ...target, frequency: 1 } as CombatEntity;

  const commonArgs = {
    G,
    source,
    target,
    combatTarget,
    gear: {},
    abilities: {},
    durationMs: 10_000,
    potionHpTotal: 0,
    potionConfig: { enabled: false, poisoned: false },
    restoreMpAttr0: 0,
    scaledBaseHit: 100,
    mitigationMult: 1,
    comboMult: 1,
    attackMultiplier: 1,
    fearMult: 1,
    baseHit: 100,
    splashIntensities: [],
    splashTargetCount: 0,
    playerOutgoingEvent: null,
    targetIncDmgAmp: createTargetIncDmgAmpEventSim(G, {}),
    chargeBuffEvent: null,
    chargeBuffFreqIntegral: 0,
    killBuffEvent: createKillBuffEventState(null, 100),
    fearInfo: { targetCount: 1, courageBudget: 0, fear: 0 },
    classBaseOutput: 100,
    sneakMult: 2,
    monsterHealTotal: 0,
    goldStolenTotal: 0,
  };

  it("sums totalDps from auto, ability, splash, return, minus monster heal", () => {
    const tickState = baseTickState({
      autoDamage: 3000,
      abilityDamage: 1000,
      splashDamage: 500,
      hits: 20,
    });
    const bd = buildCombatTimelineBreakdown({
      ...commonArgs,
      tickState,
      monsterHealTotal: 200,
    });
    expect(bd.autoAttackDps).toBeCloseTo(300, 5);
    expect(bd.abilityDps).toBeCloseTo(100, 5);
    expect(bd.splashDps).toBeCloseTo(50, 5);
    expect(bd.monsterHealPerSecond).toBeCloseTo(20, 5);
    expect(bd.totalDps).toBeCloseTo(300 + 100 + 50 - 20, 5);
  });

  it("applies playerMonsterAbility frequency and skill multipliers", () => {
    const tickState = baseTickState({
      autoDamage: 1000,
      abilityDamage: 1000,
      splashDamage: 1000,
      hits: 10,
    });
    const bd = buildCombatTimelineBreakdown({
      ...commonArgs,
      tickState,
      options: {
        playerMonsterAbilityFrequencyMultiplier: 0.5,
        playerMonsterAbilitySkillMultiplier: 2,
      },
    });
    expect(bd.autoAttackDps).toBeCloseTo(50, 5);
    expect(bd.abilityDps).toBeCloseTo(200, 5);
    expect(bd.splashDps).toBeCloseTo(200, 5);
    expect(bd.totalDps).toBeCloseTo(50 + 200 + 200, 5);
  });

  it("reports eheal as negative ability DPS", () => {
    const tickState = baseTickState({
      abilityTotals: { eheal: 500 },
    });
    const bd = buildCombatTimelineBreakdown({ ...commonArgs, tickState });
    const eheal = bd.abilityLines?.find((l) => l.key === "eheal");
    expect(eheal?.dps).toBeCloseTo(-50, 5);
    expect(eheal?.detail).toContain("HoT");
  });

  it("separates lifesteal from potion sustain", () => {
    const tickState = baseTickState({ sustainHp: 800 });
    const bd = buildCombatTimelineBreakdown({
      ...commonArgs,
      tickState,
      potionHpTotal: 300,
    });
    const lifesteal = bd.sustainLines?.find((l) => l.key === "lifesteal");
    expect(lifesteal?.perSecond).toBeCloseTo(50, 5);
  });

  it("computes hitsToKill from scaled base hit", () => {
    const bd = buildCombatTimelineBreakdown({
      ...commonArgs,
      tickState: baseTickState(),
      scaledBaseHit: 250,
    });
    expect(bd.hitsToKill).toBe(40);
  });

  it("adds gold risk line when gold spent or stolen", () => {
    const tickState = baseTickState({ goldSpentTotal: 1000 });
    const bd = buildCombatTimelineBreakdown({
      ...commonArgs,
      tickState,
      goldStolenTotal: 500,
    });
    const gold = bd.riskLines?.find((l) => l.key === "gold");
    expect(gold?.perSecond).toBeCloseTo(150, 5);
    expect(gold?.detail).toContain("stolen");
  });
});
