import type { CustomGData } from "../../GDataContext";
import { conditionDebuffLine, conditionDurationMs, conditionIncDmgAmp } from "./gConditions";
import { incDmgAmpMult } from "./hitModifiers";

export type TargetIncDmgAmpEventSim = {
  /** Refresh a hostile debuff condition on the target (curse, marked, etc.). */
  onCondition: (key: string, t: number) => void;
  incDmgAmpMultAt: (t: number) => number;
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

/** Event-sim target incdmgamp from discrete condition windows (curse, marked, etc.). */
export function createTargetIncDmgAmpEventSim(
  G: CustomGData,
  options?: {
    assumeMarked?: boolean;
    durationMs?: number;
  },
): TargetIncDmgAmpEventSim {
  const activeUntil: Record<string, number> = {};
  const procCounts: Record<string, number> = {};
  const simEnd = options?.durationMs ?? 30_000;

  if (options?.assumeMarked) {
    activeUntil.marked = simEnd;
  }

  return {
    onCondition(key, t) {
      if (conditionIncDmgAmp(G, key) <= 0) return;
      const durationMs = conditionDurationMs(G, key);
      if (durationMs <= 0) return;
      activeUntil[key] = Math.max(activeUntil[key] ?? 0, t + durationMs);
      procCounts[key] = (procCounts[key] ?? 0) + 1;
    },
    incDmgAmpMultAt(t) {
      const amp = targetIncDmgAmpBonusAt(G, activeUntil, t);
      return amp > 0 ? incDmgAmpMult({ incdmgamp: amp }) : 1;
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
