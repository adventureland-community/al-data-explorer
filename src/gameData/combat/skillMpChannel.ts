import { cburstChannelMp } from "./mpPoolModel";

/** MP channeled into burst/cburst at cast time (commence_attack attack base). */
export function channelMpForSkillCast(skillKey: string, mpBeforeCast: number): number | undefined {
  if (skillKey === "cburst") return cburstChannelMp(mpBeforeCast);
  if (skillKey === "burst") return mpBeforeCast;
  return undefined;
}
