import type { CombatEntity } from "../types";
import { buildCombatTimelineBreakdown } from "../combatTimelineBreakdown";
import type { CombatTimelineSimResult } from "../combatTimelineSimResult";
import { createKillBuffEventState } from "../killBuffEventSim";
import { createMobbingComboState } from "../comboMobbing";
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
    mobbingCombo: createMobbingComboState(),
    mobbingComboMultSum: 0,
    mobbingComboProcCount: 0,
    ...overrides,
  };
}

function makeSim(overrides: {
  tickState?: TimelineTickState;
  totals?: Partial<CombatTimelineSimResult["totals"]>;
  options?: CombatTimelineSimResult["options"];
  scalars?: Partial<CombatTimelineSimResult["scalars"]>;
  source?: CombatTimelineSimResult["source"];
  combatTarget?: CombatEntity;
}): CombatTimelineSimResult {
  const G = loadCombatTestG();
  const source = overrides.source ?? {
    attack: 500,
    frequency: 2,
    damage_type: "physical" as const,
  };
  const target = { armor: 0, resistance: 0, hp: 10_000 };
  const combatTarget =
    overrides.combatTarget ?? ({ ...target, frequency: 1 } as CombatEntity);
  return {
    G,
    source,
    target,
    combatTarget,
    gear: {},
    options: overrides.options,
    abilities: {},
    scalars: {
      durationMs: 10_000,
      baseFreq: 2,
      attackFreq: 2,
      scaledBaseHit: 100,
      mitigationMult: 1,
      comboMult: 1,
      attackMultiplier: 1,
      fearMult: 1,
      baseHit: 100,
      splashIntensities: [],
      splashTargetCount: 0,
      splashFactorPerPrimaryHit: 0,
      restoreMpAttr0: 0,
      fearInfo: { targetCount: 1, courageBudget: 0, fear: 0 },
      classBaseOutput: 100,
      sneakMult: 2,
      reflectionRiskHit: 100,
      attackBeforeMitigation: 500,
      dreturnHitFrequency: 2,
      reflectionHitFrequency: 2,
      ...overrides.scalars,
    },
    totals: {
      potionHpTotal: 0,
      monsterHealTotal: 0,
      goldStolenTotal: 0,
      chargeBuffFreqIntegral: 0,
      ...overrides.totals,
    },
    tickState: overrides.tickState ?? baseTickState(),
    tickCtx: {} as CombatTimelineSimResult["tickCtx"],
    loop: {} as CombatTimelineSimResult["loop"],
    potionConfig: { enabled: false, poisoned: false },
    playerOutgoingEvent: null,
    targetIncDmgAmp: createTargetIncDmgAmpEventSim(G, {}),
    chargeBuffEvent: null,
    killBuffEvent: createKillBuffEventState(null, 100),
  };
}

describe("buildCombatTimelineBreakdown", () => {
  it("sums totalDps from auto, ability, splash, return, minus monster heal", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          autoDamage: 3000,
          abilityDamage: 1000,
          splashDamage: 500,
          hits: 20,
        }),
        totals: { monsterHealTotal: 200 },
      }),
    );
    expect(bd.autoAttackDps).toBeCloseTo(300, 5);
    expect(bd.abilityDps).toBeCloseTo(100, 5);
    expect(bd.splashDps).toBeCloseTo(50, 5);
    expect(bd.monsterHealPerSecond).toBeCloseTo(20, 5);
    expect(bd.totalDps).toBeCloseTo(300 + 100 + 50 - 20, 5);
  });

  it("applies playerMonsterAbility frequency and skill multipliers", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          autoDamage: 1000,
          abilityDamage: 1000,
          splashDamage: 1000,
          hits: 10,
        }),
        options: {
          playerMonsterAbilityFrequencyMultiplier: 0.5,
          playerMonsterAbilitySkillMultiplier: 2,
        },
      }),
    );
    expect(bd.autoAttackDps).toBeCloseTo(50, 5);
    expect(bd.abilityDps).toBeCloseTo(200, 5);
    expect(bd.splashDps).toBeCloseTo(200, 5);
    expect(bd.totalDps).toBeCloseTo(50 + 200 + 200, 5);
  });

  it("reports eheal as negative ability DPS", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({ abilityTotals: { eheal: 500 } }),
      }),
    );
    const eheal = bd.abilityLines?.find((l) => l.key === "eheal");
    expect(eheal?.dps).toBeCloseTo(-50, 5);
    expect(eheal?.detail).toContain("HoT");
  });

  it("separates lifesteal from potion sustain", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({ sustainHp: 800 }),
        totals: { potionHpTotal: 300 },
      }),
    );
    const lifesteal = bd.sustainLines?.find((l) => l.key === "lifesteal");
    expect(lifesteal?.perSecond).toBeCloseTo(50, 5);
  });

  it("computes hitsToKill from scaled base hit", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        scalars: { scaledBaseHit: 250 },
      }),
    );
    expect(bd.hitsToKill).toBe(40);
  });

  it("allocates event splash lines from measured splash damage", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          autoDamage: 1000,
          splashDamage: 120,
          hits: 10,
        }),
        scalars: {
          splashTargetCount: 3,
          splashIntensities: [{ key: "blast-test", label: "Blast", intensity: 40 }],
        },
      }),
    );
    expect(bd.splashDps).toBeCloseTo(12, 5);
    expect(bd.splashLines?.[0]?.dps).toBeCloseTo(12, 5);
    expect(bd.splashLines?.reduce((sum, line) => sum + line.dps, 0) ?? 0).toBeCloseTo(12, 5);
    expect(bd.splashLines?.[0]?.detail).toContain("measured splash");
  });

  it("adds gold risk line when gold spent or stolen", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({ goldSpentTotal: 1000 }),
        totals: { goldStolenTotal: 500 },
      }),
    );
    const gold = bd.riskLines?.find((l) => l.key === "gold");
    expect(gold?.perSecond).toBeCloseTo(150, 5);
    expect(gold?.detail).toContain("stolen");
  });

  it("adds dreturn risk line for physical melee vs dreturn target", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        source: { attack: 1000, frequency: 2, damage_type: "physical", range: 18 },
        combatTarget: {
          armor: 0,
          resistance: 0,
          hp: 10_000,
          dreturn: 30,
          attack: 0,
          frequency: 1,
          damage_type: "physical",
        } as CombatEntity,
        tickState: baseTickState({ hits: 20 }),
        scalars: {
          reflectionRiskHit: 800,
          attackBeforeMitigation: 1000,
        },
      }),
    );
    const dreturn = bd.riskLines?.find((l) => l.key === "dreturn");
    expect(dreturn?.perSecond).toBeCloseTo(Math.ceil(300) * 2, 5);
  });

  it("adds reflection risk line for magical vs reflective target", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        source: { attack: 500, frequency: 2, damage_type: "magical", range: 120 },
        combatTarget: {
          armor: 0,
          resistance: 0,
          hp: 10_000,
          reflection: 30,
          attack: 0,
          frequency: 1,
          damage_type: "physical",
        } as CombatEntity,
        tickState: baseTickState({ hits: 20 }),
        scalars: {
          reflectionRiskHit: 150,
          attackBeforeMitigation: 500,
        },
      }),
    );
    const reflection = bd.riskLines?.find((l) => l.key === "reflection");
    expect(reflection?.perSecond).toBeCloseTo(500 * 2 * 0.3, 5);
  });
});
