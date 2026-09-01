import type { CustomGData } from "../../GDataContext";
import type { ResolvedAutoSwing } from "./attackShareDps";
import { estimateClassBuffUplift } from "./classBuffDps";
import type { KillBuffEventState } from "./killBuffEventSim";
import { gSkill } from "./gIndexTypes";
import { rogueStackMaxFromG } from "./hitModifiers";

export type EventAbilityLine = { key: string; label: string; dps: number; detail: string };

function uniqueOverlayKey(seen: Set<string>, key: string): string | null {
  if (!seen.has(key)) return key;
  const overlayKey = `${key}:overlay`;
  if (!seen.has(overlayKey)) return overlayKey;
  for (let i = 2; i < 20; i += 1) {
    const candidate = `${key}:overlay${i}`;
    if (!seen.has(candidate)) return candidate;
  }
  return null;
}

/** Attribution row: uplift already baked into auto/ability totals; show detail only. */
function attributionLine(
  key: string,
  label: string,
  upliftDps: number,
  detail: string,
): EventAbilityLine {
  const upliftNote = upliftDps > 0 ? ` (~${upliftDps.toFixed(1)} DPS in totals)` : "";
  return { key, label, dps: 0, detail: `${detail}${upliftNote}` };
}

/** Merge rolled ability lines with informational overlays; keys stay unique for React. */
export function mergeEventAbilityLines(
  base: EventAbilityLine[],
  overlays: EventAbilityLine[],
): EventAbilityLine[] {
  const seen = new Set(base.map((line) => line.key));
  const out: EventAbilityLine[] = base.map((line) => ({
    ...line,
    detail: line.detail ?? "",
  }));
  for (const line of overlays) {
    const key = uniqueOverlayKey(seen, line.key);
    if (!key) continue;
    seen.add(key);
    out.push({ ...line, key });
  }
  return out;
}

export function buildEventSimOverlayLines(args: {
  G: CustomGData;
  comboMult: number;
  comboStacks: number;
  fearMult: number;
  fearInfo: { targetCount: number; courageBudget: number; fear: number };
  autoSwing?: ResolvedAutoSwing;
  baseHit: number;
  options?: {
    useSkillRotation?: boolean;
    classKey?: string;
    playerLevel?: number;
    playerMp?: number;
    playerAttackMpCost?: number;
    mpReduction?: number;
    assumeConsumables?: boolean;
    inventory?: string[];
  };
  classBaseOutput: number;
  autoDamage: number;
  hits: number;
  seconds: number;
  buffDisplayHit: number;
  killBuffEvent: KillBuffEventState;
  durationMs: number;
  scaledBaseHit: number;
  sneakBonusDamage: number;
  rogueStackBonusDamage: number;
  sneakMult: number;
  eventReflectReturn?: { dps: number; detail: string } | null;
  eventDreturnReturn?: { dps: number; detail: string } | null;
}): EventAbilityLine[] {
  const {
    G,
    comboMult,
    comboStacks,
    fearMult,
    fearInfo,
    autoSwing,
    baseHit,
    options,
    classBaseOutput,
    autoDamage,
    hits,
    seconds,
    buffDisplayHit,
    killBuffEvent,
    durationMs,
    scaledBaseHit,
    sneakBonusDamage,
    rogueStackBonusDamage,
    sneakMult,
    eventReflectReturn,
    eventDreturnReturn,
  } = args;
  const suffix = " · event sim";
  const overlays: EventAbilityLine[] = [];

  if (comboMult > 1) {
    overlays.push({
      key: "combo",
      label: "Mobbing combo",
      dps: 0,
      detail: `${comboStacks} stacks · ${comboMult.toFixed(2)}× attack${suffix}`,
    });
  }
  if (fearMult < 1) {
    overlays.push({
      key: "fear",
      label: "Fear",
      dps: 0,
      detail: `${fearInfo.targetCount} targets − ${fearInfo.courageBudget} courage → fear ${fearInfo.fear} · ${fearMult}× attack${suffix}`,
    });
  }
  if (autoSwing?.skillKey && autoSwing.perSwingDamage > baseHit) {
    overlays.push({
      key: `skill:${autoSwing.skillKey}`,
      label: autoSwing.skillLabel ?? autoSwing.skillKey,
      dps: 0,
      detail: `${autoSwing.skillDetail ?? "attack-share"}${suffix}`,
    });
  }
  if (options?.useSkillRotation && options.classKey) {
    const classBuffLines = estimateClassBuffUplift(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction: options.mpReduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      baseOutput: classBaseOutput,
      autoAttackDps: autoDamage / seconds,
      hitDamage: buffDisplayHit,
    }).lines;
    for (const line of classBuffLines) {
      overlays.push(
        attributionLine(
          line.key,
          line.label,
          line.dps,
          line.detail ? `${line.detail}${suffix}` : "event sim",
        ),
      );
    }
  }
  for (const line of killBuffEvent.abilityLines({
    durationMs,
    autoDamageTotal: autoDamage,
    hits,
    scaledBaseHit,
    seconds,
    detailSuffix: suffix,
  })) {
    overlays.push(attributionLine(line.key, line.label, line.dps, line.detail));
  }
  if (eventReflectReturn) {
    overlays.push({
      key: "reflection_return",
      label: "Reflection return",
      dps: eventReflectReturn.dps,
      detail: eventReflectReturn.detail,
    });
  }
  if (eventDreturnReturn) {
    overlays.push({
      key: "dreturn_return",
      label: "Damage return",
      dps: eventDreturnReturn.dps,
      detail: eventDreturnReturn.detail,
    });
  }
  if (sneakBonusDamage > 0 && options?.useSkillRotation && options.classKey === "rogue") {
    overlays.push(
      attributionLine(
        "skill:invis",
        gSkill(G, "invis")?.name ?? "Assassin's Smoke",
        sneakBonusDamage / seconds,
        `${sneakMult}× sneak hits${suffix}`,
      ),
    );
  }
  if (rogueStackBonusDamage > 0 && options?.classKey === "rogue") {
    overlays.push(
      attributionLine(
        "stack",
        "Rogue stack",
        rogueStackBonusDamage / seconds,
        `+stack per hit (cap ${rogueStackMaxFromG(G)})${suffix}`,
      ),
    );
  }

  return overlays;
}
