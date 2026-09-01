import { tickBurnDoTs, tickFixedDoTs } from "./conditionModel";
import { processDueTimelineAutoAttacks } from "./combatTimelineAutoAttacks";
import { processTimelineSkillCasts } from "./combatTimelineSkillCasts";
import type { CombatTimelineSimResult } from "./combatTimelineSimResult";
import { timelineStepMs } from "./combatTimelineSchedule";
import { applyMonsterGoldstealHit } from "./monsterGoldsteal";
import { effectivePotionRestore } from "./potionsAndElixirs";

/** Advance the event timeline until durationMs, mutating sim totals and tick state. */
export function runCombatTimelineLoop(sim: CombatTimelineSimResult): void {
  const { loop, tickState, tickCtx, totals, chargeBuffEvent, killBuffEvent, target } = sim;
  const { durationMs } = sim.scalars;

  while (loop.t < durationMs) {
    sim.playerOutgoingEvent?.tick(loop.t);
    chargeBuffEvent?.tick(loop.t);

    while (
      loop.monsterGoldsteal &&
      tickState.goldRemaining != null &&
      loop.effectiveMonsterGoldstealFreq > 0 &&
      loop.t >= loop.nextMonsterGoldstealAt
    ) {
      if (tickState.goldRemaining > 0) {
        const stolen = applyMonsterGoldstealHit(tickState.goldRemaining, loop.rng);
        tickState.goldRemaining = stolen.gold;
        totals.goldStolenTotal += stolen.stolen;
      }
      loop.nextMonsterGoldstealAt += 1000 / loop.effectiveMonsterGoldstealFreq;
    }

    if (loop.poisonousSchedule && loop.t >= loop.nextPcoatAt) {
      loop.poisonousUntil = loop.t + loop.poisonousSchedule.durationMs;
      loop.nextPcoatAt = loop.t + loop.poisonousSchedule.cooldownMs;
    }

    if (loop.mpPotionDef && loop.mpState && loop.t >= loop.nextPotionAt) {
      const restored = effectivePotionRestore(loop.mpPotionDef, sim.G, sim.potionConfig.poisoned);
      loop.mpState.current = Math.min(loop.mpState.max, loop.mpState.current + restored);
      loop.nextPotionAt = loop.t + loop.mpPotionDef.cooldownMs;
    }
    if (loop.hpPotionDef && loop.t >= loop.nextHpPotionAt) {
      loop.nextHpPotionAt = loop.t + loop.hpPotionDef.cooldownMs;
      const restored = effectivePotionRestore(loop.hpPotionDef, sim.G, sim.potionConfig.poisoned);
      tickState.sustainHp += restored;
      totals.potionHpTotal += restored;
    }

    tickCtx.forcePoison = loop.poisonousSchedule != null && loop.t < loop.poisonousUntil;
    processTimelineSkillCasts(loop.t, tickState, tickCtx);
    processDueTimelineAutoAttacks(loop.t, tickState, tickCtx);

    const stepMs = timelineStepMs(loop.t, durationMs, tickState.nextAttackAt);

    const burnTick = tickBurnDoTs(tickState.burns, stepMs);
    tickState.burns = burnTick.burns;
    tickState.abilityDamage += burnTick.damage;
    if (burnTick.damage > 0) {
      tickState.abilityTotals.burn = (tickState.abilityTotals.burn ?? 0) + burnTick.damage;
      tickState.remainingHp = Math.max(0, tickState.remainingHp - burnTick.damage);
    }

    const fixedDotTick = tickFixedDoTs(tickState.fixedDots, stepMs);
    tickState.fixedDots = fixedDotTick.dots;
    if (fixedDotTick.damage > 0) {
      tickState.abilityDamage += fixedDotTick.damage;
      tickState.abilityTotals.eburn = (tickState.abilityTotals.eburn ?? 0) + fixedDotTick.damage;
      tickState.remainingHp = Math.max(0, tickState.remainingHp - fixedDotTick.damage);
    }
    if (fixedDotTick.heal > 0) {
      totals.monsterHealTotal += fixedDotTick.heal;
      tickState.abilityTotals.eheal = (tickState.abilityTotals.eheal ?? 0) + fixedDotTick.heal;
      const maxHp = target.hp ?? tickState.remainingHp;
      tickState.remainingHp = Math.min(maxHp, tickState.remainingHp + fixedDotTick.heal);
    }

    killBuffEvent.tick(stepMs, loop.t);

    if (chargeBuffEvent) {
      totals.chargeBuffFreqIntegral += chargeBuffEvent.frequencyBonusAt(loop.t) * (stepMs / 1000);
    }

    loop.t += stepMs;
  }
}
