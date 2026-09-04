import { readFileSync } from "fs";
import { join } from "path";

import {
  conditionBlocksAttacks,
  conditionDisablesMonster,
  conditionFrequencyMultiplier,
  estimateMonsterDisabledUptime,
  estimateConditionUptime,
  monsterIncomingDebuffImpact,
  monsterFrequencyFactorFromPlayerDebuffs,
  poisonedPotionMultiplier,
  poisonedHealMultiplier,
  playerPoisonedFrequencyMultiplier,
  playerOutgoingDebuffFromSchedules,
  stackedFrequencyMultiplier,
  STUN_PROC_DURATION_MS_SERVER,
  burnDurationMs,
  burnTickIntervalMs,
  BURN_DURATION_MS_SERVER,
  chargeBuffDurationMs,
  chargeBuffFrequencyFromG,
  chargeBuffAttackMpCostDelta,
  conditionAffectsIncomingDps,
  conditionApplyChance,
  conditionIncDmgAmp,
  abilityProcConditionKey,
  sugarrushDurationMs,
  sugarrushFrequencyBonus,
  sugarrushAttackMpCostDelta,
  WOVEN_SPEED_PER_STACK_SERVER,
  wovenTotalSpeedDelta,
  applyExpectedFrozenSpeed,
  applyExpectedCursedSpeed,
  frozenConditionSpeed,
  cursedConditionSpeed,
  gearAbilityFrozenUptime,
} from "../gConditions";
import { estimateAbilityDps, type GearAbility } from "../estimateAbilityDps";

describe("gConditions", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("reads frequencym from G.conditions", () => {
    expect(conditionFrequencyMultiplier(G, "poisoned")).toBe(0.9);
    expect(conditionFrequencyMultiplier(G, "frozen")).toBe(0.3);
    expect(conditionFrequencyMultiplier(G, "missing")).toBe(1);
  });

  it("reads poisoned potionsm from G", () => {
    expect(poisonedPotionMultiplier(G)).toBe(0.5);
  });

  it("reads poisoned healm from G", () => {
    expect(poisonedHealMultiplier(G)).toBe(0.25);
  });

  it("estimateConditionUptime caps at 100%", () => {
    expect(estimateConditionUptime(1, 10, 5000)).toBe(1);
    expect(estimateConditionUptime(0.05, 2, 5000)).toBeCloseTo(0.5, 5);
  });

  it("monsterFrequencyFactorFromPlayerDebuffs slows monster attacks from poison gear", () => {
    const abilities: Record<string, GearAbility> = {
      poison: { key: "poison", attr0: 100, unlimited: false },
    };
    const result = monsterFrequencyFactorFromPlayerDebuffs(G, abilities, 2);
    expect(result.factor).toBeLessThan(1);
    expect(result.lines.some((l) => l.key === "poisoned")).toBe(true);
  });

  it("stun stat reduces monster incoming attack rate via stunned condition", () => {
    const result = monsterIncomingDebuffImpact({
      G,
      playerHitFrequency: 2,
      playerStun: 50,
      playerDamageType: "physical",
    });
    expect(result.factor).toBeLessThan(1);
    expect(result.lines.some((l) => l.key === "stunned")).toBe(true);
    expect(STUN_PROC_DURATION_MS_SERVER).toBe(2000);
    expect(conditionBlocksAttacks(G, "stunned")).toBe(true);
  });

  it("phresistance resists stun application (G.conditions.stunned.defense)", () => {
    expect(G.conditions.stunned.defense).toBe("phresistance");
    expect(conditionApplyChance(G, "stunned", { phresistance: 100 })).toBe(0);
    expect(conditionApplyChance(G, "stunned", { phresistance: 50 })).toBe(0.5);

    const noResist = monsterIncomingDebuffImpact({
      G,
      playerHitFrequency: 2,
      playerStun: 100,
      playerDamageType: "physical",
    });
    const fullResist = monsterIncomingDebuffImpact({
      G,
      playerHitFrequency: 2,
      playerStun: 100,
      playerDamageType: "physical",
      targetResist: { phresistance: 100 },
    });
    expect(noResist.factor).toBeLessThan(1);
    expect(fullResist.factor).toBe(1);
    expect(fullResist.lines.some((l) => l.key === "stunned")).toBeFalsy();
  });

  it("weave adds woven line without reducing stationary attack frequency", () => {
    const result = monsterIncomingDebuffImpact({
      G,
      playerAbilities: { weave: { key: "weave", attr0: 0, unlimited: false } },
      playerHitFrequency: 3,
    });
    expect(result.factor).toBe(1);
    expect(result.lines.some((l) => l.key === "woven")).toBe(true);
  });

  it("weave debuff line survives lethal expected hit (server woven exempt)", () => {
    const source = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const lethalTarget = { hp: 100, armor: 0 };
    const weave = estimateAbilityDps(
      source,
      lethalTarget,
      { weave: { key: "weave", attr0: 0 } },
      { hitDamage: 500, G },
    );
    const poison = estimateAbilityDps(
      source,
      lethalTarget,
      { poison: { key: "poison", attr0: 100 } },
      { hitDamage: 500, G },
    );
    expect(weave.debuffLines.some((l) => l.key === "woven")).toBe(true);
    expect(poison.debuffLines.some((l) => l.key === "poisoned")).toBe(false);
  });

  it("documents woven server speed penalty per stack", () => {
    expect(WOVEN_SPEED_PER_STACK_SERVER).toBe(3);
    expect(G.conditions.woven?.speed).toBe(-10);
    expect(wovenTotalSpeedDelta(1, G)).toBe(-13);
    expect(wovenTotalSpeedDelta(20, G)).toBe(-70);
  });

  it("stackedFrequencyMultiplier multiplies debuff frequencym from G", () => {
    expect(stackedFrequencyMultiplier(G, ["poisoned", "frozen"])).toBeCloseTo(0.27, 5);
    expect(playerPoisonedFrequencyMultiplier(G, false)).toBe(1);
    expect(playerPoisonedFrequencyMultiplier(G, true)).toBe(0.9);
  });

  it("reads burn interval from G.conditions.burned", () => {
    expect(burnTickIntervalMs(G)).toBe(210);
    expect(burnDurationMs(G)).toBe(BURN_DURATION_MS_SERVER);
  });

  it("reads charge glove frequency from G.conditions", () => {
    expect(chargeBuffFrequencyFromG(G, { power: { key: "power" } })).toBeCloseTo(3.6, 5);
    expect(chargeBuffFrequencyFromG(G, { xpower: { key: "xpower" } })).toBeCloseTo(4.8, 5);
    expect(chargeBuffDurationMs(G, "power")).toBe(4000);
  });

  it("reads charge glove attack mp_cost from G.conditions", () => {
    expect(chargeBuffAttackMpCostDelta(G, { power: { key: "power" } })).toBe(-200);
    expect(chargeBuffAttackMpCostDelta(G, { xpower: { key: "xpower" } })).toBe(-300);
    expect(chargeBuffAttackMpCostDelta(G, {})).toBe(0);
  });

  it("reads sugarrush buff stats from G.conditions", () => {
    expect(sugarrushFrequencyBonus(G)).toBeCloseTo(2.4, 10);
    expect(sugarrushDurationMs(G)).toBe(10_000);
    expect(sugarrushAttackMpCostDelta(G)).toBe(-200);
  });

  it("reads incdmgamp from G.conditions", () => {
    expect(conditionIncDmgAmp(G, "marked")).toBe(10);
    expect(conditionIncDmgAmp(G, "cursed")).toBe(20);
    expect(conditionIncDmgAmp(G, "missing")).toBe(0);
  });

  it("conditionAffectsIncomingDps uses G frequencym, blocked, and output", () => {
    expect(conditionAffectsIncomingDps(G, "cursed")).toBe(true);
    expect(conditionAffectsIncomingDps(G, "stunned")).toBe(true);
    expect(conditionAffectsIncomingDps(G, "frozen")).toBe(true);
    expect(conditionAffectsIncomingDps(G, "tangled")).toBe(false);
  });

  it("maps bash gear ability to stunned condition", () => {
    expect(abilityProcConditionKey("bash")).toBe("stunned");
  });

  it("conditionDisablesMonster mirrors server is_disabled", () => {
    expect(conditionDisablesMonster(G, "stunned")).toBe(true);
    expect(conditionDisablesMonster(G, "deepfreezed")).toBe(true);
    expect(conditionDisablesMonster(G, "fingered")).toBe(true);
    expect(conditionDisablesMonster(G, "sleeping")).toBe(true);
    expect(conditionDisablesMonster(G, "frozen")).toBe(false);
  });

  it("estimateMonsterDisabledUptime stacks stun stat uptime", () => {
    const uptime = estimateMonsterDisabledUptime({
      G,
      playerStun: 100,
      playerDamageType: "physical",
      playerHitFrequency: 1,
    });
    expect(uptime).toBeGreaterThan(0.5);
    expect(uptime).toBeLessThanOrEqual(1);
  });

  it("playerOutgoingDebuffFromSchedules weights blocked stoned uptime from G", () => {
    const impact = playerOutgoingDebuffFromSchedules(
      G,
      [{ key: "stoned", cooldownMs: 6400, durationMs: 4000 }],
      (_schedule, uptime) => `~${(uptime * 100).toFixed(0)}% uptime`,
    );
    expect(impact.lines.some((l) => l.key === "stoned")).toBe(true);
    expect(impact.frequencyMultiplier).toBeCloseTo(0.375, 2);
    expect(impact.skillBlockMultiplier).toBeCloseTo(0.375, 2);
  });

  it("applyExpectedFrozenSpeed blends G.conditions.frozen.speed", () => {
    expect(frozenConditionSpeed(G)).toBe(-40);
    expect(applyExpectedFrozenSpeed(96, 1, G)).toBe(56);
    expect(applyExpectedFrozenSpeed(96, 0.5, G)).toBe(76);
    expect(applyExpectedFrozenSpeed(96, 0, G)).toBe(96);
    expect(gearAbilityFrozenUptime(G, undefined, 2)).toBe(0);
  });

  it("applyExpectedCursedSpeed blends G.conditions.cursed.speed", () => {
    expect(cursedConditionSpeed(G)).toBe(-20);
    expect(applyExpectedCursedSpeed(96, 1, G)).toBe(76);
    expect(applyExpectedCursedSpeed(96, 0.5, G)).toBe(86);
    expect(applyExpectedCursedSpeed(96, 0, G)).toBe(96);
  });
});
