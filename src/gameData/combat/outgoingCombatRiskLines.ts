import { outgoingDreturnRisk } from "./fearAndSneak";
import { outgoingReflectionRisk } from "./hitModifiers";
import type { CombatEntity, DpsBreakdown } from "./types";

export type OutgoingCombatRiskArgs = {
  hitDamageBeforeReflection: number;
  attackBeforeMitigation: number;
  hitFrequency: number;
  /** Magical hits for reflection risk; defaults to hitFrequency. */
  reflectionHitFrequency?: number;
  /** Physical melee hits for dreturn; defaults to hitFrequency. */
  dreturnHitFrequency?: number;
};

/** Self-damage risk from hitting reflective / dreturn monsters (complete_attack). */
export function buildOutgoingCombatRiskLines(
  source: Pick<CombatEntity, "damage_type" | "attack" | "range">,
  target: { reflection?: number; dreturn?: number },
  args: OutgoingCombatRiskArgs,
): NonNullable<DpsBreakdown["riskLines"]> {
  const lines: NonNullable<DpsBreakdown["riskLines"]> = [];
  const reflection = outgoingReflectionRisk(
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
  const dreturn = outgoingDreturnRisk(
    source,
    target,
    args.dreturnHitFrequency ?? args.hitFrequency,
    {
      attackBeforeMitigation: args.attackBeforeMitigation,
    },
  );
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
