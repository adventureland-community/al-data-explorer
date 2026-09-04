import type { CustomGData } from "../../GDataContext";
import type { GearAbility } from "./estimateAbilityDps";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffDurationMs,
  chargeBuffFrequencyFromG,
  chargeBuffFrequencyGUnits,
  formatGFrequencyDelta,
} from "./gConditions";

export type ChargeBuffEventSim = {
  tick: (t: number) => void;
  frequencyBonusAt: (t: number) => number;
  attackMpCostDeltaAt: (t: number) => number;
  buffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/** Time-weighted average frequency bonus over a timeline (matches event-sim integration). */
export function averageChargeBuffFrequencyBonus(
  sim: Pick<ChargeBuffEventSim, "tick" | "frequencyBonusAt">,
  durationMs: number,
  stepMs = 50,
): number {
  if (durationMs <= 0) return 0;
  let integral = 0;
  for (let t = 0; t < durationMs; t += stepMs) {
    sim.tick(t);
    const dt = Math.min(stepMs, durationMs - t) / 1000;
    integral += sim.frequencyBonusAt(t) * dt;
  }
  return integral / (durationMs / 1000);
}

/** Event-sim power/xpower glove buff windows (assumeChargeBuffs: auto-cast on cooldown). */
export function createChargeBuffEventSim(
  G: CustomGData,
  abilities: Record<string, GearAbility>,
): ChargeBuffEventSim | null {
  const abilityKey = abilities.xpower ? "xpower" : abilities.power ? "power" : null;
  if (!abilityKey) return null;

  const freqG = chargeBuffFrequencyGUnits(G, abilities);
  const freqBonus = chargeBuffFrequencyFromG(G, abilities);
  const mpDelta = chargeBuffAttackMpCostDelta(G, abilities);
  if (freqBonus <= 0 && mpDelta === 0) return null;

  const durationMs = chargeBuffDurationMs(G, abilityKey);
  const cooldownMs = G.skills?.[abilityKey]?.cooldown ?? 500;
  let buffUntil = durationMs;
  let nextCastAt = 0;
  let castCount = 0;

  return {
    tick(t) {
      if (t >= nextCastAt) {
        buffUntil = Math.max(buffUntil, t + durationMs);
        nextCastAt = t + cooldownMs;
        castCount += 1;
      }
    },
    frequencyBonusAt(t) {
      return t < buffUntil ? freqBonus : 0;
    },
    attackMpCostDeltaAt(t) {
      return t < buffUntil ? mpDelta : 0;
    },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- API matches other event sim buffLines(G)
    buffLines(_simG: CustomGData) {
      const mpDetail = mpDelta !== 0 ? ` · ${mpDelta > 0 ? "+" : ""}${mpDelta} attack mp_cost` : "";
      return [
        {
          key: abilityKey,
          label: `${abilityKey} buff`,
          detail: `${formatGFrequencyDelta(freqG)}${mpDetail} · ${castCount} casts (event sim)`,
        },
      ];
    },
  };
}
