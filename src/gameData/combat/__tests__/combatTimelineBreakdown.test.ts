import type { CombatEntity } from "../types";
import { buildCombatTimelineBreakdown } from "../combatTimelineBreakdown";
import type { CombatTimelineSimResult } from "../combatTimelineSimResult";
import { createKillBuffEventState } from "../killBuffEventSim";
import { createTargetIncDmgAmpEventSim } from "../targetIncDmgAmpEventSim";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import type { TimelineTickState } from "../combatTimelineTickState";
import { expectedOutgoingReflectionSelfDamage } from "../reflectionSelfDamage";

const emptyChaseUptime = {
  warpChance: 0,
  escapistActive: false,
  chaseUptimeMult: 1,
  repositionMs: 2000,
  abilityLines: [] as { key: string; label: string; dps: number; detail?: string }[],
  debuffLines: [] as { key: string; label: string; detail: string }[],
  unsimulatedEffects: [] as { key: string; label: string; reason: string }[],
};

function baseTickState(overrides: Partial<TimelineTickState> = {}): TimelineTickState {
  return baseTimelineTickState(overrides);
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
  const combatTarget = overrides.combatTarget ?? ({ ...target, frequency: 1 } as CombatEntity);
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
      monsterDegenTotal: 0,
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
    chaseUptime: { ...emptyChaseUptime },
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

  it("adds monster degen to totalDps and shortens TTK", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          autoDamage: 3000,
          abilityDamage: 0,
          splashDamage: 0,
          hits: 20,
        }),
        totals: { monsterDegenTotal: 500 },
      }),
    );
    expect(bd.sustainLines?.some((l) => l.key === "monster:degen")).toBe(true);
    expect(bd.totalDps).toBeCloseTo(300 + 50, 5);
    expect(bd.secondsToKill).toBeCloseTo(10_000 / 350, 5);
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

  it("computes hitsToKill from measured average primary hit when hits landed", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          autoDamage: 500,
          hits: 10,
        }),
        scalars: { scaledBaseHit: 250 },
      }),
    );
    // 10_000 hp / (500/10 avg) = 200
    expect(bd.hitsToKill).toBe(200);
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

  it("adds warp_on_hit event line when warps were rolled", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({ warpOnHitCount: 3, warpOnHitDowntimeMs: 6000 }),
      }),
    );
    const warp = bd.abilityLines?.find((l) => l.key === "mability:warp_on_hit");
    expect(warp?.detail).toContain("3 warps");
    expect(warp?.detail).toContain("event sim");
  });

  it("adds escapist event line when ports were rolled", () => {
    const bd = buildCombatTimelineBreakdown(
      makeSim({
        tickState: baseTickState({
          escapistCount: 5,
          escapistAvoidCount: 5,
          escapistDowntimeMs: 10_000,
        }),
      }),
    );
    const escapist = bd.abilityLines?.find((l) => l.key === "monster:escapist");
    expect(escapist?.detail).toContain("5 ports");
    expect(escapist?.detail).toContain("event sim");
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
    const source = {
      damage_type: "magical" as const,
      attack: 500,
      range: 120,
      resistance: 0,
      rpiercing: 0,
    };
    const target = { reflection: 30, rpiercing: 0 };
    const selfHit = expectedOutgoingReflectionSelfDamage(500, source, target);
    expect(reflection?.perSecond).toBeCloseTo(selfHit * 2 * 0.3, 5);
  });
});
