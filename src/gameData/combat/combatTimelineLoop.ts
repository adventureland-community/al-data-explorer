import { tickBurnDoTs, tickFixedDoTs } from "./conditionModel";
import { processDueTimelineAutoAttacks } from "./combatTimelineAutoAttacks";
import { processTimelineSkillCasts } from "./combatTimelineSkillCasts";
import type { CombatTimelineSimResult } from "./combatTimelineSimResult";
import { timelineStepMs } from "./combatTimelineSchedule";
import { applyMonsterGoldstealHit } from "./monsterGoldsteal";
import { effectivePotionRestore } from "./potionsAndElixirs";
import {
  applyTimelineAura,
  noteTimelineAuraTick,
  pushTimelineResourceSample,
} from "./combatTimelineEvents";
import {
  applyPlayerHpDelta,
  markTimelinePlayerDeathIfRipped,
  sampleTimelineHpPools,
} from "./combatTimelineHp";
import { processDueTimelineIncomingAutos } from "./combatTimelineIncomingAutos";
import {
  processDueTimelineMonsterHeals,
  processDueTimelineMonsterDegens,
  nextTimelineMonsterHealAt,
  nextTimelineMonsterDegenAt,
} from "./combatTimelineMonsterHeal";
import {
  processDueTimelineMonsterAbilityHits,
  nextTimelineMonsterAbilityHitAt,
} from "./combatTimelineMonsterAbilityHits";
import { resolveTimelineMshieldActive } from "./combatTimelineMshield";

/** Advance the event timeline until durationMs, mutating sim totals and tick state. */
export function runCombatTimelineLoop(sim: CombatTimelineSimResult): void {
  const { loop, tickState, tickCtx, totals, chargeBuffEvent, killBuffEvent, target, G, options } =
    sim;
  const { durationMs } = sim.scalars;
  const chargeLabel = G.skills?.xpower?.name ?? G.skills?.power?.name ?? "Charge buff";
  const mshieldActive = resolveTimelineMshieldActive(G, options);
  const secondChanceAttr0 = sim.abilities.secondchance?.attr0 ?? 0;
  const mshieldOpts = {
    mshieldActive,
    playerLevel: options?.playerLevel ?? 80,
    G,
    mpState: loop.mpState,
    secondChanceAttr0,
    secondChanceLabel: "Second Chance",
    rng: loop.rng,
    assumePlayerInvincible: options?.assumePlayerInvincible,
  };
  if (mshieldActive) {
    const label = G.conditions?.mshield?.name ?? "Mana Shield";
    applyTimelineAura(tickState.timelineAuras, "mshield", label, "player", 0, durationMs);
  }

  while (loop.t < durationMs) {
    // Catch-all rip after dreturn/reflection/self-damage earlier in the fight.
    markTimelinePlayerDeathIfRipped(tickState, loop.t, options?.assumePlayerInvincible);
    const alive = tickState.deathAtMs == null;

    if (alive) {
      sim.playerOutgoingEvent?.tick(loop.t);
      chargeBuffEvent?.tick(loop.t);

      if (chargeBuffEvent) {
        const stepGuess = timelineStepMs(loop.t, durationMs, tickState.nextAttackAt);
        if (chargeBuffEvent.frequencyBonusAt(loop.t) > 0) {
          applyTimelineAura(
            tickState.timelineAuras,
            "charge",
            chargeLabel,
            "player",
            loop.t,
            loop.t + stepGuess,
          );
        }
      }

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
        const poisonousLabel = G.conditions?.poisonous?.name ?? "Poisonous";
        applyTimelineAura(
          tickState.timelineAuras,
          "poisonous",
          poisonousLabel,
          "player",
          loop.t,
          loop.poisonousUntil,
        );
      }

      if (loop.mpPotionDef && loop.mpState && loop.t >= loop.nextPotionAt) {
        const livePoisoned =
          Boolean(sim.potionConfig.poisoned) ||
          Boolean(sim.playerOutgoingEvent?.isPoisonedAt(loop.t));
        const restored = effectivePotionRestore(loop.mpPotionDef, sim.G, livePoisoned);
        loop.mpState.current = Math.min(loop.mpState.max, loop.mpState.current + restored);
        loop.nextPotionAt = loop.t + loop.mpPotionDef.cooldownMs;
        pushTimelineResourceSample(tickState.timelineMpSamples, loop.t, loop.mpState.current);
      }
      if (loop.hpPotionDef && loop.t >= loop.nextHpPotionAt) {
        loop.nextHpPotionAt = loop.t + loop.hpPotionDef.cooldownMs;
        const livePoisoned =
          Boolean(sim.potionConfig.poisoned) ||
          Boolean(sim.playerOutgoingEvent?.isPoisonedAt(loop.t));
        const restored = effectivePotionRestore(loop.hpPotionDef, sim.G, livePoisoned);
        tickState.sustainHp += restored;
        totals.potionHpTotal += restored;
        applyPlayerHpDelta(tickState, restored);
      }

      const targetMaxHp = target.hp ?? tickState.timelineTargetHpMax;
      loop.nextMonsterAutoAt = processDueTimelineIncomingAutos(
        loop.t,
        tickState,
        loop,
        totals,
        targetMaxHp,
        mshieldOpts,
      );
      processDueTimelineMonsterHeals(loop.t, tickState, loop, totals, targetMaxHp);
      processDueTimelineMonsterDegens(loop.t, tickState, loop, totals);
      processDueTimelineMonsterAbilityHits(loop.t, tickState, loop, G, {
        rng: loop.rng,
        playerTarget: sim.source,
        mshield: mshieldOpts,
        livePlayerAt: loop.liveIncomingPlayerAt,
        monsterAttackMultAt: loop.monsterAttackMultAt,
      });

      tickCtx.forcePoison = loop.poisonousSchedule != null && loop.t < loop.poisonousUntil;
      processTimelineSkillCasts(loop.t, tickState, tickCtx);
      processDueTimelineAutoAttacks(loop.t, tickState, tickCtx);
      markTimelinePlayerDeathIfRipped(tickState, loop.t, options?.assumePlayerInvincible);
    }

    if (loop.mpState && alive) {
      pushTimelineResourceSample(tickState.timelineMpSamples, loop.t, loop.mpState.current);
    }
    sampleTimelineHpPools(tickState, loop.t);

    const nextWake = alive
      ? Math.min(
          tickState.nextAttackAt,
          loop.nextMonsterAutoAt,
          nextTimelineMonsterHealAt(loop.monsterHealSchedules),
          nextTimelineMonsterDegenAt(loop.monsterDegenSchedules),
          nextTimelineMonsterAbilityHitAt(loop.monsterAbilityHitSchedules),
        )
      : durationMs;
    const stepMs = timelineStepMs(loop.t, durationMs, nextWake);

    if (alive) {
      const burnTick = tickBurnDoTs(tickState.burns, stepMs);
      tickState.burns = burnTick.burns;
      tickState.abilityDamage += burnTick.damage;
      if (burnTick.damage > 0) {
        tickState.abilityTotals.burn = (tickState.abilityTotals.burn ?? 0) + burnTick.damage;
        tickState.remainingHp = Math.max(0, tickState.remainingHp - burnTick.damage);
        const burnedLabel = G.conditions?.burned?.name ?? "Burned";
        const burnEnd = loop.t + Math.max(stepMs, ...tickState.burns.map((b) => b.msRemaining), 0);
        applyTimelineAura(
          tickState.timelineAuras,
          "burned",
          burnedLabel,
          "target",
          loop.t,
          burnEnd,
        );
        noteTimelineAuraTick(tickState.timelineAuras, "burned", loop.t);
      }

      const playerBurnTick = tickBurnDoTs(tickState.playerBurns, stepMs);
      tickState.playerBurns = playerBurnTick.burns;
      if (playerBurnTick.damage > 0) {
        applyPlayerHpDelta(tickState, -playerBurnTick.damage);
        markTimelinePlayerDeathIfRipped(tickState, loop.t, options?.assumePlayerInvincible);
        const burnedLabel = G.conditions?.burned?.name ?? "Burned";
        const burnEnd =
          loop.t + Math.max(stepMs, ...tickState.playerBurns.map((b) => b.msRemaining), 0);
        applyTimelineAura(
          tickState.timelineAuras,
          "burned",
          burnedLabel,
          "player",
          loop.t,
          burnEnd,
        );
        noteTimelineAuraTick(tickState.timelineAuras, "burned", loop.t);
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
    }

    loop.t += stepMs;
  }

  if (loop.mpState) {
    pushTimelineResourceSample(tickState.timelineMpSamples, durationMs, loop.mpState.current, 0);
  }
  sampleTimelineHpPools(tickState, durationMs, 0);
}
