import { estimateIncomingDps } from "../estimateIncomingDps";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";
import { monsterToCombatEntityFromG } from "../index";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("monster incoming debuff event sim", () => {
  const G = loadCombatTestG();
  const monster = { attack: 500, frequency: 2, damage_type: "physical" as const, hp: 1_000_000 };
  const player = {
    attack: 100,
    frequency: 2,
    damage_type: "physical" as const,
    armor: 200,
    hp: 1000,
    stun: 100,
  };

  it("event sim freeze gear matches formulation incoming DPS ratio", () => {
    const simMs = 60_000;
    const plain = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 2,
      durationMs: simMs,
    });
    const debuffOpts = {
      G,
      playerAbilities: { poison: { key: "poison", attr0: 100, unlimited: false } },
      playerHitFrequency: 2,
      durationMs: simMs,
    };
    const formulation = estimateIncomingDps(monster, player, debuffOpts);
    const event = estimateIncomingDps(monster, player, {
      ...debuffOpts,
      mode: "event" as const,
      rng: () => 0.5,
    });
    expect(formulation.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(event.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(event.totalDps / plain.totalDps).toBeCloseTo(formulation.totalDps / plain.totalDps, 1);
  });

  it("event sim stun stat matches formulation incoming DPS ratio", () => {
    const simMs = 60_000;
    const plain = estimateIncomingDps(monster, player, {
      G,
      playerHitFrequency: 2,
      durationMs: simMs,
    });
    const debuffOpts = {
      G,
      playerHitFrequency: 2,
      playerStun: 50,
      playerDamageType: "physical" as const,
      durationMs: simMs,
    };
    const formulation = estimateIncomingDps(monster, player, debuffOpts);
    const event = estimateIncomingDps(monster, player, {
      ...debuffOpts,
      mode: "event" as const,
      rng: () => 0.1,
    });
    expect(formulation.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    expect(event.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    expect(event.totalDps).toBeLessThan(plain.totalDps);
    expect(event.totalDps / plain.totalDps).toBeCloseTo(formulation.totalDps / plain.totalDps, 1);
  });

  it("event sim poisonous monster tracks poisoned for incoming sustain", () => {
    const testG = loadCombatTestG();
    const scorpio = monsterToCombatEntityFromG(testG, testG.monsters.bscorpion);
    const testPlayer = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
      mp: 500,
    };
    const simMs = 60_000;
    const formulation = estimateIncomingDps(scorpio, testPlayer, {
      G: testG,
      targetMonsterKey: "bscorpion",
      playerHitFrequency: 2,
      potionSim: { enabled: true, mpPotion: "mp", hpPotion: null },
      durationMs: simMs,
    });
    const event = estimateIncomingDps(scorpio, testPlayer, {
      G: testG,
      targetMonsterKey: "bscorpion",
      playerHitFrequency: 2,
      potionSim: { enabled: true, mpPotion: "mp", hpPotion: null },
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    expect(formulation.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(
      event.debuffLines?.some((l) => l.key === "poisoned" && l.detail?.includes("event sim")),
    ).toBe(true);
    const formulationMp = formulation.sustainLines?.find((l) => l.key.startsWith("potion:"));
    const eventMp = event.sustainLines?.find((l) => l.key.startsWith("potion:"));
    const bothHaveMp = Boolean(formulationMp && eventMp);
    expect(bothHaveMp ? eventMp!.perSecond / formulationMp!.perSecond : 1).toBeCloseTo(1, 1);
  });

  it("event sim putrid monster matches formulation cursed incoming amp", () => {
    const testG = loadCombatTestG();
    const purple = monsterToCombatEntityFromG(testG, testG.monsters.gpurplepro);
    const testPlayer = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
      mp: 500,
    };
    const hitFreq = testPlayer.frequency;
    const simMs = 60_000;
    const formulation = estimateIncomingDps(purple, testPlayer, {
      G: testG,
      playerHitFrequency: hitFreq,
      targetMonsterKey: "gpurplepro",
      durationMs: simMs,
    });
    const event = estimateIncomingDps(purple, testPlayer, {
      G: testG,
      playerHitFrequency: hitFreq,
      targetMonsterKey: "gpurplepro",
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    expect(formulation.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(
      event.debuffLines?.some((l) => l.key === "cursed" && l.detail?.includes("event sim")),
    ).toBe(true);
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 1);
  });

  it("warpstomp stun reduces player freeze uptime on monster in incoming event sim", () => {
    const testG = loadCombatTestG();
    const purple = monsterToCombatEntityFromG(testG, testG.monsters.gpurplepro);
    const ent = monsterToCombatEntityFromG(testG, testG.monsters.ent);
    const testPlayer = {
      attack: 500,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
      mp: 500,
    };
    const simMs = 60_000;
    const freezeGear = {
      playerAbilities: { freeze: { key: "freeze", attr0: 100, unlimited: false } },
      playerHitFrequency: 2,
      durationMs: simMs,
      mode: "event" as const,
      rng: () => 0.5,
    };
    const purpleFreeze = estimateIncomingDps(purple, testPlayer, {
      G: testG,
      targetMonsterKey: "gpurplepro",
      abilities: testG.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
      ...freezeGear,
    });
    const entFreeze = estimateIncomingDps(ent, testPlayer, { G: testG, ...freezeGear });
    const purpleFormulation = estimateIncomingDps(purple, testPlayer, {
      G: testG,
      targetMonsterKey: "gpurplepro",
      abilities: testG.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
      playerAbilities: freezeGear.playerAbilities,
      playerHitFrequency: freezeGear.playerHitFrequency,
      durationMs: simMs,
    });
    expect(purpleFreeze.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    expect(
      purpleFreeze.debuffLines?.some((l) => l.key === "stunned" && l.detail?.includes("event sim")),
    ).toBe(true);
    expect(purpleFreeze.totalDps).toBeGreaterThan(entFreeze.totalDps);
    expect(purpleFreeze.totalDps / purpleFormulation.totalDps).toBeCloseTo(1, 0);
  });

  it("event sim weave tracks stacked speed debuff on target", () => {
    const simMs = 30_000;
    const event = estimateIncomingDps(monster, player, {
      G,
      playerAbilities: { weave: { key: "weave", attr0: 0, unlimited: false } },
      playerHitFrequency: 3,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const wovenLine = event.debuffLines?.find((l) => l.key === "woven");
    expect(wovenLine?.detail).toMatch(/stacks/);
    expect(wovenLine?.detail).toMatch(/−3\/stack/);
  });
});
