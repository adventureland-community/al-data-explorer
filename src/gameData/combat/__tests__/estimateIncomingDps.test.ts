import { readFileSync } from "fs";
import { join } from "path";

import { estimateIncomingDps } from "../estimateIncomingDps";
import {
  estimateTotalDps,
  incomingReflectionFactor,
  monsterToCombatEntity,
  outgoingReflectionRisk,
  playerReflectionReturnDps,
} from "../index";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { collectSkillUtilityDebuffSchedules } from "../timedSkillRotation";
import { tankyPlayer as withTankyHp } from "../testing/combatTestFixtures";

function loadG() {
  return JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8")) as {
    classes: Record<string, unknown>;
    monsters: Record<string, unknown>;
  };
}

describe("estimateIncomingDps", () => {
  const player = {
    attack: 100,
    frequency: 2,
    damage_type: "physical" as const,
    armor: 200,
    resistance: 100,
    evasion: 40,
    hp: 1000,
    reflection: 30,
  };

  it("monster physical DPS is reduced by player armor and evasion", () => {
    const monster = {
      attack: 500,
      frequency: 1.2,
      damage_type: "physical" as const,
    };
    const incoming = estimateIncomingDps(monster, player);
    expect(incoming.totalDps).toBeGreaterThan(0);
    expect(incoming.totalDps).toBeLessThan(500 * 1.2);
    expect(incoming.evasionFactor).toBeCloseTo(0.6);
    expect(incoming.secondsToDeath).toBeGreaterThan(0);
  });

  it("folds reflection self-damage into time until defeat", () => {
    const reflective = {
      attack: 1,
      frequency: 0.05,
      damage_type: "physical" as const,
      reflection: 100,
      resistance: 0,
      hp: 1000,
    };
    const magePlayer = {
      ...player,
      attack: 500,
      damage_type: "magical" as const,
      range: 100,
      frequency: 2,
    };
    const withReflect = estimateIncomingDps(reflective, magePlayer, {
      playerHitFrequency: 2,
      playerDamageType: "magical",
    });
    const noReflect = estimateIncomingDps({ ...reflective, reflection: 0 }, magePlayer, {
      playerHitFrequency: 2,
      playerDamageType: "magical",
    });
    expect(withReflect.riskLines?.some((l) => l.key === "reflection")).toBe(true);
    expect(withReflect.riskLines!.find((l) => l.key === "reflection")!.perSecond).toBeGreaterThan(
      withReflect.totalDps,
    );
    expect(withReflect.secondsToDeath!).toBeLessThan(noReflect.secondsToDeath! * 0.2);
  });

  it("folds armadillo dreturn into melee TTD but not ranged", () => {
    const G = loadG() as never;
    const armadillo = monsterToCombatEntity(
      (loadG().monsters as Record<string, never>).armadillo,
    );
    const warrior = { className: "warrior", ...(loadG().classes as Record<string, never>).warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    expect((stats.range ?? 0) < 75).toBe(true);
    const melee = estimateIncomingDps(armadillo, stats, {
      playerHitFrequency: stats.frequency,
      playerDamageType: "physical",
    });
    const ranged = estimateIncomingDps(armadillo, { ...stats, range: 120 }, {
      playerHitFrequency: stats.frequency,
      playerDamageType: "physical",
    });
    expect(melee.riskLines?.some((l) => l.key === "dreturn")).toBe(true);
    expect(ranged.riskLines?.some((l) => l.key === "dreturn")).toBeFalsy();
    expect(melee.secondsToDeath!).toBeLessThan(ranged.secondsToDeath!);
  });

  it("porcupine dreturn dominates TTD vs monster autos alone", () => {
    const G = loadG() as never;
    const porcupine = monsterToCombatEntity(
      (loadG().monsters as Record<string, never>).porcupine,
    );
    const warrior = { className: "warrior", ...(loadG().classes as Record<string, never>).warrior };
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withReturn = estimateIncomingDps(porcupine, stats, {
      playerHitFrequency: stats.frequency,
      playerDamageType: "physical",
    });
    const noHit = estimateIncomingDps(porcupine, stats, {
      playerHitFrequency: 0,
      playerDamageType: "physical",
    });
    expect(withReturn.riskLines?.find((l) => l.key === "dreturn")?.perSecond).toBeGreaterThan(
      withReturn.totalDps,
    );
    expect(withReturn.secondsToDeath!).toBeLessThan(noHit.secondsToDeath! * 0.05);
  });

  it("player reflection blocks magical monster DPS", () => {
    const monster = {
      attack: 400,
      frequency: 1,
      damage_type: "magical" as const,
    };
    const withReflect = estimateIncomingDps(monster, player);
    const noReflect = estimateIncomingDps(monster, { ...player, reflection: 0 });
    expect(withReflect.totalDps).toBeLessThan(noReflect.totalDps);
    expect(withReflect.reflectionFactor).toBe(0.7);
  });

  it("caps player reflection at server default 30 without Reflective Shield", () => {
    const monster = {
      attack: 400,
      frequency: 1,
      damage_type: "magical" as const,
    };
    const capped = estimateIncomingDps(monster, { ...player, reflection: 80 });
    expect(capped.reflectionFactor).toBe(0.7);
    expect(capped.sustainLines?.some((l) => l.key === "reflection")).toBe(true);
  });

  it("zapper zap ability adds incoming DPS beyond autos", () => {
    const data = loadG();
    const G = data as never;
    const zapper = data.monsters.zapper0 as { abilities?: Record<string, unknown> };
    const monster = monsterToCombatEntity(zapper as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: zapper.abilities });
    expect(incoming.abilityDps).toBeGreaterThan(0);
    expect(incoming.abilityLines?.some((l) => l.key === "mability:zap")).toBe(true);
    expect(incoming.totalDps).toBeGreaterThan(incoming.autoAttackDps);
  });

  it("dragold multi_burn adds fireball ability DPS", () => {
    const data = loadG();
    const G = data as never;
    const dragold = data.monsters.dragold as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(dragold as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: dragold.abilities });
    expect(incoming.abilityLines?.some((l) => l.key === "mability:multi_burn")).toBe(true);
    expect(incoming.abilityDps).toBeGreaterThan(0);
  });

  it("dragold multi_burn adds burned DoT incoming from G.conditions.burned", () => {
    const data = loadG();
    const G = data as never;
    const dragold = data.monsters.dragold as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(dragold as never);
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, { G, abilities: dragold.abilities });
    const hitLine = incoming.abilityLines?.find((l) => l.key === "mability:multi_burn");
    const burnLine = incoming.abilityLines?.find((l) => l.key === "mability:multi_burn:burn");
    expect(incoming.debuffLines?.some((l) => l.key === "burned")).toBe(true);
    expect(burnLine?.dps).toBeGreaterThan(0);
    expect(incoming.abilityDps).toBeGreaterThan(hitLine?.dps ?? 0);
  });

  it("fireroamer on-hit burn ability adds burned DoT beyond autos", () => {
    const data = loadG();
    const G = data as never;
    const fireroamer = data.monsters.fireroamer as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(fireroamer as never);
    const without = estimateIncomingDps(monster, player, { G, abilities: {} });
    const withBurn = estimateIncomingDps(monster, player, {
      G,
      abilities: fireroamer.abilities,
    });
    expect(withBurn.abilityLines?.some((l) => l.key === "mability:burn")).toBe(true);
    expect(withBurn.debuffLines?.some((l) => l.key === "burned")).toBe(true);
    expect(withBurn.abilityDps).toBeGreaterThan(0);
    expect(withBurn.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("oneeye stone shows G.conditions.stoned on incoming debuffs", () => {
    const data = loadG();
    const G = data as never;
    const oneeye = data.monsters.oneeye as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(oneeye as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: oneeye.abilities });
    expect(incoming.debuffLines?.some((l) => l.key === "stoned")).toBe(true);
  });

  it("ent mtangle shows G.conditions.tangled on incoming debuffs", () => {
    const data = loadG();
    const G = data as never;
    const ent = data.monsters.ent as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(ent as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: ent.abilities });
    expect(incoming.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
  });

  it("ggreenpro tangle shows G.conditions.tangled on incoming debuffs", () => {
    const data = loadG();
    const G = data as never;
    const green = data.monsters.ggreenpro as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(green as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: green.abilities });
    expect(incoming.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
  });

  it("monster crit increases expected incoming auto DPS", () => {
    const monster = {
      attack: 500,
      frequency: 1,
      damage_type: "physical" as const,
      crit: 20,
    };
    const withCrit = estimateIncomingDps(monster, player);
    const withoutCrit = estimateIncomingDps({ ...monster, crit: 0 }, player);
    expect(withCrit.critFactor).toBeGreaterThan(1);
    expect(withCrit.autoAttackDps).toBeGreaterThan(withoutCrit.autoAttackDps);
  });

  it("player poison gear reduces monster auto DPS via G frequencym", () => {
    const data = loadG();
    const G = data as never;
    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const plain = estimateIncomingDps(monster, player);
    const slowed = estimateIncomingDps(monster, player, {
      G,
      playerAbilities: { poison: { key: "poison", attr0: 100, unlimited: false } },
      playerHitFrequency: 2,
    });
    expect(slowed.totalDps).toBeLessThan(plain.totalDps);
    expect(slowed.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
  });

  it("player stun stat reduces incoming monster DPS", () => {
    const data = loadG();
    const G = data as never;
    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const player = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 1000,
      stun: 100,
    };
    const plain = estimateIncomingDps(monster, player);
    const stunned = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 2,
      playerStun: 100,
      playerDamageType: "physical",
    });
    expect(stunned.totalDps).toBeLessThan(plain.totalDps);
    expect(stunned.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
  });

  it("mrgreen phresistance 100 blocks stun reduction of incoming DPS", () => {
    const data = loadG();
    const G = data as never;
    expect(data.monsters.mrgreen.phresistance).toBe(100);
    const mrgreen = monsterToCombatEntity(data.monsters.mrgreen);
    const player = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 1000,
      stun: 100,
    };
    const withoutStun = estimateIncomingDps(mrgreen, player, {
      G,
      playerHitFrequency: 2,
      playerDamageType: "physical",
    });
    const withStun = estimateIncomingDps(mrgreen, player, {
      G,
      playerHitFrequency: 2,
      playerStun: 100,
      playerDamageType: "physical",
    });
    expect(withStun.totalDps).toBeCloseTo(withoutStun.totalDps, 5);
    expect(withStun.debuffLines?.some((l) => l.key === "stunned")).toBeFalsy();
  });

  it("warrior stomp skill rotation reduces incoming monster DPS", () => {
    const data = loadG();
    const G = data as never;
    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const player = {
      attack: 200,
      frequency: 1.5,
      damage_type: "physical" as const,
      armor: 300,
      hp: 2000,
    };
    const plain = estimateIncomingDps(monster, player);
    const withStomp = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1.5,
      useSkillRotation: true,
      skillUtilityDebuffs: [{ key: "stunned", cooldownMs: 24000, durationMs: 3200 }],
    });
    expect(withStomp.totalDps).toBeLessThan(plain.totalDps);
    expect(withStomp.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
  });

  it("priest curse skill rotation reduces monster hit damage via G output", () => {
    const data = loadG();
    const G = data as never;
    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const plain = estimateIncomingDps(monster, player);
    const withCurse = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1,
      useSkillRotation: true,
      skillUtilityDebuffs: [{ key: "cursed", cooldownMs: 5000, durationMs: 5000 }],
    });
    expect(withCurse.totalDps).toBeLessThan(plain.totalDps);
    expect(withCurse.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(withCurse.totalDps / plain.totalDps).toBeCloseTo(0.8, 1);
  });

  it("priest curse schedule from G reduces incoming DPS in rotation path", () => {
    const data = loadG();
    const G = data as never;
    const priest = { className: "priest", ...(data.classes.priest as object) };
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear,
      G,
    });
    const schedules = collectSkillUtilityDebuffSchedules(G, {
      classKey: "priest",
      playerLevel: 80,
      mainhandWtype: "wand",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(schedules.some((s) => s.key === "cursed")).toBe(true);

    const monster = { attack: 500, frequency: 2, damage_type: "physical" as const };
    const plain = estimateIncomingDps(monster, stats);
    const withCurse = estimateIncomingDps(monster, stats, {
      G,
      playerHitFrequency: stats.frequency,
      useSkillRotation: true,
      skillUtilityDebuffs: schedules.filter((s) => s.key === "cursed"),
    });
    expect(withCurse.totalDps).toBeLessThan(plain.totalDps);
    expect(withCurse.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(withCurse.totalDps / plain.totalDps).toBeCloseTo(0.8, 1);
  });

  it("paladin mana shield reduces incoming DPS when rotation is on", () => {
    const data = loadG();
    const G = data as never;
    const paladin = { className: "paladin", ...(data.classes.paladin as object) };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const monster = { attack: 800, frequency: 1.5, damage_type: "physical" as const };
    const plain = estimateIncomingDps(monster, stats);
    const shielded = estimateIncomingDps(monster, stats, {
      G,
      useSkillRotation: true,
      classKey: "paladin",
      playerLevel: 80,
      playerMp: stats.mp,
      assumeMshield: true,
    });
    expect(shielded.totalDps).toBeLessThan(plain.totalDps);
    expect(shielded.debuffLines?.some((l) => l.key === "mshield")).toBe(true);
    expect(shielded.sustainLines?.some((l) => l.key === "mshield:mp")).toBe(true);
  });

  it("xmagefz deepfreeze adds ability incoming DPS from G.skills", () => {
    const data = loadG();
    const G = data as never;
    const xmage = data.monsters.xmagefz as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(xmage as never);
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, { G, abilities: xmage.abilities });
    expect(incoming.abilityLines?.some((l) => l.key === "mability:deepfreeze")).toBe(true);
    expect(incoming.abilityDps).toBeGreaterThan(0);
    expect(incoming.debuffLines?.some((l) => l.key === "deepfreezed")).toBe(true);
  });

  it("MP potions extend paladin mana shield sustain", () => {
    const data = loadG();
    const G = data as never;
    const paladin = { className: "paladin", ...(data.classes.paladin as object) };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const monster = { attack: 1200, frequency: 2, damage_type: "physical" as const };
    const noPot = estimateIncomingDps(monster, stats, {
      G,
      assumeMshield: true,
      playerLevel: 80,
      playerMp: stats.mp,
    });
    const withMpPot = estimateIncomingDps(monster, stats, {
      G,
      assumeMshield: true,
      playerLevel: 80,
      playerMp: stats.mp,
      potionSim: { enabled: true, mpPotion: "mp", hpPotion: null },
    });
    expect(withMpPot.totalDps).toBeLessThanOrEqual(noPot.totalDps);
    expect(
      withMpPot.secondsToDeath == null ||
        (withMpPot.secondsToDeath ?? 0) >= (noPot.secondsToDeath ?? 0),
    ).toBe(true);
  });

  it("monster weakness_aura shows G-driven debuff line", () => {
    const data = loadG();
    const G = data as never;
    const bscorpion = data.monsters.bscorpion as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(bscorpion as never);
    const incoming = estimateIncomingDps(monster, player, { G, abilities: bscorpion.abilities });
    expect(incoming.debuffLines?.some((l) => l.key === "weakness")).toBe(true);
  });

  it("icegolem multi_freeze shows frozen debuff on incoming tab", () => {
    const data = loadG();
    const G = data as never;
    const icegolem = data.monsters.icegolem as {
      attack: number;
      frequency: number;
      abilities?: Record<string, unknown>;
    };
    const monster = monsterToCombatEntity(icegolem as never);
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, { G, abilities: icegolem.abilities });
    expect(incoming.debuffLines?.some((l) => l.key === "frozen")).toBe(true);
    expect(incoming.abilityLines?.some((l) => l.key === "mability:multi_freeze")).toBe(true);
  });
});

describe("assumeMarked outgoing DPS", () => {
  const data = loadG();
  const G = data as never;
  const ranger = { className: "ranger", ...(data.classes.ranger as object) } as never;
  const ent = monsterToCombatEntity(data.monsters.ent as never);
  const gear = { mainhand: matrixItemAtLevel("bow", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: ranger,
    level: 80,
    gear,
    G,
  });

  it("increases total DPS by 10% when marked is assumed", () => {
    const plain = estimateTotalDps(stats, ent, G, gear, { classKey: "ranger" });
    const marked = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      assumeMarked: true,
    });
    expect(marked.totalDps / plain.totalDps).toBeCloseTo(1.1, 1);
    expect(marked.debuffLines?.some((l) => l.key === "marked")).toBe(true);
  });
});

describe("reflection helpers", () => {
  it("outgoingReflectionRisk applies to magical vs reflective targets", () => {
    const risk = outgoingReflectionRisk({ damage_type: "magical" }, { reflection: 20 }, 100, 2);
    expect(risk?.perSecond).toBe(40);
  });

  it("incomingReflectionFactor is 1 for physical", () => {
    expect(incomingReflectionFactor({ damage_type: "physical" }, { reflection: 100 })).toBe(1);
  });

  it("magical autos vs tiger (100% reflection) deal zero expected damage", () => {
    const G = loadG() as never;
    const tiger = monsterToCombatEntity((loadG().monsters as Record<string, never>).tiger);
    const mage = { className: "mage", ...(loadG().classes as Record<string, never>).mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    expect(stats.damage_type).toBe("magical");
    expect(tiger.reflection).toBe(100);

    const vsTiger = estimateTotalDps(stats, tiger, G, gear, { classKey: "mage" });
    const vsGoo = estimateTotalDps(
      stats,
      monsterToCombatEntity((loadG().monsters as Record<string, never>).goo),
      G,
      gear,
      { classKey: "mage" },
    );
    expect(vsTiger.hitDamage).toBe(0);
    expect(vsTiger.autoAttackDps).toBe(0);
    expect(vsTiger.riskLines?.some((l) => l.key === "reflection")).toBe(true);
    expect(vsGoo.hitDamage).toBeGreaterThan(0);
  });

  it("magical autos vs xmagen (30% reflection) keep 70% expected hit damage", () => {
    const G = loadG() as never;
    const xmagen = monsterToCombatEntity((loadG().monsters as Record<string, never>).xmagen);
    const mage = { className: "mage", ...(loadG().classes as Record<string, never>).mage };
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const reflected = estimateTotalDps(stats, xmagen, G, gear, { classKey: "mage" });
    const plain = estimateTotalDps(stats, { ...xmagen, reflection: 0 }, G, gear, {
      classKey: "mage",
    });
    expect(xmagen.reflection).toBe(30);
    expect(reflected.hitDamage / plain.hitDamage).toBeCloseTo(0.7, 5);
    expect(reflected.riskLines?.find((l) => l.key === "reflection")?.perSecond).toBeCloseTo(
      plain.hitDamage * (stats.frequency ?? 0) * 0.3,
      5,
    );
  });

  it("playerReflectionReturnDps credits magical monsters only", () => {
    const magical = playerReflectionReturnDps(
      { reflection: 30 },
      { attack: 1000, frequency: 2, damage_type: "magical" },
    );
    expect(magical?.dps).toBeCloseTo(0.3 * 1000 * 2, 5);
    expect(
      playerReflectionReturnDps(
        { reflection: 30 },
        { attack: 1000, frequency: 2, damage_type: "physical" },
      ),
    ).toBeNull();
  });

  it("caps reflection at 30 and adds return DPS vs franky-scale magical", () => {
    const G = loadG() as never;
    const franky = monsterToCombatEntity((loadG().monsters as Record<string, never>).franky);
    const warrior = { className: "warrior", ...(loadG().classes as Record<string, never>).warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withReflect = estimateTotalDps({ ...stats, reflection: 80 }, franky, G, gear, {
      classKey: "warrior",
    });
    const without = estimateTotalDps({ ...stats, reflection: 0 }, franky, G, gear, {
      classKey: "warrior",
    });
    expect(withReflect.abilityLines?.some((l) => l.key === "reflection_return")).toBe(true);
    expect(withReflect.totalDps).toBeGreaterThan(without.totalDps);
    // Cap 30% × franky attack × freq (no resistance)
    const expected = 0.3 * franky.attack * franky.frequency;
    const line = withReflect.abilityLines?.find((l) => l.key === "reflection_return");
    expect(line?.dps).toBeCloseTo(expected, 0);
  });
});
