import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { PlayerStatBucket } from "./applyItemStats";
import {
  expectedCompleteAttackMitigatedDamage,
  expectedOverCompleteAttackVariance,
} from "./completeAttackDamage";
import { damageMultiplier } from "./damageMultiplier";
import { avoidanceHitFactor, incDmgAmpMult, targetFortitudeMult } from "./hitModifiers";
import { estimateIncomingClassBuffModifiers } from "./incomingPlayerModifiers";
import { capPlayerReflectionDefault, sustainedPlayerReflection } from "./reflectionCap";
import { targetIsInvincible } from "./targetInvincible";
import type { CombatEntity } from "./types";
import type { OutgoingCombatSource, TotalDpsOptions } from "./totalDpsTypes";

/** Player reflection after server caps / Reflective Shield uptime (for return DPS). */
export function resolveOutgoingPlayerReflection(
  source: CombatEntity,
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options?: TotalDpsOptions,
): number {
  const base = Math.max(0, source.reflection ?? 0);
  if (options?.useSkillRotation && options.classKey && options.mode !== "event") {
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: options.classKey,
      playerLevel: options.playerLevel ?? 80,
      playerMp: options.playerMp,
      playerAttackMpCost: options.playerAttackMpCost,
      mpReduction:
        options.mpReduction ?? (source as CombatEntity & OutgoingCombatSource).mp_reduction,
      assumeConsumables: options.assumeConsumables,
      inventory: options.inventory,
      gear,
      playerStats: source as unknown as PlayerStatBucket,
    });
    if (mods.reflectionBuffUptime > 0) {
      return sustainedPlayerReflection(base, mods.reflectionBuffUptime, G);
    }
  }
  return capPlayerReflectionDefault(base);
}

/**
 * Expected DPS dealt back to a magical monster when player reflection procs.
 * Server complete_attack: rewrite attack = ceil(i_attack × variance), swap roles, then
 * complete_attack again as magical vs monster resistance
 * (pierce = player.rpiercing + spawn info.rpiercing).
 */
export function playerReflectionReturnDps(
  player: Pick<CombatEntity, "reflection" | "rpiercing">,
  monster: Pick<
    CombatEntity,
    | "attack"
    | "frequency"
    | "damage_type"
    | "resistance"
    | "for"
    | "incdmgamp"
    | "avoidance"
    | "rpiercing"
    | "invincible"
  > & { "1hp"?: boolean },
): { dps: number; hitDamage: number; detail: string } | null {
  const reflection = player.reflection ?? 0;
  if (monster.damage_type !== "magical" || reflection <= 0) return null;
  const chance = Math.min(100, reflection) / 100;
  const monsterAttack = monster.attack ?? 0;
  const frequency = monster.frequency ?? 0;
  if (monsterAttack <= 0 || frequency <= 0 || chance <= 0) return null;

  if (targetIsInvincible(monster)) return null;

  const defense = (monster.resistance ?? 0) - (player.rpiercing ?? 0) - (monster.rpiercing ?? 0);
  const mit = damageMultiplier(defense);
  const forMult = targetFortitudeMult(monster, true);
  const avoidFactor = avoidanceHitFactor(monster);
  const ampMult = incDmgAmpMult(monster);

  const landed = monster["1hp"]
    ? 1
    : expectedOverCompleteAttackVariance((rewriteVariance) => {
        const rewritten = Math.ceil(monsterAttack * rewriteVariance) || 0;
        return expectedCompleteAttackMitigatedDamage({
          preComboAttack: rewritten,
          comboMult: 1,
          mitigationMult: mit,
          forMult,
          ampMult,
        });
      });
  const hitDamage = landed * avoidFactor;

  const dps = hitDamage * frequency * chance;
  if (dps <= 0) return null;
  return {
    dps,
    hitDamage,
    detail: `${reflection}% reflect · ~${hitDamage.toFixed(0)} vs monster (${frequency}/s)`,
  };
}

/** Cap player reflection, then expected return DPS vs a magical monster. */
export function outgoingReflectionReturn(
  source: CombatEntity,
  monster: Parameters<typeof playerReflectionReturnDps>[1],
  G: CustomGData,
  gear: { [slot in SlotType]?: ItemInfo },
  options?: TotalDpsOptions,
): ReturnType<typeof playerReflectionReturnDps> {
  const reflection = resolveOutgoingPlayerReflection(source, G, gear, options);
  return playerReflectionReturnDps({ reflection, rpiercing: source.rpiercing }, monster);
}
