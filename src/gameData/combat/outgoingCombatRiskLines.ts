import { outgoingDreturnRisk, outgoingDreturnRiskBlended } from "./fearAndSneak";
import { outgoingReflectionRisk, outgoingReflectionRiskBlended } from "./hitModifiers";
import type { CustomGData } from "../../GDataContext";
import type { CombatEntity, DpsBreakdown } from "./types";

export type OutgoingCombatRiskArgs = {
  hitDamageBeforeReflection: number;
  attackBeforeMitigation: number;
  hitFrequency: number;
  /** Magical hits for reflection risk; defaults to hitFrequency. */
  reflectionHitFrequency?: number;
  /** Physical melee hits for dreturn; defaults to hitFrequency. */
  dreturnHitFrequency?: number;
  /** Per-skill commence_attack for dreturn (cleave, quickstab, …). */
  G?: CustomGData;
  skillLines?: { key: string; dps: number }[];
  splashTargetCount?: number;
  autoHitFrequency?: number;
  playerMp?: number;
  /** Event sim measured dreturn self-damage (overrides blended estimate). */
  measuredDreturnPerSecond?: number;
  /** Event sim measured reflection self-damage (overrides blended estimate). */
  measuredReflectionPerSecond?: number;
};

/** Self-damage risk from hitting reflective / dreturn monsters (complete_attack). */
export function buildOutgoingCombatRiskLines(
  source: Pick<CombatEntity, "damage_type" | "attack" | "range">,
  target: { reflection?: number; dreturn?: number },
  args: OutgoingCombatRiskArgs,
): NonNullable<DpsBreakdown["riskLines"]> {
  const lines: NonNullable<DpsBreakdown["riskLines"]> = [];
  const reflection =
    args.measuredReflectionPerSecond != null && args.measuredReflectionPerSecond > 0
      ? {
          perSecond: args.measuredReflectionPerSecond,
          detail: `${target.reflection ?? 0}% reflect · measured (event sim)`,
        }
      : args.G
      ? outgoingReflectionRiskBlended(
          args.G,
          source,
          target,
          args.attackBeforeMitigation,
          args.autoHitFrequency ?? args.hitFrequency,
          args.skillLines,
          args.splashTargetCount ?? 0,
          args.playerMp,
        )
      : outgoingReflectionRisk(
          source,
          target,
          args.hitDamageBeforeReflection,
          args.reflectionHitFrequency ?? args.hitFrequency,
        );
  if (reflection) {
    lines.push({
      key: "reflection",
      label: "Reflect risk",
      perSecond: reflection.perSecond,
      detail: reflection.detail,
    });
  }
  const dreturn =
    args.measuredDreturnPerSecond != null && args.measuredDreturnPerSecond > 0
      ? {
          perSecond: args.measuredDreturnPerSecond,
          detail: `${target.dreturn ?? 0}% dreturn · measured (event sim)`,
        }
      : args.G
      ? outgoingDreturnRiskBlended(
          args.G,
          source,
          target,
          args.attackBeforeMitigation,
          args.autoHitFrequency ?? args.hitFrequency,
          args.skillLines,
          args.splashTargetCount ?? 0,
        )
      : outgoingDreturnRisk(source, target, args.dreturnHitFrequency ?? args.hitFrequency, {
          attackBeforeMitigation: args.attackBeforeMitigation,
        });
  if (dreturn) {
    lines.push({
      key: "dreturn",
      label: "Damage return",
      perSecond: dreturn.perSecond,
      detail: dreturn.detail,
    });
  }
  return lines;
}
