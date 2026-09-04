import { readFileSync } from "fs";
import { join } from "path";

import { collectTimedClassSkills, isLevelTierHealSkill } from "../timedSkillRotation";
import { estimateTotalDps } from "../estimateTotalDps";
import { monsterToCombatEntityFromG } from "../index";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { gSkill } from "../gIndexTypes";

describe("selfheal Timeline skills", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const paladin = { className: "paladin", ...G.classes.paladin };
  const gear = { mainhand: matrixItemAtLevel("mace", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: paladin,
    level: 80,
    gear,
    G,
  });
  const target = monsterToCombatEntityFromG(G, G.monsters.goo);

  it("detects selfheal as a level-tier heal skill", () => {
    const skill = gSkill(G, "selfheal");
    expect(skill).toBeDefined();
    expect(isLevelTierHealSkill(skill!)).toBe(true);
  });

  it("includes selfheal in timed class skills for paladin", () => {
    const timed = collectTimedClassSkills(player, target, G, {
      classKey: "paladin",
      playerLevel: 80,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      gear,
      simOptions: { playerLevel: 80 },
    });
    const heal = timed.find((s) => s.key === "selfheal");
    expect(heal?.selfHeal).toBe(true);
    expect(heal?.healPerCast).toBeGreaterThan(0);
    expect(heal?.cooldownMs).toBe(1200);
  });

  it("event Timeline restores player HP from selfheal casts", () => {
    const withHeal = estimateTotalDps(player, target, G, gear, {
      classKey: "paladin",
      playerLevel: 80,
      mode: "event",
      durationMs: 6_000,
      useSkillRotation: true,
      assumeConsumables: true,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      monsterAttackFrequency: 0,
      rng: () => 0.5,
    });
    const without = estimateTotalDps(player, target, G, gear, {
      classKey: "paladin",
      playerLevel: 80,
      mode: "event",
      durationMs: 6_000,
      useSkillRotation: false,
      monsterAttackFrequency: 0,
      rng: () => 0.5,
    });
    const endWith =
      withHeal.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples.slice(-1)[0]
        ?.value ?? 0;
    const endWithout =
      without.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples.slice(-1)[0]
        ?.value ?? 0;
    // Without incoming autos, selfheal should keep HP at max; casts still appear.
    expect(withHeal.timelineLog?.casts.some((c) => c.key === "selfheal")).toBe(true);
    expect(withHeal.timelineLog?.casts.find((c) => c.key === "selfheal")?.damage).toBeGreaterThan(
      0,
    );
    expect(withHeal.timelineLog?.auras.some((a) => a.key === "skill:selfheal")).toBe(true);
    expect(endWith).toBeGreaterThanOrEqual(endWithout);
  });

  it("event selfheal is reduced by healm while putrid poisoned", () => {
    expect(G.conditions.poisoned.healm).toBe(0.25);
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.gpurplepro),
      attack: 50,
      frequency: 1,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "paladin" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 8_000,
      useSkillRotation: true,
      assumeConsumables: true,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      monsterAttackFrequency: 1,
      rng: () => 0.5,
    };
    const withPutrid = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      targetMonsterKey: "gpurplepro",
      monsterAbilities: G.monsters.gpurplepro.abilities,
    });
    const without = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      targetMonsterKey: "goo",
      monsterAbilities: {},
    });
    const healDmg = (bd: typeof withPutrid) =>
      (bd.timelineLog?.casts ?? [])
        .filter((c) => c.key === "selfheal" && (c.damage ?? 0) > 0)
        .map((c) => c.damage ?? 0);
    const putridHeals = healDmg(withPutrid);
    const plainHeals = healDmg(without);
    expect(plainHeals.length).toBeGreaterThan(0);
    expect(putridHeals.length).toBeGreaterThan(0);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(putridHeals)).toBeLessThan(mean(plainHeals) * 0.5);
  });
});
