import type { CombatEntity } from "./types";
import { onHitSustain } from "./hitModifiers";

/** Apply complete_attack lifesteal/manasteal for each splash secondary that landed. */
export function applySplashSustainHits(args: {
  source: Pick<CombatEntity, "lifesteal" | "manasteal">;
  /** Damages aligned to splash secondary index, repeating per wave when AoE multi-primary. */
  secondaryDamages: ReadonlyArray<number>;
  secondaryCount: number;
  splashHpRemaining: number[];
  splashMpRemaining: (number | undefined)[];
}): { sustainHp: number; manastealMp: number } {
  const { source, secondaryDamages, secondaryCount, splashHpRemaining, splashMpRemaining } = args;
  let sustainHp = 0;
  let manastealMp = 0;
  if (secondaryCount <= 0 || secondaryDamages.length === 0) {
    return { sustainHp, manastealMp };
  }
  for (let i = 0; i < secondaryDamages.length; i++) {
    const dmg = secondaryDamages[i] ?? 0;
    if (dmg <= 0) continue;
    const index = i % secondaryCount;
    const sustain = onHitSustain(source, dmg, splashHpRemaining[index], splashMpRemaining[index]);
    sustainHp += sustain.lifestealHp;
    manastealMp += sustain.manastealMp;
    if (sustain.targetMpRemaining != null) {
      splashMpRemaining[index] = sustain.targetMpRemaining;
    }
    const hp = splashHpRemaining[index];
    if (hp != null && Number.isFinite(hp)) {
      splashHpRemaining[index] = Math.max(0, hp - dmg);
    }
  }
  return { sustainHp, manastealMp };
}
