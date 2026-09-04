import type { CustomGData } from "../../GDataContext";
import { rollAbilityProcsOnHit, tryRollStunStatProc } from "./abilityProc";
import type { GearAbility } from "./estimateAbilityDps";
import type { HitDamageTarget } from "./estimateHitDamage";
import {
  conditionAffectsIncomingDps,
  conditionApplyChance,
  conditionDebuffLine,
  conditionDurationMs,
  conditionDurationResistScale,
  conditionFrequencyMultiplier,
  conditionBlocksAttacks,
  conditionOutputFactor,
  STUN_PROC_DURATION_MS_SERVER,
  type ConditionResistStats,
  type SkillUtilityDebuffSchedule,
} from "./gConditions";
import type { MapProcMultipliers } from "./mapProcMultipliers";
import type { CombatEntity } from "./types";
import {
  applyWovenProc,
  createWovenStackState,
  wovenDebuffDetail,
  wovenStacksAt,
  type WovenStackState,
} from "./wovenStackEventSim";

export type MonsterIncomingDebuffMultipliers = {
  frequencyMultiplier: number;
  outputMultiplier: number;
  blocksAttacks: boolean;
};

/** Combine fully-active monster incoming debuffs at time t. */
export function activeMonsterIncomingMultipliersAt(
  G: CustomGData,
  activeUntilByKey: Record<string, number>,
  t: number,
): MonsterIncomingDebuffMultipliers {
  let frequencyMultiplier = 1;
  let outputMultiplier = 1;
  let blocksAttacks = false;

  for (const [key, until] of Object.entries(activeUntilByKey)) {
    if (t >= until) continue;
    if (!conditionAffectsIncomingDps(G, key)) continue;
    const freqFactor = conditionFrequencyMultiplier(G, key);
    if (freqFactor < 1) frequencyMultiplier *= freqFactor;
    outputMultiplier *= conditionOutputFactor(G, key);
    if (conditionBlocksAttacks(G, key)) blocksAttacks = true;
  }

  return { frequencyMultiplier, outputMultiplier, blocksAttacks };
}

export type MonsterIncomingDebuffEventSim = {
  tick: (t: number) => void;
  onPlayerHit: (t: number, hitDamage: number, targetHp?: number) => void;
  multipliersAt: (t: number) => MonsterIncomingDebuffMultipliers;
  /** Active target (monster) debuff aura windows at t — for Incoming Timeline. */
  targetDebuffAurasAt: (t: number) => { key: string; label: string; endMs: number }[];
  debuffLines: (G: CustomGData) => { key: string; label: string; detail: string }[];
};

const NOOP_INCOMING_MULTIPLIERS: MonsterIncomingDebuffMultipliers = {
  frequencyMultiplier: 1,
  outputMultiplier: 1,
  blocksAttacks: false,
};

/** No-op debuff sim for poisonous-only incoming timelines. */
export function createNoopMonsterIncomingDebuffEventSim(): MonsterIncomingDebuffEventSim {
  return {
    tick() {},
    onPlayerHit() {},
    multipliersAt() {
      return NOOP_INCOMING_MULTIPLIERS;
    },
    targetDebuffAurasAt() {
      return [];
    },
    debuffLines() {
      return [];
    },
  };
}

type MonsterIncomingDebuffEventSimOptions = {
  playerAbilities?: Record<string, GearAbility>;
  playerStun?: number;
  playerDamageType?: string;
  skillUtilityDebuffs?: SkillUtilityDebuffSchedule[];
  targetImmune?: boolean;
  targetResist?: ConditionResistStats;
  mapProc?: MapProcMultipliers;
  rng?: () => number;
  /** Woven stack cap uses monster (20) vs player (5) limits. */
  targetIsMonster?: boolean;
};

function applyTargetCondition(
  G: CustomGData,
  activeUntil: Record<string, number>,
  procCounts: Record<string, number>,
  key: string,
  t: number,
  targetResist: ConditionResistStats | undefined,
  durationOverrideMs?: number,
): void {
  const durationMs =
    (durationOverrideMs ?? conditionDurationMs(G, key)) *
    conditionDurationResistScale(G, key, targetResist);
  if (durationMs <= 0) return;
  activeUntil[key] = Math.max(activeUntil[key] ?? 0, t + durationMs);
  procCounts[key] = (procCounts[key] ?? 0) + 1;
}

/** Event-sim monster frequency/output debuffs from player hits and utility skills. */
export function createMonsterIncomingDebuffEventSim(
  G: CustomGData,
  options: MonsterIncomingDebuffEventSimOptions,
): MonsterIncomingDebuffEventSim | null {
  if (options.targetImmune) return null;

  const activeUntil: Record<string, number> = {};
  const procCounts: Record<string, number> = {};
  const wovenState: WovenStackState = createWovenStackState();
  let peakWovenStacks = 0;
  const targetIsMonster = options.targetIsMonster ?? true;
  const rng = options.rng ?? Math.random;
  const schedules = options.skillUtilityDebuffs ?? [];
  const nextCastAt = new Map(schedules.map((schedule) => [schedule.key, 0]));
  const castCounts: Record<string, number> = {};

  const hasGearProcs = Boolean(
    options.playerAbilities && Object.keys(options.playerAbilities).length > 0,
  );
  const hasStun = (options.playerStun ?? 0) > 0 && options.playerDamageType === "physical";
  if (!hasGearProcs && !hasStun && schedules.length === 0) return null;

  return {
    tick(t) {
      for (const schedule of schedules) {
        const next = nextCastAt.get(schedule.key) ?? 0;
        if (t < next) continue;
        const applyChance = conditionApplyChance(G, schedule.key, options.targetResist);
        if (applyChance > 0 && rng() < applyChance) {
          applyTargetCondition(
            G,
            activeUntil,
            procCounts,
            schedule.key,
            t,
            options.targetResist,
            schedule.durationMs,
          );
        }
        nextCastAt.set(schedule.key, t + schedule.cooldownMs);
        castCounts[schedule.key] = (castCounts[schedule.key] ?? 0) + 1;
      }
    },
    onPlayerHit(t, hitDamage, targetHp) {
      if (hitDamage <= 0) return;
      const procTarget: HitDamageTarget = { hp: targetHp };

      if (options.playerAbilities) {
        const procs = rollAbilityProcsOnHit(hitDamage, options.playerAbilities, rng, {
          G,
          mapProc: options.mapProc,
          target: procTarget,
        });
        for (const [key, count] of Object.entries(procs.debuffProcs)) {
          for (let i = 0; i < count; i++) {
            if (key === "woven") {
              procCounts.woven = (procCounts.woven ?? 0) + 1;
              applyWovenProc(G, wovenState, t, options.targetResist, targetIsMonster);
              peakWovenStacks = Math.max(peakWovenStacks, wovenState.stacks);
            } else if (conditionAffectsIncomingDps(G, key)) {
              applyTargetCondition(G, activeUntil, procCounts, key, t, options.targetResist);
            }
          }
        }
      }

      if (hasStun) {
        const stunCounts: Record<string, number> = {};
        tryRollStunStatProc(
          hitDamage,
          {
            stun: options.playerStun,
            damage_type: options.playerDamageType as CombatEntity["damage_type"],
          },
          procTarget,
          stunCounts,
          rng,
        );
        if (stunCounts.stunned) {
          applyTargetCondition(
            G,
            activeUntil,
            procCounts,
            "stunned",
            t,
            options.targetResist,
            STUN_PROC_DURATION_MS_SERVER,
          );
        }
      }
    },
    multipliersAt(t) {
      return activeMonsterIncomingMultipliersAt(G, activeUntil, t);
    },
    targetDebuffAurasAt(t) {
      const auras: { key: string; label: string; endMs: number }[] = [];
      for (const [key, until] of Object.entries(activeUntil)) {
        if (t >= until) continue;
        const label = G.conditions?.[key as keyof typeof G.conditions]?.name ?? key;
        auras.push({ key, label, endMs: until });
      }
      if (wovenStacksAt(wovenState, t) > 0) {
        auras.push({
          key: "woven",
          label: G.conditions?.woven?.name ?? "Woven",
          endMs: wovenState.until,
        });
      }
      return auras;
    },
    debuffLines(simG) {
      const lines: { key: string; label: string; detail: string }[] = [];
      for (const [key, count] of Object.entries(procCounts)) {
        if (!count) continue;
        if (key === "woven") {
          lines.push(
            conditionDebuffLine(simG, key, wovenDebuffDetail(peakWovenStacks, count, simG)),
          );
          continue;
        }
        if (!conditionAffectsIncomingDps(simG, key)) continue;
        lines.push(conditionDebuffLine(simG, key, `${count} procs (event sim)`));
      }
      for (const schedule of schedules) {
        const count = castCounts[schedule.key];
        if (!count) continue;
        const cdSec = (schedule.cooldownMs / 1000).toFixed(1);
        lines.push(
          conditionDebuffLine(
            simG,
            schedule.key,
            `skill rotation · ${count} casts · ${cdSec}s cd (event sim)`,
          ),
        );
      }
      return lines;
    },
  };
}
