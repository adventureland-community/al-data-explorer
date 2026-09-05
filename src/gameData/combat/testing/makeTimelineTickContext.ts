import { createKillBuffEventState } from "../killBuffEventSim";
import type { TimelineTickContext, TimelineTickState } from "../combatTimelineTickState";
import { createMobbingComboState } from "../comboMobbing";
import { createTimelineAuraBook } from "../combatTimelineEvents";
import { createWovenStackState } from "../wovenStackEventSim";
import { loadCombatTestG } from "./combatTestFixtures";

export function splashArraysFromCtx(partial: Partial<TimelineTickContext>): {
  splashFactorsPerTarget: number[];
  splashAvoidChancesPerTarget: number[];
  splashOneHpPerTarget: boolean[];
} {
  const count = partial.splashTargetCount ?? 0;
  const factor = partial.splashFactorPerPrimaryHit ?? 0;
  const avoid = partial.avoidChance ?? partial.target?.avoidance ?? 0;
  return {
    splashFactorsPerTarget:
      partial.splashFactorsPerTarget ?? Array.from({ length: count }, () => factor),
    splashAvoidChancesPerTarget:
      partial.splashAvoidChancesPerTarget ?? Array.from({ length: count }, () => avoid),
    splashOneHpPerTarget:
      partial.splashOneHpPerTarget ??
      Array.from({ length: count }, () =>
        Boolean(partial.oneHp ?? (partial.target as { "1hp"?: boolean } | undefined)?.["1hp"]),
      ),
  };
}

/** Shared timeline tick context defaults for unit tests. */
export function makeTimelineTickContext(
  overrides: Partial<TimelineTickContext> & { rng?: () => number },
): TimelineTickContext {
  const G = loadCombatTestG();
  const rng = overrides.rng ?? (() => 0.5);
  const base = {
    G,
    source: { attack: 100, frequency: 10, damage_type: "physical" as const },
    skillSource: { attack: 100, frequency: 10, damage_type: "physical" as const },
    target: { armor: 0, resistance: 0, hp: 10_000 },
    abilities: {},
    rng,
    timedSkills: [],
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
    burnAbility: undefined,
    restoreMpAttr0: 0,
    attackMpCostAt: () => 0,
    currentFreq: () => 10,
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
    warpOnHitChance: 0,
    escapistActive: false,
    escapistContext: {},
  };
  return {
    ...base,
    ...splashArraysFromCtx({ ...base, ...overrides }),
    ...overrides,
  };
}

export function baseTimelineTickState(
  overrides: Partial<TimelineTickState> = {},
): TimelineTickState {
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
    rogueStackUntil: 0,
    rogueStackBonusDamage: 0,
    sneakBonusDamage: 0,
    nextSneakAt: 0,
    restoreMpAutoTotal: 0,
    restoreMpSkillTotal: 0,
    skillKillMpTotal: 0,
    sustainHp: 0,
    manastealMpTotal: 0,
    targetMpRemaining: undefined,
    splashHpRemaining: [],
    splashMpRemaining: [],
    goldSpentTotal: 0,
    burns: [],
    playerBurns: [],
    fixedDots: [],
    sugarrushUntil: 0,
    selfBuffFreqUntil: {},
    selfBuffFreqAps: {},
    selfBuffOutputUntil: {},
    selfBuffOutputAdd: {},
    selfBuffMpCostUntil: {},
    selfBuffMpCostAdd: {},
    selfBuffCourageUntil: {},
    selfBuffCourageAdd: {},
    selfBuffReflectionUntil: {},
    selfBuffReflectionAdd: {},
    selfBuffArmorUntil: {},
    selfBuffArmorAdd: {},
    selfBuffResistanceUntil: {},
    selfBuffResistanceAdd: {},
    selfBuffEvasionUntil: {},
    selfBuffEvasionAdd: {},
    abilityTotals: {},
    debuffProcCounts: {},
    dreturnSelfDamageTotal: 0,
    reflectionSelfDamageTotal: 0,
    mobbingCombo: createMobbingComboState(),
    mobbingComboMultSum: 0,
    mobbingComboProcCount: 0,
    targetWoven: createWovenStackState(),
    warpOnHitDowntimeMs: 0,
    warpOnHitCount: 0,
    escapistDowntimeMs: 0,
    escapistCount: 0,
    escapistAvoidCount: 0,
    timelineEvents: [],
    timelineAuras: createTimelineAuraBook(),
    timelineMpSamples: [],
    timelineMpMax: 0,
    timelineTargetHpSamples: [],
    timelineTargetHpMax: 0,
    timelinePlayerHpSamples: [],
    timelinePlayerHpMax: 0,
    playerHpRemaining: 0,
    playerHpMax: 0,
    deathAtMs: null,
    ...overrides,
  };
}
