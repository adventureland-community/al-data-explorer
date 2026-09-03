import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import { createKillBuffEventState } from "../killBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { loadCombatTestG } from "../testing/combatTestFixtures";

function baseTickState(): TimelineTickState {
  return baseTimelineTickState({ nextSkillAt: { cburst: 0 } });
}

describe("processTimelineSkillCasts reflection", () => {
  const G = loadCombatTestG();
  const { cburst } = G.skills;

  it("zeros magical skill damage when reflection proc succeeds", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { cburst: 0 };
    const ctx: TimelineTickContext = {
      G,
      source: { attack: 100, frequency: 1, damage_type: "magical" },
      skillSource: { attack: 100, frequency: 1, damage_type: "magical" },
      target: { armor: 0, resistance: 0, hp: 10_000, reflection: 100 },
      abilities: {},
      rng: () => 0.05,
      timedSkills: [
        {
          key: "cburst",
          label: cburst.name ?? "cburst",
          cooldownMs: cburst.cooldown ?? 240,
          procs: Boolean(cburst.procs),
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
      evasionChance: 0,
      reflectionChance: 100,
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
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(0);
    expect(tickState.abilityTotals["skill:cburst"] ?? 0).toBe(0);
  });

  it("lands magical skill damage when reflection roll fails", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { cburst: 0 };
    const ctx: TimelineTickContext = {
      G,
      source: { attack: 100, frequency: 1, damage_type: "magical" },
      skillSource: { attack: 100, frequency: 1, damage_type: "magical" },
      target: { armor: 0, resistance: 0, hp: 10_000, reflection: 30 },
      abilities: {},
      rng: () => 0.95,
      timedSkills: [
        {
          key: "cburst",
          label: cburst.name ?? "cburst",
          cooldownMs: cburst.cooldown ?? 240,
          procs: Boolean(cburst.procs),
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
      evasionChance: 0,
      reflectionChance: 30,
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
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(500);
  });

  it("counts magical skill hits for reflection risk frequency", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { cburst: 0 };
    const ctx: TimelineTickContext = {
      G,
      source: { attack: 100, frequency: 1, damage_type: "magical" },
      skillSource: { attack: 100, frequency: 1, damage_type: "magical" },
      target: { armor: 0, resistance: 0, hp: 10_000, reflection: 30 },
      abilities: {},
      rng: () => 0.95,
      timedSkills: [
        {
          key: "cburst",
          label: cburst.name ?? "cburst",
          cooldownMs: cburst.cooldown ?? 240,
          procs: Boolean(cburst.procs),
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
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
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.magicalSkillHits).toBe(1);
  });

  it("counts multi-target physical skill hits (cleave per-target commence_attack)", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { cleave: 0 };
    const cleave = G.skills.cleave;
    const ctx: TimelineTickContext = {
      G,
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      target: { armor: 0, resistance: 0, hp: 10_000, dreturn: 30 },
      abilities: {},
      rng: () => 0.95,
      timedSkills: [
        {
          key: "cleave",
          label: cleave.name ?? "cleave",
          cooldownMs: cleave.cooldown ?? 1000,
          procs: Boolean(cleave.procs),
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
      evasionChance: 0,
      reflectionChance: 0,
      missChance: 0,
      avoidChance: 0,
      merchantPreCapAttack: null,
      sneakCooldownMs: 0,
      splashTargetCount: 3,
      splashFactorPerPrimaryHit: 0,
      splashFactorsPerTarget: [0, 0, 0],
      splashAvoidChancesPerTarget: [0, 0, 0],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.physicalSkillHits).toBe(4);
  });
});

describe("processTimelineSkillCasts sustain", () => {
  const G = loadCombatTestG();

  it("applies lifesteal and manasteal on proccing skill hits (complete_attack)", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { cleave: 0 };
    tickState.targetMpRemaining = 100;
    const mpState = { current: 50, max: 1000 };
    const { cleave } = G.skills;
    const ctx: TimelineTickContext = {
      G,
      source: {
        attack: 100,
        frequency: 1,
        damage_type: "physical",
        lifesteal: 10,
        manasteal: 20,
      },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical" },
      target: { armor: 0, resistance: 0, hp: 10_000 },
      abilities: {},
      rng: () => 0.5,
      timedSkills: [
        {
          key: "cleave",
          label: cleave.name ?? "cleave",
          cooldownMs: cleave.cooldown ?? 1000,
          procs: Boolean(cleave.procs),
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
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
      currentFreq: () => 1,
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
      mpState,
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.sustainHp).toBe(50);
    expect(tickState.manastealMpTotal).toBe(100);
    expect(tickState.targetMpRemaining).toBe(0);
    expect(mpState.current).toBe(150);
  });

  it("skips lifesteal on non-proccing skill hits", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { snowball: 0 };
    const { snowball } = G.skills;
    const ctx: TimelineTickContext = {
      G,
      source: {
        attack: 100,
        frequency: 1,
        damage_type: "pure",
        lifesteal: 10,
        manasteal: 20,
      },
      skillSource: { attack: 100, frequency: 1, damage_type: "pure" },
      target: { armor: 0, resistance: 0, hp: 10_000 },
      abilities: {},
      rng: () => 0.5,
      timedSkills: [
        {
          key: "snowball",
          label: snowball.name ?? "snowball",
          cooldownMs: snowball.cooldown ?? 1000,
          procs: false,
          castMp: 0,
          rollDamage: () => 500,
        },
      ],
      oneHp: false,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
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
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(500);
    expect(tickState.sustainHp).toBe(0);
    expect(tickState.manastealMpTotal).toBe(0);
  });

  it("keeps complete_attack 1hp crit damage from rollDamage", () => {
    const tickState = baseTickState();
    tickState.nextSkillAt = { snowball: 0 };
    const { snowball } = G.skills;
    const ctx: TimelineTickContext = {
      G,
      source: { attack: 100, frequency: 1, damage_type: "pure" },
      skillSource: { attack: 100, frequency: 1, damage_type: "pure" },
      target: { armor: 0, resistance: 0, hp: 1, "1hp": true },
      abilities: {},
      rng: () => 0.5,
      timedSkills: [
        {
          key: "snowball",
          label: snowball.name ?? "snowball",
          cooldownMs: snowball.cooldown ?? 1000,
          procs: false,
          castMp: 0,
          rollDamage: () => 2,
        },
      ],
      oneHp: true,
      hitMult: 1,
      mitigationMult: 1,
      forMult: 1,
      konamiLocked: false,
      comboMult: 1,
      baseAutoHit: 100,
      dynamicMobbingCombo: false,
      scaledBaseHit: 100,
      attackBeforeMitigationBase: 100,
      attackBeforeMitigation: 100,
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
      currentFreq: () => 1,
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
    };

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(2);
  });
});
