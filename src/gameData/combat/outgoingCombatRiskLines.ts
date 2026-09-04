import { outgoingDreturnRisk, outgoingDreturnRiskBlended } from "./fearAndSneak";
import { outgoingReflectionRisk, outgoingReflectionRiskBlended } from "./outgoingReflectionRisk";
import type { CustomGData } from "../../GDataContext";
import type { CombatEntity, DpsBreakdown } from "./types";

export type OutgoingCombatRiskArgs = {
  hitDamageBeforeReflection: number;
  /** Pre-mitigation attack used by dreturn (may include mobbing combo). */
  attackBeforeMitigation: number;
  /**
   * Pre-combo commence for reflection rewrite (server reflects before combo).
   * Defaults to attackBeforeMitigation when omitted.
   */
  preComboAttackBeforeMitigation?: number;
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

type ReflectionRiskSource = Pick<
  CombatEntity,
  "damage_type" | "attack" | "range" | "resistance" | "rpiercing" | "avoidance" | "incdmgamp"
>;

/** Self-damage risk from hitting reflective / dreturn monsters (complete_attack). */
export function buildOutgoingCombatRiskLines(
  source: ReflectionRiskSource,
  target: { reflection?: number; dreturn?: number; rpiercing?: number },
  args: OutgoingCombatRiskArgs,
): NonNullable<DpsBreakdown["riskLines"]> {
  const lines: NonNullable<DpsBreakdown["riskLines"]> = [];
  const reflectionCommence = args.preComboAttackBeforeMitigation ?? args.attackBeforeMitigation;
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
          reflectionCommence,
          args.autoHitFrequency ?? args.hitFrequency,
          args.skillLines,
          args.splashTargetCount ?? 0,
          args.playerMp,
        )
      : outgoingReflectionRisk(
          source,
          target,
          reflectionCommence,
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
