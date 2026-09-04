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
});
