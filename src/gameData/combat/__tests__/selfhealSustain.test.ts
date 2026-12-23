import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateHealHitAmount,
  estimateIncomingDps,
  estimatePartyhealHpPerSecond,
  estimateSelfhealHpPerSecond,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../index";
import { resolveLevelTierHealBase } from "../selfhealSustain";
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
    expect(resolveLevelTierHealBase(G, "selfheal", 1)).toBe(400);
    expect(resolveLevelTierHealBase(G, "selfheal", 60)).toBe(600);
    expect(resolveLevelTierHealBase(G, "selfheal", 72)).toBe(720);
    expect(resolveLevelTierHealBase(G, "selfheal", 80)).toBe(800);
  });

  it("applies heal_multiplier like server self-target heal (no armor mit)", () => {
    const player = { armor: 600, apiercing: 0 };
    const result = estimateSelfhealHpPerSecond(G, 80, player);
    expect(result).not.toBeNull();
    const expectedPerCast = estimateHealHitAmount(
      { attack: 800, apiercing: 0 },
      { armor: 600 },
      { selfTarget: true },
    );
    expect(result!.perCast).toBe(expectedPerCast);
    expect(expectedPerCast).toBe(
      estimateHealHitAmount({ attack: 800, apiercing: 0 }, { armor: 0 }, { selfTarget: true }),
    );
    expect(expectedPerCast).not.toBe(Math.ceil(SERVER_HEAL_MULTIPLIER * 800 * damageMultiplier(0)));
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
    const hasBothTtd1 = without.secondsToDeath != null && withHeal.secondsToDeath != null;
    expect(hasBothTtd1 ? withHeal.secondsToDeath! > without.secondsToDeath! : true).toBe(true);
  });
});

describe("priest partyheal", () => {
  const data = loadG();
  const G = data;

  it("requires MP regen to sustain (400 MP / 0.2s cd)", () => {
    const player = { armor: 0, apiercing: 0 };
    expect(estimatePartyhealHpPerSecond(G, 80, player)).toBeNull();
    const withMp = estimatePartyhealHpPerSecond(G, 80, player, { mpRegenPerSec: 200 });
    expect(withMp).not.toBeNull();
    // cd allows 5/s but 200 MP/s / 400 MP = 0.5 casts/s
    expect(withMp!.castsPerSecond).toBeCloseTo(0.5, 5);
  });

  it("adds sustain and extends TTD with rotation + MP potions", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const goo = monsterToCombatEntity(data.monsters.goo);

    const without = estimateIncomingDps(goo, stats, {
      G,
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: false,
      playerStats: stats,
      potionSim: { enabled: true, mpPotion: "mpot1", hpPotion: null },
    });
    const withHeal = estimateIncomingDps(goo, stats, {
      G,
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: true,
      playerStats: stats,
      playerMp: stats.mp,
      potionSim: { enabled: true, mpPotion: "mpot1", hpPotion: null },
    });

    expect(withHeal.sustainLines?.some((l) => l.key === "skill:partyheal")).toBe(true);
    expect(without.sustainLines?.some((l) => l.key === "skill:partyheal")).toBeFalsy();
    const hasBothTtd2 = without.secondsToDeath != null && withHeal.secondsToDeath != null;
    expect(hasBothTtd2 ? withHeal.secondsToDeath! > without.secondsToDeath! : true).toBe(true);
  });
});
