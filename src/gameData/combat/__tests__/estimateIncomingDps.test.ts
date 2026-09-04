import { estimateIncomingDps } from "../estimateIncomingDps";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";
import { monsterGoldstealHitLandFactor } from "../monsterGoldsteal";
import {
  estimateTotalDps,
  expectedOutgoingReflectionSelfDamage,
  incomingReflectionFactor,
  outgoingReflectionRisk,
  playerReflectionReturnDps,
} from "../index";
import {
  expectedCompleteAttackMitigatedDamage,
  expectedOverCompleteAttackVariance,
} from "../completeAttackDamage";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { collectSkillUtilityDebuffSchedules } from "../timedSkillRotation";
import {
  combatTestClass,
  combatTestMonsterAbilities,
  combatTestMonsterEntityPlain,
  loadCombatTestG,
  tankyPlayer as withTankyHp,
} from "../testing/combatTestFixtures";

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
    const G = loadCombatTestG();
    const armadillo = combatTestMonsterEntityPlain(G, "armadillo");
    const warrior = combatTestClass(G, "warrior");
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
    const ranged = estimateIncomingDps(
      armadillo,
      { ...stats, range: 120 },
      {
        playerHitFrequency: stats.frequency,
        playerDamageType: "physical",
      },
    );
    expect(melee.riskLines?.some((l) => l.key === "dreturn")).toBe(true);
    expect(ranged.riskLines?.some((l) => l.key === "dreturn")).toBeFalsy();
    expect(melee.secondsToDeath!).toBeLessThan(ranged.secondsToDeath!);
  });

  it("risk lines use proccing hit rate when skill rotation is on", () => {
    const G = loadCombatTestG();
    const armadillo = combatTestMonsterEntityPlain(G, "armadillo");
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const autosOnly = estimateIncomingDps(armadillo, stats, {
      G,
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
    });
    const withRotation = estimateIncomingDps(armadillo, stats, {
      G,
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
      useSkillRotation: true,
      classKey: "rogue",
      playerLevel: 80,
      playerMp: stats.mp,
      playerStats: stats,
      gear,
      assumeConsumables: true,
    });
    const autosRisk = autosOnly.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    const rotRisk = withRotation.riskLines?.find((l) => l.key === "dreturn")?.perSecond ?? 0;
    expect(rotRisk).toBeGreaterThan(autosRisk);
  });

  it("porcupine dreturn dominates TTD vs monster autos alone", () => {
    const G = loadCombatTestG();
    const porcupine = combatTestMonsterEntityPlain(G, "porcupine");
    const warrior = combatTestClass(G, "warrior");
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
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "zapper0");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "zapper0"),
    });
    expect(incoming.abilityDps).toBeGreaterThan(0);
    expect(incoming.abilityLines?.some((l) => l.key === "mability:zap")).toBe(true);
    expect(incoming.totalDps).toBeGreaterThan(incoming.autoAttackDps);
  });

  it("dragold multi_burn adds fireball ability DPS", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "dragold");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "dragold"),
    });
    expect(incoming.abilityLines?.some((l) => l.key === "mability:multi_burn")).toBe(true);
    expect(incoming.abilityDps).toBeGreaterThan(0);
  });

  it("dragold multi_burn adds burned DoT incoming from G.conditions.burned", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "dragold");
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, {
      G,
      abilities: combatTestMonsterAbilities(G, "dragold"),
    });
    const hitLine = incoming.abilityLines?.find((l) => l.key === "mability:multi_burn");
    const burnLine = incoming.abilityLines?.find((l) => l.key === "mability:multi_burn:burn");
    expect(incoming.debuffLines?.some((l) => l.key === "burned")).toBe(true);
    expect(burnLine?.dps).toBeGreaterThan(0);
    expect(incoming.abilityDps).toBeGreaterThan(hitLine?.dps ?? 0);
  });

  it("fireroamer on-hit burn ability adds burned DoT beyond autos", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "fireroamer");
    const without = estimateIncomingDps(monster, player, { G, abilities: {} });
    const withBurn = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "fireroamer"),
    });
    expect(withBurn.abilityLines?.some((l) => l.key === "mability:burn")).toBe(true);
    expect(withBurn.debuffLines?.some((l) => l.key === "burned")).toBe(true);
    expect(withBurn.abilityDps).toBeGreaterThan(0);
    expect(withBurn.totalDps).toBeGreaterThan(without.totalDps);
  });

  it("fireroamer burn scales with map burn_multiplier", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "fireroamer");
    const abilities = combatTestMonsterAbilities(G, "fireroamer");
    const baseline = estimateIncomingDps(monster, player, { G, abilities });
    const winter = estimateIncomingDps(monster, player, {
      G,
      abilities,
      mapKey: "winterland",
    });
    const desert = estimateIncomingDps(monster, player, {
      G,
      abilities,
      mapKey: "desertland",
    });
    const baseBurn = baseline.abilityLines?.find((l) => l.key === "mability:burn")?.dps ?? 0;
    const winterBurn = winter.abilityLines?.find((l) => l.key === "mability:burn")?.dps ?? 0;
    const desertBurn = desert.abilityLines?.find((l) => l.key === "mability:burn")?.dps ?? 0;
    expect(baseBurn).toBeGreaterThan(0);
    expect(winterBurn / baseBurn).toBeCloseTo(0.6, 5);
    // desertland 1.6× caps at 100% when attr0 is 100
    expect(desertBurn).toBeCloseTo(baseBurn, 5);
    expect(winter.abilityLines?.find((l) => l.key === "mability:burn")?.detail).toContain(
      "map ×0.6",
    );
  });

  it("sugarrush gear raises formulation player hit rate and shows buff line", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "goo") ?? {
      hp: 5000,
      attack: 50,
      frequency: 1,
      damage_type: "physical" as const,
    };
    const plain = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1,
    });
    const rushed = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1,
      playerAbilities: { sugarrush: { key: "sugarrush", attr0: 100, unlimited: false } },
    });
    expect(plain.debuffLines?.some((l) => l.key === "sugarrush")).toBeFalsy();
    expect(rushed.debuffLines?.some((l) => l.key === "sugarrush")).toBe(true);
    expect(rushed.debuffLines?.find((l) => l.key === "sugarrush")?.detail).toContain("frequency");
    // Partial freeze: more hits from sugarrush → more freeze uptime → lower incoming DPS.
    const plainFreeze = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1,
      playerAbilities: { freeze: { key: "freeze", attr0: 20, unlimited: false } },
    });
    const rushFreeze = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 1,
      playerAbilities: {
        sugarrush: { key: "sugarrush", attr0: 100, unlimited: false },
        freeze: { key: "freeze", attr0: 20, unlimited: false },
      },
    });
    expect(rushFreeze.totalDps).toBeLessThan(plainFreeze.totalDps);
  });

  it("oneeye stone shows G.conditions.stoned on incoming debuffs", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "oneeye");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "oneeye"),
    });
    expect(incoming.debuffLines?.some((l) => l.key === "stoned")).toBe(true);
  });

  it("ent mtangle shows G.conditions.tangled on incoming debuffs", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "ent");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "ent"),
    });
    expect(incoming.debuffLines?.some((l) => l.key === "tangled")).toBe(true);
  });

  it("ggreenpro tangle shows G.conditions.tangled on incoming debuffs", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "ggreenpro");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "ggreenpro"),
    });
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
    const G = loadCombatTestG();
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
    const G = loadCombatTestG();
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
    const G = loadCombatTestG();
    expect(combatTestMonsterEntityPlain(G, "mrgreen").phresistance).toBe(100);
    const mrgreen = combatTestMonsterEntityPlain(G, "mrgreen");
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
    const G = loadCombatTestG();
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
    const G = loadCombatTestG();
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
    const G = loadCombatTestG();
    const priest = combatTestClass(G, "priest");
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
    const G = loadCombatTestG();
    const paladin = combatTestClass(G, "paladin");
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

  it("mana shield scales abilityLines so Damage share sums to totalDps", () => {
    const G = loadCombatTestG();
    const paladin = combatTestClass(G, "paladin");
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const monster = combatTestMonsterEntityPlain(G, "xmagefz");
    const shielded = estimateIncomingDps(monster, stats, {
      G,
      abilities: combatTestMonsterAbilities(G, "xmagefz"),
      useSkillRotation: true,
      classKey: "paladin",
      playerLevel: 80,
      playerMp: stats.mp ?? 2000,
      assumeMshield: true,
    });
    expect(shielded.abilityLines?.length ?? 0).toBeGreaterThan(0);
    const lineSum =
      shielded.autoAttackDps +
      (shielded.abilityLines ?? []).reduce((sum, line) => sum + line.dps, 0);
    expect(lineSum).toBeCloseTo(shielded.totalDps, 1);
    expect(shielded.abilityDps).toBeCloseTo(
      (shielded.abilityLines ?? []).reduce((sum, line) => sum + line.dps, 0),
      5,
    );
  });

  it("xmagefz deepfreeze adds ability incoming DPS from G.skills", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "xmagefz");
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, {
      G,
      abilities: combatTestMonsterAbilities(G, "xmagefz"),
    });
    expect(incoming.abilityLines?.some((l) => l.key === "mability:deepfreeze")).toBe(true);
    expect(incoming.abilityDps).toBeGreaterThan(0);
    expect(incoming.debuffLines?.some((l) => l.key === "deepfreezed")).toBe(true);
  });

  it("MP potions extend paladin mana shield sustain", () => {
    const G = loadCombatTestG();
    const paladin = combatTestClass(G, "paladin");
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

  it("event-mode mana shield hero DPS matches Timeline HP drain metrics", () => {
    const G = loadCombatTestG();
    const paladin = combatTestClass(G, "paladin");
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const monster = { attack: 800, frequency: 1.5, damage_type: "physical" as const, hp: 5000 };
    const shielded = estimateIncomingDps(monster, stats, {
      G,
      mode: "event",
      playerHitFrequency: stats.frequency,
      useSkillRotation: true,
      classKey: "paladin",
      playerLevel: 80,
      playerMp: stats.mp ?? 2000,
      assumeMshield: true,
      durationMs: 10_000,
      rng: () => 0.5,
    });
    expect(shielded.timelineLog).toBeDefined();
    expect(shielded.debuffLines?.some((l) => l.key === "mshield")).toBe(true);
    expect(shielded.sustainLines?.some((l) => l.key === "mshield:mp")).toBe(true);
    expect(shielded.sustainLines!.find((l) => l.key === "mshield:mp")!.detail).toMatch(/event sim/);
    const plain = estimateIncomingDps(monster, stats, {
      G,
      mode: "event",
      playerHitFrequency: stats.frequency,
      assumeMshield: false,
      durationMs: 10_000,
      rng: () => 0.5,
    });
    expect(shielded.totalDps).toBeLessThan(plain.totalDps);
  });

  it("monster weakness_aura shows G-driven debuff line", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "bscorpion");
    const incoming = estimateIncomingDps(monster, player, {
      G,
      abilities: combatTestMonsterAbilities(G, "bscorpion"),
    });
    expect(incoming.debuffLines?.some((l) => l.key === "weakness")).toBe(true);
  });

  it("icegolem multi_freeze shows frozen debuff on incoming tab", () => {
    const G = loadCombatTestG();
    const monster = combatTestMonsterEntityPlain(G, "icegolem");
    const tankyPlayer = withTankyHp(player);
    const incoming = estimateIncomingDps(monster, tankyPlayer, {
      G,
      abilities: combatTestMonsterAbilities(G, "icegolem"),
    });
    expect(incoming.debuffLines?.some((l) => l.key === "frozen")).toBe(true);
    expect(incoming.abilityLines?.some((l) => l.key === "mability:multi_freeze")).toBe(true);
  });
});

describe("assumeMarked outgoing DPS", () => {
  const G = loadCombatTestG();
  const ranger = combatTestClass(G, "ranger");
  const ent = combatTestMonsterEntityPlain(G, "ent");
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
    const source = { damage_type: "magical" as const, resistance: 0, rpiercing: 0 };
    const target = { reflection: 20, rpiercing: 0 };
    const risk = outgoingReflectionRisk(source, target, 100, 2);
    const selfHit = expectedOutgoingReflectionSelfDamage(100, source, target);
    expect(risk?.perSecond).toBeCloseTo(selfHit * 2 * 0.2, 5);
  });

  it("incomingReflectionFactor is 1 for physical", () => {
    expect(incomingReflectionFactor({ damage_type: "physical" }, { reflection: 100 })).toBe(1);
  });

  it("magical autos vs tiger (100% reflection) deal zero expected damage", () => {
    const G = loadCombatTestG();
    const tiger = combatTestMonsterEntityPlain(G, "tiger");
    const mage = combatTestClass(G, "mage");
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
    const vsGoo = estimateTotalDps(stats, combatTestMonsterEntityPlain(G, "goo"), G, gear, {
      classKey: "mage",
    });
    expect(vsTiger.hitDamage).toBe(0);
    expect(vsTiger.autoAttackDps).toBe(0);
    expect(vsTiger.riskLines?.some((l) => l.key === "reflection")).toBe(true);
    expect(vsGoo.hitDamage).toBeGreaterThan(0);
  });

  it("magical autos vs xmagen (30% reflection) keep 70% expected hit damage", () => {
    const G = loadCombatTestG();
    const xmagen = combatTestMonsterEntityPlain(G, "xmagen");
    const mage = combatTestClass(G, "mage");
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
    const expectedSelf = expectedOutgoingReflectionSelfDamage(stats.attack, stats, xmagen);
    expect(reflected.riskLines?.find((l) => l.key === "reflection")?.perSecond).toBeCloseTo(
      expectedSelf * (stats.frequency ?? 0) * 0.3,
      5,
    );
  });

  it("reflection risk includes magical skill hits with rotation", () => {
    const G = loadCombatTestG();
    const xmagen = combatTestMonsterEntityPlain(G, "xmagen");
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const autosOnly = estimateTotalDps(stats, xmagen, G, gear, { classKey: "mage" });
    const withCburst = estimateTotalDps(stats, xmagen, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const autosRisk = autosOnly.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    const rotRisk = withCburst.riskLines?.find((l) => l.key === "reflection")?.perSecond ?? 0;
    expect(rotRisk).toBeGreaterThan(autosRisk);
  });

  it("playerReflectionReturnDps credits magical monsters only", () => {
    const magical = playerReflectionReturnDps(
      { reflection: 30 },
      { attack: 1000, frequency: 2, damage_type: "magical" },
    );
    const core = expectedOverCompleteAttackVariance((rewriteVariance) =>
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: Math.ceil(1000 * rewriteVariance) || 0,
        comboMult: 1,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }),
    );
    expect(magical?.dps).toBeCloseTo(0.3 * core * 2, 5);
    expect(magical?.dps).not.toBeCloseTo(0.3 * 1000 * 2, 5);
    expect(
      playerReflectionReturnDps(
        { reflection: 30 },
        { attack: 1000, frequency: 2, damage_type: "physical" },
      ),
    ).toBeNull();
  });

  it("caps reflection at 30 and adds return DPS vs franky-scale magical", () => {
    const G = loadCombatTestG();
    const franky = combatTestMonsterEntityPlain(G, "franky");
    const warrior = combatTestClass(G, "warrior");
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
    const expected = playerReflectionReturnDps(
      { reflection: 30, rpiercing: stats.rpiercing },
      franky,
    );
    const line = withReflect.abilityLines?.find((l) => l.key === "reflection_return");
    expect(expected).not.toBeNull();
    expect(line?.dps).toBeCloseTo(expected!.dps, 5);
    expect(line?.dps).not.toBeCloseTo(0.3 * franky.attack * franky.frequency, 1);
  });

  it("grinch goldsteal shows incoming gold stolen risk", () => {
    const G = loadCombatTestG();
    const target = combatTestMonsterEntityPlain(G, "ent");
    const warrior = combatTestClass(G, "warrior");
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const incoming = estimateIncomingDps(target, stats, {
      G,
      targetMonsterKey: "grinch",
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
    });
    const vsEnt = estimateIncomingDps(target, stats, {
      G,
      targetMonsterKey: "ent",
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
    });
    const goldLine = incoming.riskLines?.find((l) => l.key === "goldsteal");
    const landFactor = monsterGoldstealHitLandFactor(target, stats);
    expect(goldLine?.perSecond).toBeCloseTo((target.frequency ?? 0) * 6.5 * landFactor, 5);
    expect(vsEnt.riskLines?.some((l) => l.key === "goldsteal")).toBeFalsy();
    expect(incoming.secondsToDeath).toBeCloseTo(vsEnt.secondsToDeath ?? 0, 5);
  });

  it("goldsteal risk drops when magical hits are reflected", () => {
    const G = loadCombatTestG();
    const grinch = combatTestMonsterEntityPlain(G, "grinch");
    const basePlayer = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 1000,
    };
    const plain = estimateIncomingDps(grinch, basePlayer, {
      G,
      targetMonsterKey: "grinch",
    });
    const reflective = estimateIncomingDps(
      grinch,
      { ...basePlayer, reflection: 100 },
      {
        G,
        targetMonsterKey: "grinch",
      },
    );
    const plainGold = plain.riskLines?.find((l) => l.key === "goldsteal")?.perSecond ?? 0;
    const reflectiveGold = reflective.riskLines?.find((l) => l.key === "goldsteal")?.perSecond ?? 0;
    expect(plainGold).toBeGreaterThan(0);
    expect(reflectiveGold).toBeLessThan(plainGold);
    expect(reflectiveGold).toBeCloseTo(plainGold * 0.7, 5);
  });
});

describe("incoming putrid procs gate", () => {
  const G = loadCombatTestG();

  it("event sim putrid uses proccing hits only with skill rotation", () => {
    const purple = combatTestMonsterEntityPlain(G, "gpurplepro");
    const rogue = combatTestClass(G, "rogue");
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const simMs = 30_000;
    const autosOnly = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
      targetMonsterKey: "gpurplepro",
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const withRotation = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
      targetMonsterKey: "gpurplepro",
      playerHitFrequency: stats.frequency,
      playerDamageType: stats.damage_type,
      useSkillRotation: true,
      classKey: "rogue",
      playerLevel: 80,
      playerMp: stats.mp,
      playerStats: stats,
      gear,
      assumeConsumables: true,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const autosCursed = autosOnly.debuffLines?.find((l) => l.key === "cursed")?.detail ?? "";
    const rotCursed = withRotation.debuffLines?.find((l) => l.key === "cursed")?.detail ?? "";
    const autosProcs = Number(autosCursed.match(/(\d+) proc hits/)?.[1] ?? 0);
    const rotProcs = Number(rotCursed.match(/(\d+) proc hits/)?.[1] ?? 0);
    expect(autosProcs).toBeGreaterThan(0);
    expect(rotProcs).toBeGreaterThan(autosProcs);
  });
});

describe("incoming TTD includes outgoing lifesteal", () => {
  const G = loadCombatTestG();

  it("extends secondsToDeath when the player has lifesteal", () => {
    const warrior = combatTestClass(G, "warrior");
    const gear = { mainhand: matrixItemAtLevel("blade", 0) };
    const base = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withLs = { ...base, lifesteal: 40, hp: 2000 };
    const withoutLs = { ...base, lifesteal: 0, hp: 2000 };
    const bruiser = {
      ...combatTestMonsterEntityPlain(G, "goo"),
      attack: 800,
      frequency: 1.5,
      armor: 0,
      resistance: 0,
      hp: 50_000,
    };

    const noSteal = estimateIncomingDps(bruiser, withoutLs, {
      G,
      playerHitFrequency: withoutLs.frequency,
      playerDamageType: withoutLs.damage_type,
      classKey: "warrior",
      playerLevel: 80,
    });
    const steal = estimateIncomingDps(bruiser, withLs, {
      G,
      playerHitFrequency: withLs.frequency,
      playerDamageType: withLs.damage_type,
      classKey: "warrior",
      playerLevel: 80,
    });

    expect(steal.sustainLines?.some((l) => l.key === "lifesteal")).toBe(true);
    expect(noSteal.sustainLines?.some((l) => l.key === "lifesteal")).toBeFalsy();
    expect(steal.secondsToDeath).not.toBeNull();
    expect(noSteal.secondsToDeath).not.toBeNull();
    expect(steal.secondsToDeath!).toBeGreaterThan(noSteal.secondsToDeath!);
  });
});
