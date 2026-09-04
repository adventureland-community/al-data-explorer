import {
  killBuffAbilityLines,
  type KillBuffAbilityLine,
  type KillBuffOnKillConfig,
} from "./killBuffDps";

export type KillBuffEventState = {
  outputMult: (t: number) => number;
  freqBonus: (t: number) => number;
  tick: (stepMs: number, t: number) => void;
  onSkillHit: (skillKey: string, dmg: number, targetHp: number, t: number) => void;
  recordAutoHit: (hit: number, outputMult: number) => void;
  abilityLines: (args: {
    durationMs: number;
    autoDamageTotal: number;
    hits: number;
    scaledBaseHit: number;
    seconds: number;
    detailSuffix: string;
  }) => KillBuffAbilityLine[];
};

/** Transient kill-buff overlay for event-driven combat (e.g. paladin purifier). */
export function createKillBuffEventState(
  config: KillBuffOnKillConfig | null,
  classBaseOutput: number,
): KillBuffEventState {
  let activeUntil = 0;
  let activeMs = 0;
  let autoDamageNoBuff = 0;

  const isActive = (t: number) => config != null && t < activeUntil;

  return {
    outputMult(t) {
      if (!config || !isActive(t) || config.attackMultWhenActive <= 1) return 1;
      return config.attackMultWhenActive;
    },
    freqBonus(t) {
      if (!config || !isActive(t)) return 0;
      return config.frequencyBonus;
    },
    tick(stepMs, t) {
      if (config && isActive(t)) activeMs += stepMs;
    },
    onSkillHit(skillKey, dmg, targetHp, t) {
      if (!config || skillKey !== config.skillKey) return;
      if (dmg > 0 && dmg >= targetHp) {
        activeUntil = Math.max(activeUntil, t + config.durationMs);
      }
    },
    recordAutoHit(hit, mult) {
      if (mult <= 1) {
        autoDamageNoBuff += hit;
      } else {
        autoDamageNoBuff += hit / mult;
      }
    },
    abilityLines({ durationMs, autoDamageTotal, hits, scaledBaseHit, seconds, detailSuffix }) {
      if (!config || activeMs <= 0) return [];
      const uptime = activeMs / durationMs;
      const baseAutoDps = autoDamageNoBuff / seconds;
      const avgHit = hits > 0 ? autoDamageTotal / hits : scaledBaseHit;
      return killBuffAbilityLines({
        config,
        uptime,
        hitDamage: avgHit,
        autoAttackDps: baseAutoDps,
        baseOutput: classBaseOutput,
        detailSuffix,
      });
    },
  };
}
