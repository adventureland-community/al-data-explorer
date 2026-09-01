import type { CustomGData } from "../../GDataContext";
import { gSkill } from "./gIndexTypes";

/** Server combo_m lookup when combo > 1 (complete_attack). */
const COMBO_TABLE = [1, 1.6, 1.62, 1.64, 1.7, 1.72, 1.75, 1.8, 1.9, 2, 2, 2, 2];

/**
 * Mobbing combo damage multiplier.
 * @param comboStack Server combo counter (1 = no bonus, 2+ = ramping mult).
 * @param attack Raw attack before combo (for cap: min(combo_m, max(300/attack, 1.2))).
 */
export function comboDamageMultiplier(comboStack: number, attack: number): number {
  if (comboStack <= 1) return 1;

  let comboM = comboStack > 10 ? comboStack / 4 : COMBO_TABLE[comboStack] ?? 2;
  const cap = Math.max(300 / Math.max(attack, 1), 1.2);
  comboM = Math.min(comboM, cap);
  return comboM;
}

/** Server sets combo=0 when !info.procs — only G.skills[atype].procs skills get combo_m. */
export function skillReceivesComboMultiplier(G: CustomGData, skillKey: string): boolean {
  const skill = gSkill(G, skillKey);
  return Boolean(skill?.procs);
}

export type SkillDpsLine = { key: string; label: string; dps: number; detail?: string };

/** Scale skill:* lines by comboMult when the skill has G.skills.*.procs. */
export function applyComboMultiplierToSkillLines(
  G: CustomGData,
  lines: SkillDpsLine[],
  comboMult: number,
): { lines: SkillDpsLine[]; skillDps: number } {
  if (comboMult === 1 || lines.length === 0) {
    return { lines, skillDps: lines.reduce((sum, line) => sum + line.dps, 0) };
  }

  const scaled = lines.map((line) => {
    if (!line.key.startsWith("skill:")) return line;
    const skillKey = line.key.slice("skill:".length);
    if (!skillReceivesComboMultiplier(G, skillKey)) return line;
    return { ...line, dps: line.dps * comboMult };
  });

  return { lines: scaled, skillDps: scaled.reduce((sum, line) => sum + line.dps, 0) };
}
