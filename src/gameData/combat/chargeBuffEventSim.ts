import type { CustomGData } from "../../GDataContext";
import type { GearAbility } from "./estimateAbilityDps";
import {
  chargeBuffAttackMpCostDelta,
  chargeBuffDurationMs,
  chargeBuffFrequencyFromG,
} from "./gConditions";

export type ChargeBuffEventSim = {
  tick: (t: number) => void;
  frequencyBonusAt: (t: number) => number;
  attackMpCostDeltaAt: (t: number) => number;
  buffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

/** Event-sim power/xpower glove buff windows (assumeChargeBuffs: auto-cast on cooldown). */
export function createChargeBuffEventSim(
  G: CustomGData,
  abilities: Record<string, GearAbility>,
): ChargeBuffEventSim | null {
  const abilityKey = abilities.xpower ? "xpower" : abilities.power ? "power" : null;
  if (!abilityKey) return null;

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
          detail: `+${freqBonus} frequency${mpDetail} · ${castCount} casts (event sim)`,
        },
      ];
    },
  };
}
