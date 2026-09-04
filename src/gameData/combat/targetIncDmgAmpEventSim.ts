import type { CustomGData } from "../../GDataContext";
import {
  conditionAffectsIncomingDps,
  conditionDebuffLine,
  conditionDisablesMonster,
  conditionDurationMs,
  conditionIncDmgAmp,
} from "./gConditions";
import { incDmgAmpMult } from "./hitModifiers";
import {
  activeMonsterIncomingMultipliersAt,
  type MonsterIncomingDebuffMultipliers,
} from "./monsterIncomingDebuffEventSim";
import { isPurifyStrippableCondition } from "./purifyStrip";

export type TargetConditionStripResult = {
  keys: string[];
  count: number;
};

export type TargetIncDmgAmpEventSim = {
  /** Refresh a hostile debuff condition on the target (curse, marked, stunned, etc.). */
  onCondition: (key: string, t: number, durationMs?: number) => void;
  incDmgAmpMultAt: (t: number) => number;
  /** Server is_disabled — stunned, deepfreezed, sleeping, etc. */
  isMonsterDisabledAt: (t: number) => boolean;
  /**
   * Live monster→player attack multipliers from target debuffs
   * (cursed output, frozen/poisoned frequencym, blocked).
   */
  multipliersAt: (t: number) => MonsterIncomingDebuffMultipliers;
  /** Strippable conditions currently open on the target (server purify loop). */
  activeStripKeysAt: (t: number) => string[];
  /**
   * Server complete_attack purify: delete strippable target.s conditions.
   * Returns how many were removed (+400 each on the purify hit).
   */
  stripAt: (t: number) => TargetConditionStripResult;
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

function targetIncDmgAmpBonusAt(
  G: CustomGData,
  activeUntil: Record<string, number>,
  t: number,
): number {
  let amp = 0;
  for (const [key, until] of Object.entries(activeUntil)) {
    if (t >= until) continue;
    const bonus = conditionIncDmgAmp(G, key);
    if (bonus > 0) amp += bonus;
  }
  return amp;
}

/** Event-sim target debuff windows (incdmgamp, disable, incoming attack mults). */
export function createTargetIncDmgAmpEventSim(
  G: CustomGData,
  options?: {
    assumeMarked?: boolean;
    durationMs?: number;
  },
): TargetIncDmgAmpEventSim {
  const ampActiveUntil: Record<string, number> = {};
  const disabledUntil: Record<string, number> = {};
  /** Conditions that change monster→player freq/output/block (Incoming parity). */
  const incomingUntil: Record<string, number> = {};
  /** All strippable conditions applied via onCondition (purify parity). */
  const conditionUntil: Record<string, number> = {};
  const procCounts: Record<string, number> = {};
  const simEnd = options?.durationMs ?? 30_000;

  if (options?.assumeMarked) {
    ampActiveUntil.marked = simEnd;
    conditionUntil.marked = simEnd;
  }

  const activeStripKeysAt = (t: number): string[] => {
    const keys: string[] = [];
    for (const [key, until] of Object.entries(conditionUntil)) {
      if (t >= until) continue;
      if (!isPurifyStrippableCondition(G, key)) continue;
      keys.push(key);
    }
    return keys;
  };

  return {
    onCondition(key, t, durationOverrideMs) {
      const durationMs = durationOverrideMs ?? conditionDurationMs(G, key);
      if (durationMs <= 0) return;
      const until = t + durationMs;
      if (isPurifyStrippableCondition(G, key)) {
        conditionUntil[key] = Math.max(conditionUntil[key] ?? 0, until);
      }
      if (conditionIncDmgAmp(G, key) > 0) {
        ampActiveUntil[key] = Math.max(ampActiveUntil[key] ?? 0, until);
        procCounts[key] = (procCounts[key] ?? 0) + 1;
      }
      if (conditionDisablesMonster(G, key)) {
        disabledUntil[key] = Math.max(disabledUntil[key] ?? 0, until);
      }
      if (conditionAffectsIncomingDps(G, key)) {
        incomingUntil[key] = Math.max(incomingUntil[key] ?? 0, until);
        if (!(conditionIncDmgAmp(G, key) > 0)) {
          procCounts[key] = (procCounts[key] ?? 0) + 1;
        }
      }
    },
    incDmgAmpMultAt(t) {
      const amp = targetIncDmgAmpBonusAt(G, ampActiveUntil, t);
      return amp > 0 ? incDmgAmpMult({ incdmgamp: amp }) : 1;
    },
    isMonsterDisabledAt(t) {
      for (const until of Object.values(disabledUntil)) {
        if (t < until) return true;
      }
      return false;
    },
    multipliersAt(t) {
      return activeMonsterIncomingMultipliersAt(G, incomingUntil, t);
    },
    activeStripKeysAt,
    stripAt(t) {
      const keys = activeStripKeysAt(t);
      for (const key of keys) {
        delete conditionUntil[key];
        delete ampActiveUntil[key];
        delete disabledUntil[key];
        delete incomingUntil[key];
      }
      return { keys, count: keys.length };
    },
    debuffLines(simG) {
      const lines: { key: string; label: string; detail: string }[] = [];
      for (const [key, count] of Object.entries(procCounts)) {
        if (!count) continue;
        lines.push(conditionDebuffLine(simG, key, `on target · ${count} procs (event sim)`));
      }
      if (options?.assumeMarked) {
        lines.push(
          conditionDebuffLine(
            simG,
            "marked",
            `+${conditionIncDmgAmp(simG, "marked") || 10}% damage taken (hunter's mark assumed)`,
          ),
        );
      }
      return lines;
    },
  };
}
