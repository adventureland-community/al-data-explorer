import { effectiveUseSkillRotation, konamiDamageAllowed } from "./konamiCombat";
import type { TotalDpsOptions } from "./totalDpsTypes";

type CombatSimPolicyBase = {
  konamiLocked: boolean;
};

export type CombatSimPolicy =
  | (CombatSimPolicyBase & {
      skillRotationOn: false;
      rotationClassKey: undefined;
      rotationOptions: undefined;
    })
  | (CombatSimPolicyBase & {
      skillRotationOn: true;
      rotationClassKey: string;
      rotationOptions: TotalDpsOptions;
    });

/** Shared sim prelude for formulation and event timeline orchestrators. */
export function resolveCombatSimPolicy(options?: TotalDpsOptions): CombatSimPolicy {
  const rotationClassKey = effectiveUseSkillRotation(options) ? options?.classKey : undefined;
  const konamiLocked =
    Boolean(options?.konamiSkin) && !konamiDamageAllowed(options, options?.targetMonsterKey);
  if (rotationClassKey != null && options) {
    return {
      rotationClassKey,
      skillRotationOn: true,
      rotationOptions: options,
      konamiLocked,
    };
  }
  return {
    rotationClassKey: undefined,
    skillRotationOn: false,
    rotationOptions: undefined,
    konamiLocked,
  };
}
