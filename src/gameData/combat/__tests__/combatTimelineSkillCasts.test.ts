import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import { createKillBuffEventState } from "../killBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { loadCombatTestG } from "../testing/combatTestFixtures";

function baseTickState(): TimelineTickState {
  return {
    nextAttackAt: 0,
    nextSkillAt: { cburst: 0 },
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
  };
}

describe("processTimelineSkillCasts reflection", () => {
  const G = loadCombatTestG();
  const cburst = G.skills.cburst;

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
      comboMult: 1,
      scaledBaseHit: 100,
      evasionChance: 0,
      reflectionChance: 100,
      missChance: 0,
      avoidChance: 0,
      merchantPreCapAttack: null,
      sneakCooldownMs: 0,
      splashTargetCount: 0,
      splashFactorPerPrimaryHit: 0,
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
      comboMult: 1,
      scaledBaseHit: 100,
      evasionChance: 0,
      reflectionChance: 30,
      missChance: 0,
      avoidChance: 0,
      merchantPreCapAttack: null,
      sneakCooldownMs: 0,
      splashTargetCount: 0,
      splashFactorPerPrimaryHit: 0,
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
    const cburst = G.skills.cburst;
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
      comboMult: 1,
      scaledBaseHit: 100,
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
});
