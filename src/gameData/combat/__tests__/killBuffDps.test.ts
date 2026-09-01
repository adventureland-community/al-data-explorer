import { readFileSync } from "fs";
import { join } from "path";

import { estimateKillBuffUplift } from "../killBuffDps";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("purify kill_buff purifier", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const goo = monsterToCombatEntity(data.monsters.goo);

  it("grants purifier uplift when purify one-shots target", () => {
    const uplift = estimateKillBuffUplift(G, {
      classKey: "paladin",
      playerLevel: 80,
      playerMp: 2000,
      useSkillRotation: true,
      targetHp: goo.hp,
      baseOutput: G.classes.paladin.output ?? 100,
      autoAttackDps: 100,
      hitDamage: 100,
      target: goo,
    });
    expect(uplift.frequencyBonus).toBeGreaterThan(0);
    expect(uplift.lines.some((l) => l.key.startsWith("killbuff:purifier"))).toBe(true);
  });

  it("increases paladin DPS vs goo when purify kills", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const vsGoo = estimateTotalDps(stats, goo, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const vsEnt = estimateTotalDps(stats, monsterToCombatEntity(data.monsters.ent), G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(vsGoo.abilityLines?.some((l) => l.key.startsWith("killbuff:purifier"))).toBe(true);
    expect(vsEnt.abilityLines?.some((l) => l.key.startsWith("killbuff:purifier"))).toBeFalsy();
    expect(vsGoo.totalDps).toBeGreaterThan(vsEnt.totalDps * 0.5);
  });

  it("purifier output scales smash skill DPS like server attacker.attack", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const opts = {
      classKey: "paladin" as const,
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    };
    const withPurifier = estimateTotalDps(stats, goo, G, gear, opts);
    const noPurifier = estimateTotalDps(stats, { ...goo, hp: 1_000_000 }, G, gear, opts);
    const smashWith = withPurifier.abilityLines?.find((l) => l.key === "skill:smash")?.dps ?? 0;
    const smashWithout = noPurifier.abilityLines?.find((l) => l.key === "skill:smash")?.dps ?? 0;
    expect(smashWith).toBeGreaterThan(smashWithout);

    const baseOutput = G.classes.paladin.output ?? 100;
    const cond = G.conditions.purifier;
    const skill = G.skills.purify;
    const uptime = Math.min(1, (cond.duration ?? 8000) / (skill.cooldown ?? 24000));
    const expectedMult = 1 + ((cond.output ?? 0) / baseOutput) * uptime;
    expect(smashWith / smashWithout).toBeCloseTo(expectedMult, 2);
  });

  it("event sim applies purifier killbuff when purify one-shots goo", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const event = estimateTotalDps(stats, goo, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      mode: "event",
      durationMs: 60_000,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.01,
    });
    expect(event.abilityLines?.some((l) => l.key.startsWith("killbuff:purifier"))).toBe(true);
  });
});
