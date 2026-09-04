import { readFileSync } from "fs";
import { join } from "path";

import { estimateClassBuffUplift, estimatePoisonousBuffUptime } from "../classBuffDps";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("class self-buff DPS", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("warcry uptime adds sustained frequency bonus", () => {
    const uplift = estimateClassBuffUplift(G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: 2000,
      baseOutput: 100,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    expect(uplift.frequencyBonus).toBeCloseTo((10 / 100) * (8000 / 60000), 5);
    expect(uplift.lines.filter((l) => l.key === "skill:warcry")).toHaveLength(1);
    const warcry = uplift.lines.find((l) => l.key === "skill:warcry");
    expect(warcry?.detail).toMatch(/\+10 frequency/);
    expect(warcry?.detail).toMatch(/\+160 armor/);
    expect(warcry?.detail).toMatch(/\+160 resistance/);
    expect(warcry?.detail).toMatch(/\+20 speed/);
  });

  it("warrior charge lists charging speed even when G omits buff:true", () => {
    expect(G.conditions.charging.buff).toBeUndefined();
    expect(G.conditions.charging.speed).toBe(30);
    const uplift = estimateClassBuffUplift(G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: 2000,
      baseOutput: 100,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    const charge = uplift.lines.find((l) => l.key === "skill:charge");
    expect(charge).toBeDefined();
    expect(charge?.detail).toMatch(/\+30 speed/);
    expect(charge?.detail).toMatch(/8% uptime/);
  });

  it("priest phaseout applies negative frequency like server apply_stats", () => {
    expect(G.conditions.phasedout.frequency).toBe(-40);
    expect(G.conditions.phasedout.speed).toBe(-16);
    const uplift = estimateClassBuffUplift(G, {
      classKey: "priest",
      playerLevel: 80,
      playerMp: 2000,
      assumeConsumables: true,
      baseOutput: 100,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    // duration 5s / cooldown 4s → 100% uptime; G −40 → −0.40 APS
    expect(uplift.frequencyBonus).toBeCloseTo(-0.4, 5);
    const phaseout = uplift.lines.find((l) => l.key === "skill:phaseout");
    expect(phaseout).toBeDefined();
    expect(phaseout?.detail).toMatch(/-40 frequency/);
    expect(phaseout?.detail).toMatch(/-16 speed/);
    expect(phaseout?.dps).toBeLessThan(0);
  });

  it("priest phaseout lowers auto frequency in total DPS with skill rotation", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("firestaff", 9) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const withPhase = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      useSkillRotation: true,
      assumeConsumables: true,
      mode: "formulation",
    });
    const line = withPhase.abilityLines?.find((l) => l.key === "skill:phaseout");
    expect(line).toBeDefined();
    expect(line?.detail).toMatch(/-40 frequency/);
    expect(line?.dps).toBeLessThan(0);
  });

  it("mage energize adds sustained frequency bonus from G.conditions.energized", () => {
    const uplift = estimateClassBuffUplift(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: 2000,
      baseOutput: 100,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    expect(uplift.frequencyBonus).toBeCloseTo((80 / 100) * (800 / 4000), 5);
    expect(uplift.lines.some((l) => l.key === "skill:energize")).toBe(true);
  });

  it("darkblessing uptime multiplies attack via output", () => {
    const uplift = estimateClassBuffUplift(G, {
      classKey: "priest",
      playerLevel: 80,
      playerMp: 2000,
      baseOutput: 40,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    // +25 output on base 40 · 8/60 uptime → 1 + (25/40)*(8/60)
    expect(uplift.attackMultiplier).toBeCloseTo(1 + (25 / 40) * (8000 / 60000), 5);
    expect(uplift.lines.some((l) => l.key === "skill:darkblessing")).toBe(true);
  });

  it("mfrenzy emits one merged line plus mp_cost (no duplicate skill:mfrenzy keys)", () => {
    const uplift = estimateClassBuffUplift(G, {
      classKey: "merchant",
      playerLevel: 85,
      playerMp: 2000,
      baseOutput: 100,
      autoAttackDps: 1000,
      hitDamage: 100,
    });
    const main = uplift.lines.filter((l) => l.key === "skill:mfrenzy");
    expect(main).toHaveLength(1);
    expect(main[0]?.detail).toMatch(/frequency/);
    expect(main[0]?.detail).toMatch(/output/);
    expect(uplift.lines.some((l) => l.key === "skill:mfrenzy:mp_cost")).toBe(true);
    expect(uplift.frequencyBonus).toBeGreaterThan(0);
    expect(uplift.attackMultiplier).toBeGreaterThan(1);
  });

  it("warrior warcry increases total DPS with skill rotation", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withBuff = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mainhandWtype: "axe",
    });
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
      playerLevel: 80,
    });
    expect(withBuff.abilityLines?.some((l) => l.key === "skill:warcry")).toBe(true);
    expect(withBuff.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("priest darkblessing increases total DPS with skill rotation", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const withBuff = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const without = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      useSkillRotation: false,
      playerLevel: 80,
    });
    expect(withBuff.abilityLines?.some((l) => l.key === "skill:darkblessing")).toBe(true);
    expect(withBuff.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("rogue pcoat poisonous buff has sustained uptime with consumables", () => {
    const uptime = estimatePoisonousBuffUptime(G, {
      classKey: "rogue",
      playerLevel: 80,
      playerMp: 2000,
      assumeConsumables: true,
      useSkillRotation: true,
    });
    // poisonous condition 5s / pcoat 50s cd
    expect(uptime).toBeCloseTo(5000 / 50000, 5);
  });
});

describe("remaining damage skills", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("paladin smash with mace adds skill DPS", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:smash")).toBe(true);
  });

  it("paladin purify adds fixed pure-damage skill line", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const purify = bd.abilityLines?.find((l) => l.key === "skill:purify");
    expect(purify).toBeDefined();
    expect(purify?.dps).toBeGreaterThan(0);
  });

  it("paladin purify gains +400 pure per stripped condition", () => {
    const paladin = { className: "paladin", ...data.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const base = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      targetStripConditionCount: 0,
    });
    const withStrip = estimateTotalDps(stats, ent, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      targetStripConditionCount: 3,
    });
    const basePurify = base.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    const stripPurify = withStrip.abilityLines?.find((l) => l.key === "skill:purify")?.dps ?? 0;
    const cooldownMs = G.skills.purify.cooldown ?? 24000;
    const expectedDelta = (3 * 400 * 1000) / cooldownMs;
    expect(stripPurify - basePurify).toBeCloseTo(expectedDelta, 1);
  });

  it("rogue pcoat shows poisonous debuff line in rotation", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    });
    expect(bd.debuffLines?.some((l) => l.key === "poisonous")).toBe(true);
  });

  it("rogue mentalburst adds magical skill DPS", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:mentalburst")).toBe(true);
  });
});
