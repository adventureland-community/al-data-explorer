import { createKillBuffEventState } from "../killBuffEventSim";
import { createMobbingComboState } from "../comboMobbing";
import { processDueTimelineAutoAttacks } from "../combatTimelineAutoAttacks";
import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("timeline tick state", () => {
  const G = loadCombatTestG();

  it("shares rogueHitIndex across skill casts and autos in one tick", () => {
    const tickState: TimelineTickState = {
      nextAttackAt: 0,
      nextSkillAt: { testskill: 0 },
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
    };

    const skillSource = { attack: 500, frequency: 1, damage_type: "physical" as const };
    const ctx = {
      G,
      source: skillSource,
      skillSource,
      target: { armor: 0, resistance: 0, hp: 10_000 },
      options: { classKey: "rogue" },
      abilities: {},
      rng: () => 0.5,
      timedSkills: [
        {
          key: "testskill",
          label: "test",
          cooldownMs: 1000,
          procs: false,
          rollDamage: () => 100,
        },
      ],
      oneHp: false,
      hitMult: 1,
      comboMult: 1,
      baseAutoHit: 50,
      dynamicMobbingCombo: false,
      scaledBaseHit: 50,
      attackBeforeMitigationBase: 500,
      attackBeforeMitigation: 500,
      evasionChance: 0,
      reflectionChance: 0,
      missChance: 0,
      avoidChance: 0,
      merchantPreCapAttack: null,
      sneakCooldownMs: 0,
      splashTargetCount: 0,
      splashFactorPerPrimaryHit: 0,
      splashFactorsPerTarget: [],
      splashAvoidChancesPerTarget: [],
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
    } as TimelineTickContext;

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.rogueHitIndex).toBe(1);
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.rogueHitIndex).toBe(2);
    expect(tickState.hits).toBeGreaterThan(0);
  });
});
