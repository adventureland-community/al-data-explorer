import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../index";
import { collectUnsimulatedOnHitEffects } from "../estimateAbilityDps";
import { matrixItemAtLevel } from "../resolveCombatStats";
import {
  estimateIncomingClassBuffModifiers,
  monsterAuraPlayerDebuffModifiers,
  monsterAuraPlayerOutgoingImpact,
} from "../incomingPlayerModifiers";

describe("incomingPlayerModifiers", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("warrior hardshell adds uptime-weighted armor from G.conditions", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerStats: stats,
    });
    expect(mods.lines.some((l) => l.key === "skill:hardshell")).toBe(true);
    // G.conditions.hardshell.armor +800 · 8s / 16s cd ≈ +400 sustained
    expect(mods.armorBonus).toBeGreaterThan(350);
  });

  it("warrior warcry adds uptime-weighted armor and resistance from G.conditions", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerStats: stats,
    });
    expect(mods.lines.some((l) => l.key === "skill:warcry")).toBe(true);
    // G.conditions.warcry +160 armor/resistance · 8s / 60s ≈ +21.3 sustained
    expect(mods.armorBonus).toBeGreaterThan(20);
    expect(mods.resistanceBonus).toBeGreaterThan(20);
  });

  it("mage reflection adds uptime-weighted reflection from G.conditions", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerStats: stats,
    });
    expect(mods.lines.some((l) => l.key === "skill:reflection")).toBe(true);
    // G.conditions.reflection.reflection +20 · 5s / 30s cd ≈ +3.33 sustained
    expect(G.conditions.reflection.reflection).toBe(20);
    expect(mods.reflectionBonus).toBeCloseTo(20 * (5 / 30), 5);
  });

  it("priest phaseout adds evasion from G.conditions.phasedout with consumables", () => {
    const priest = { className: "priest", ...data.classes.priest };
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const mods = estimateIncomingClassBuffModifiers(G, {
      classKey: "priest",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      playerStats: stats,
    });
    expect(mods.lines.some((l) => l.key === "skill:phaseout")).toBe(true);
    expect(mods.evasionBonus).toBeGreaterThan(0);
  });

  it("weakness_aura reduces effective player armor via str debuff", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const { bscorpion } = data.monsters;
    const mods = monsterAuraPlayerDebuffModifiers(G, bscorpion.abilities, stats, 80);
    expect(mods.lines.some((l) => l.key === "weakness")).toBe(true);
    expect(mods.armorBonus).toBeLessThan(0);
  });

  it("lantern shield shelter adds uptime-weighted armor and resistance from G.conditions", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = {
      mainhand: matrixItemAtLevel("axe", 0),
      offhand: matrixItemAtLevel("lanternshield", 6),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const mods = estimateIncomingClassBuffModifiers(G, {
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      gear,
      playerStats: stats,
    });
    expect(mods.lines.some((l) => l.key === "skill:shelter")).toBe(true);
    // G sheltered: +480 armor, +320 resistance · 6s / 60s cd ≈ 10% uptime
    expect(mods.armorBonus).toBeGreaterThan(40);
    expect(mods.resistanceBonus).toBeGreaterThan(25);
  });

  it("curse_aura adds G.conditions.cursed incdmgamp on player", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const angel = data.monsters.a8;
    const mods = monsterAuraPlayerDebuffModifiers(G, angel.abilities, stats, 80);
    expect(mods.lines.some((l) => l.key === "cursed")).toBe(true);
    expect(mods.incDmgAmpBonus).toBe(20);
  });

  it("shelter ability not flagged unsimulated when rotation on with lantern shield", () => {
    const gear = { offhand: matrixItemAtLevel("lanternshield", 6) };
    const off = collectUnsimulatedOnHitEffects(gear, G, "warrior", "physical", 0, false, false);
    expect(off.some((e) => e.key === "ability-shelter")).toBe(true);
    const on = collectUnsimulatedOnHitEffects(gear, G, "warrior", "physical", 0, false, true);
    expect(on.some((e) => e.key === "ability-shelter")).toBeFalsy();
  });
});

describe("incoming DPS with class buffs", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const monster = { attack: 800, frequency: 1.5, damage_type: "physical" as const };

  it("warrior hardshell lowers incoming physical DPS with rotation", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const plain = estimateIncomingDps(monster, stats);
    const shielded = estimateIncomingDps(monster, stats, {
      G,
      useSkillRotation: true,
      classKey: "warrior",
      playerLevel: 80,
      playerMp: stats.mp,
      playerStats: stats,
    });
    expect(shielded.totalDps).toBeLessThan(plain.totalDps);
    expect(shielded.debuffLines?.some((l) => l.key === "skill:hardshell")).toBe(true);
  });

  it("mage reflection lowers incoming magical DPS with rotation", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const magical = { attack: 800, frequency: 1.5, damage_type: "magical" as const };
    const plain = estimateIncomingDps(magical, stats);
    const shielded = estimateIncomingDps(magical, stats, {
      G,
      useSkillRotation: true,
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerStats: stats,
    });
    expect(shielded.totalDps).toBeLessThan(plain.totalDps);
    expect(shielded.debuffLines?.some((l) => l.key === "skill:reflection")).toBe(true);
    expect(shielded.reflectionFactor).toBeLessThan(plain.reflectionFactor);
  });

  it("lantern shield shelter lowers incoming DPS with rotation", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = {
      mainhand: matrixItemAtLevel("axe", 0),
      offhand: matrixItemAtLevel("lanternshield", 6),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const testMonster = { attack: 800, frequency: 1.5, damage_type: "physical" as const };
    const plain = estimateIncomingDps(testMonster, stats);
    const sheltered = estimateIncomingDps(testMonster, stats, {
      G,
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerStats: stats,
      gear,
    });
    expect(sheltered.totalDps).toBeLessThan(plain.totalDps);
    expect(sheltered.debuffLines?.some((l) => l.key === "skill:shelter")).toBe(true);
  });

  it("curse_aura increases incoming DPS via G incdmgamp", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const angel = data.monsters.a8;
    const testMonster = {
      attack: angel.attack,
      frequency: angel.frequency,
      damage_type: "physical" as const,
    };
    const plain = estimateIncomingDps(testMonster, stats);
    const cursed = estimateIncomingDps(testMonster, stats, {
      G,
      abilities: angel.abilities,
      playerStats: stats,
      playerLevel: 80,
    });
    expect(cursed.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(cursed.totalDps / plain.totalDps).toBeCloseTo(1.2, 1);
  });
});

describe("monster aura outgoing impact", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("curse_aura on Angel reduces player outgoing DPS", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const angel = data.monsters.a8;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsAngel = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: angel.abilities,
      playerAuraResolveContext: { characterClass: warrior, level: 80, gear },
    });
    expect(vsAngel.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(vsAngel.totalDps / vsEnt.totalDps).toBeCloseTo(0.8, 1);
  });

  it("weakness_aura on Black Scorpion reduces outgoing DPS via G str debuff", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const { bscorpion } = data.monsters;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      playerAuraResolveContext: { characterClass: warrior, level: 80, gear },
    });
    const vsScorpion = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: bscorpion.abilities,
      playerAuraResolveContext: { characterClass: warrior, level: 80, gear },
    });
    expect(vsScorpion.debuffLines?.some((l) => l.key === "weakness")).toBe(true);
    expect(vsScorpion.totalDps).toBeLessThan(vsEnt.totalDps);
  });

  it("weakness_aura applies dex APS loss beyond attack-only str penalty", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    expect(G.conditions.weakness.dex).toBe(-10);
    expect(G.conditions.weakness.str).toBe(-10);
    const ctx = { characterClass: warrior, level: 80, gear };
    const aura = monsterAuraPlayerOutgoingImpact(G, data.monsters.bscorpion.abilities, 100, ctx);
    expect(aura.attackMultiplier).toBeLessThan(1);
    expect(aura.frequencyMultiplier).toBeLessThan(1);
    // Dex −10 → ≈ −10/640 APS below soft cap
    expect(aura.frequencyMultiplier).toBeLessThan(0.995);

    const { bscorpion } = data.monsters;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      playerAuraResolveContext: ctx,
    });
    const vsScorpion = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: bscorpion.abilities,
      playerAuraResolveContext: ctx,
    });
    // Combined str+dex loss exceeds attack-only ratio
    expect(vsScorpion.totalDps / vsEnt.totalDps).toBeLessThan(aura.attackMultiplier * 0.999);
  });

  it("event Timeline paints weakness_aura as a full-fight player aura bar", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const scorp = monsterToCombatEntity(data.monsters.bscorpion);
    const bd = estimateTotalDps(stats, scorp, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 4_000,
      monsterAbilities: data.monsters.bscorpion.abilities,
      targetMonsterKey: "bscorpion",
      rng: () => 0.5,
      playerAuraResolveContext: { characterClass: warrior, level: 80, gear },
    });
    const weakness = bd.timelineLog?.auras.find((a) => a.key === "weakness");
    expect(weakness?.side).toBe("player");
    expect(weakness?.windows.some((w) => w.startMs === 0 && w.endMs >= 4000)).toBe(true);
  });

  it("xmagefz deepfreeze near-zeroes outgoing DPS via G.conditions.deepfreezed blocked", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const { xmagefz } = data.monsters;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: true,
    });
    const vsXmage = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: true,
      monsterAbilities: xmagefz.abilities,
    });
    expect(vsXmage.debuffLines?.some((l) => l.key === "deepfreezed")).toBe(true);
    expect(vsXmage.totalDps / vsEnt.totalDps).toBeLessThan(0.05);
  });

  it("xmagefz deepfreeze skips deepfreezed when cast would be lethal", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const lowHpStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    lowHpStats.hp = 50;
    const { xmagefz } = data.monsters;
    const vsEnt = estimateTotalDps(lowHpStats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: true,
    });
    const vsXmage = estimateTotalDps(lowHpStats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: true,
      monsterAbilities: xmagefz.abilities,
      targetMonsterKey: "xmagefz",
    });
    expect(vsXmage.debuffLines?.some((l) => l.key === "deepfreezed")).toBe(false);
    expect(vsXmage.totalDps / vsEnt.totalDps).toBeGreaterThan(0.5);
  });

  it("oneeye stone reduces outgoing DPS via G.conditions.stoned blocked uptime", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const { oneeye } = data.monsters;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsOneeye = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: oneeye.abilities,
    });
    expect(vsOneeye.debuffLines?.some((l) => l.key === "stoned")).toBe(true);
    expect(vsOneeye.totalDps / vsEnt.totalDps).toBeCloseTo(0.375, 1);
  });

  it("icegolem multi_freeze slows outgoing autos via G.conditions.frozen frequencym", () => {
    const warrior = { className: "warrior", ...data.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const { icegolem } = data.monsters;
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsGolem = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: icegolem.abilities,
    });
    expect(vsGolem.debuffLines?.some((l) => l.key === "frozen")).toBe(true);
    expect(vsGolem.totalDps / vsEnt.totalDps).toBeCloseTo(0.3, 1);
  });
});
