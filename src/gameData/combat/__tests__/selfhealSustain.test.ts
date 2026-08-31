import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateSelfhealHpPerSecond,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  resolveSelfhealBaseAttack,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { SERVER_HEAL_MULTIPLIER } from "../healAttack";
import { damageMultiplier } from "../damageMultiplier";

function loadG() {
  return JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
}

describe("paladin selfheal", () => {
  const data = loadG();
  const G = data;

  it("reads heal tiers from G.skills.selfheal.levels", () => {
    expect(resolveSelfhealBaseAttack(G, 1)).toBe(400);
    expect(resolveSelfhealBaseAttack(G, 60)).toBe(600);
    expect(resolveSelfhealBaseAttack(G, 72)).toBe(720);
    expect(resolveSelfhealBaseAttack(G, 80)).toBe(800);
  });

  it("applies heal_multiplier and armor mitigation like server heal path", () => {
    const player = { armor: 0, apiercing: 0 };
    const result = estimateSelfhealHpPerSecond(G, 80, player);
    expect(result).not.toBeNull();
    const expectedPerCast = Math.ceil(SERVER_HEAL_MULTIPLIER * 800 * damageMultiplier(0));
    expect(result!.perCast).toBe(expectedPerCast);
    expect(result!.perSecond).toBeCloseTo((expectedPerCast * 1000) / 1200, 5);
  });

  it("extends time-to-death when skill rotation is on", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const goo = monsterToCombatEntity(data.monsters.goo);

    const without = estimateIncomingDps(goo, stats, {
      G,
      classKey: "paladin",
      playerLevel: 80,
      useSkillRotation: false,
      playerStats: stats,
    });
    const withHeal = estimateIncomingDps(goo, stats, {
      G,
      classKey: "paladin",
      playerLevel: 80,
      useSkillRotation: true,
      playerStats: stats,
      playerMp: stats.mp,
      assumeMshield: false,
    });

    expect(withHeal.sustainLines?.some((l) => l.key === "skill:selfheal")).toBe(true);
    expect(without.sustainLines?.some((l) => l.key === "skill:selfheal")).toBeFalsy();
    if (without.secondsToDeath != null && withHeal.secondsToDeath != null) {
      expect(withHeal.secondsToDeath).toBeGreaterThan(without.secondsToDeath);
    }
  });
});
