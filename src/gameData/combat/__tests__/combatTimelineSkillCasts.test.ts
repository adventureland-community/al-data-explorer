import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import { splashSecondaryHitDamage } from "../splashSecondary";
import { createKillBuffEventState } from "../killBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { baseTimelineTickState, makeTimelineTickContext } from "../testing/makeTimelineTickContext";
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
    const { cleave } = G.skills;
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
      splashOneHpPerTarget: [false, false, false],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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
      splashOneHpPerTarget: [],
      burnAbility: undefined,
      restoreMpAttr0: 0,
      attackMpCostAt: () => 0,
      currentFreq: () => 1,
      selfBuffOutputMultAt: () => 1,
      selfBuffFearScaleAt: () => 1,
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

describe("processTimelineSkillCasts splash", () => {
  const G = loadCombatTestG();

  it("splashes nearby targets on proccing skill hits from o_attack", () => {
    const { snowball } = G.skills;
    const ctx = makeTimelineTickContext({
      timedSkills: [
        {
          key: "snowball",
          label: snowball.name ?? "snowball",
          cooldownMs: snowball.cooldown ?? 1000,
          procs: true,
          castMp: 0,
          rollDamage: () => 101,
        },
      ],
      splashTargetCount: 4,
      splashFactorPerPrimaryHit: 0.5,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({ nextSkillAt: { snowball: 0 } });
    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(101);
    expect(tickState.splashDamage).toBe(splashSecondaryHitDamage(101, 0.5) * 4);
  });

  it("does not splash on non-proccing skills", () => {
    const { snowball } = G.skills;
    const ctx = makeTimelineTickContext({
      timedSkills: [
        {
          key: "snowball",
          label: snowball.name ?? "snowball",
          cooldownMs: snowball.cooldown ?? 1000,
          procs: false,
          castMp: 0,
          rollDamage: () => 101,
        },
      ],
      splashTargetCount: 4,
      splashFactorPerPrimaryHit: 0.5,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({ nextSkillAt: { snowball: 0 } });
    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(101);
    expect(tickState.splashDamage).toBe(0);
  });

  it("rolls splash once per landed cleave primary", () => {
    const { cleave } = G.skills;
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      timedSkills: [
        {
          key: "cleave",
          label: cleave.name ?? "cleave",
          cooldownMs: cleave.cooldown ?? 1000,
          procs: true,
          castMp: 0,
          rollDamage: () => 404,
        },
      ],
      splashTargetCount: 3,
      splashFactorPerPrimaryHit: 0.5,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({ nextSkillAt: { cleave: 0 } });
    processTimelineSkillCasts(0, tickState, ctx);
    const perPrimary = 404 / 4;
    expect(tickState.physicalSkillHits).toBe(4);
    expect(tickState.splashDamage).toBe(splashSecondaryHitDamage(perPrimary, 0.5) * 3 * 4);
  });
});

describe("processTimelineSkillCasts invis sneak", () => {
  const G = loadCombatTestG();

  it("applies 1.25× sneak to skill casts while halt AoE keeps attack buff", () => {
    const { shadowstrike } = G.skills;
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      timedSkills: [
        {
          key: "shadowstrike",
          label: shadowstrike.name ?? "shadowstrike",
          cooldownMs: shadowstrike.cooldown ?? 1000,
          procs: true,
          castMp: 0,
          rollDamage: () => 400,
        },
      ],
      sneakCooldownMs: 12_000,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({
      nextSkillAt: { shadowstrike: 0 },
      nextSneakAt: 0,
    });
    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(500);
    expect(tickState.sneakBonusDamage).toBe(100);
    expect(tickState.nextSneakAt).toBe(12_000);
  });

  it("does not re-apply sneak before reuse cooldown", () => {
    const { quickstab } = G.skills;
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      timedSkills: [
        {
          key: "quickstab",
          label: quickstab.name ?? "quickstab",
          cooldownMs: 100,
          procs: true,
          castMp: 0,
          rollDamage: () => 200,
        },
      ],
      sneakCooldownMs: 12_000,
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({
      nextSkillAt: { quickstab: 0 },
      nextSneakAt: 0,
    });
    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(250);
    tickState.nextSkillAt.quickstab = 100;
    processTimelineSkillCasts(100, tickState, ctx);
    expect(tickState.abilityDamage).toBe(450);
    expect(tickState.sneakBonusDamage).toBe(50);
  });

  it("does not scale fixed-damage purify by live output (server overwrites attack)", () => {
    const { purify } = G.skills;
    expect(purify.damage).toBe(2000);
    const makeCtx = (outputMult: number) =>
      makeTimelineTickContext({
        source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
        skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
        timedSkills: [
          {
            key: "purify",
            label: purify.name ?? "purify",
            cooldownMs: purify.cooldown ?? 1000,
            procs: false,
            castMp: 0,
            rollDamage: () => 2000,
          },
        ],
        selfBuffOutputMultAt: () => outputMult,
        rng: () => 0.9,
      });
    const plain = baseTimelineTickState({ nextSkillAt: { purify: 0 } });
    const boosted = baseTimelineTickState({ nextSkillAt: { purify: 0 } });
    processTimelineSkillCasts(0, plain, makeCtx(1));
    processTimelineSkillCasts(0, boosted, makeCtx(1.625));
    expect(plain.abilityDamage).toBe(2000);
    expect(boosted.abilityDamage).toBe(2000);
  });

  it("still scales weapon smash by live output", () => {
    const { smash } = G.skills;
    expect(smash.damage_multiplier).toBeGreaterThan(0);
    const makeCtx = (outputMult: number) =>
      makeTimelineTickContext({
        source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
        skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
        timedSkills: [
          {
            key: "smash",
            label: smash.name ?? "smash",
            cooldownMs: smash.cooldown ?? 1000,
            procs: true,
            castMp: 0,
            rollDamage: () => 200,
          },
        ],
        selfBuffOutputMultAt: () => outputMult,
        rng: () => 0.9,
      });
    const plain = baseTimelineTickState({ nextSkillAt: { smash: 0 } });
    const boosted = baseTimelineTickState({ nextSkillAt: { smash: 0 } });
    processTimelineSkillCasts(0, plain, makeCtx(1));
    processTimelineSkillCasts(0, boosted, makeCtx(1.5));
    expect(boosted.abilityDamage).toBeCloseTo(plain.abilityDamage * 1.5, 5);
  });
});
