import {
  collectModeledPurifyStripKeys,
  estimateTotalDps,
  monsterToCombatEntity,
  resolvePurifyStripCount,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("purify strip count", () => {
  const G = loadCombatTestG();
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("counts assumed marked as strippable", () => {
    const count = resolvePurifyStripCount(G, {
      assumeMarked: true,
      classKey: "paladin",
    });
    expect(count).toBe(1);
  });

  it("adds manual strip count on top of modeled debuffs", () => {
    const count = resolvePurifyStripCount(G, {
      assumeMarked: true,
      targetStripConditionCount: 2,
      classKey: "paladin",
    });
    expect(count).toBe(3);
  });

  it("includes ranger hunters mark from skill rotation", () => {
    const count = resolvePurifyStripCount(G, {
      useSkillRotation: true,
      classKey: "ranger",
      playerLevel: 80,
    });
    expect(count).toBeGreaterThanOrEqual(1);
  });

  it("excludes persistent spawn conditions (dragold fullguardx)", () => {
    expect(G.monsters.dragold.s?.fullguardx).toBeDefined();
    expect(G.conditions.fullguardx.persistent).toBe(true);
    const keys = collectModeledPurifyStripKeys(G, { targetMonsterKey: "dragold" });
    expect(keys).not.toContain("fullguardx");
    expect(resolvePurifyStripCount(G, { targetMonsterKey: "dragold" })).toBe(0);
  });

  it("raises paladin purify DPS when marked is assumed", () => {
    const paladin = combatTestClass(G, "paladin");
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = {
      attack: 500,
      frequency: 1,
      damage_type: "physical" as const,
      mp: 2000,
      mp_cost: 10,
    };
    const plain = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const marked = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      assumeMarked: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const plainPurify = plain.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    const markedPurify = marked.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    expect(markedPurify).toBeGreaterThan(plainPurify);
    const cooldownMs = G.skills.purify.cooldown ?? 24000;
    expect(markedPurify - plainPurify).toBeCloseTo(400 / (cooldownMs / 1000), 1);
  });
});
