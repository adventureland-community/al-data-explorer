import type { ItemInfo, SlotType } from "typed-adventureland";

import type { CustomGData } from "../../GDataContext";
import type { PlayerStatBucket } from "./applyItemStats";
import { estimateIncomingClassBuffModifiers } from "./incomingPlayerModifiers";
import { capPlayerReflectionDefault, sustainedPlayerReflection } from "./reflectionCap";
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
  if (options?.useSkillRotation && options.classKey) {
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
