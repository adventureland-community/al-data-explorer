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
});
