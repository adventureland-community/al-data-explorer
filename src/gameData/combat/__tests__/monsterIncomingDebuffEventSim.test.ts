import { estimateIncomingDps } from "../estimateIncomingDps";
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
    const G = loadCombatTestG();
    const scorpio = monsterToCombatEntityFromG(G, G.monsters.bscorpion);
    const player = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
      mp: 500,
    };
    const simMs = 60_000;
    const formulation = estimateIncomingDps(scorpio, player, {
      G,
      targetMonsterKey: "bscorpion",
      playerHitFrequency: 2,
      potionSim: { enabled: true, mpPotion: "mp", hpPotion: null },
      durationMs: simMs,
    });
    const event = estimateIncomingDps(scorpio, player, {
      G,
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
    if (formulationMp && eventMp) {
      expect(eventMp.perSecond / formulationMp.perSecond).toBeCloseTo(1, 1);
    }
  });

  it("event sim putrid monster matches formulation cursed incoming amp", () => {
    const G = loadCombatTestG();
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const player = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
      mp: 500,
    };
    const hitFreq = player.frequency;
    const simMs = 60_000;
    const formulation = estimateIncomingDps(purple, player, {
      G,
      playerHitFrequency: hitFreq,
      targetMonsterKey: "gpurplepro",
      durationMs: simMs,
    });
    const event = estimateIncomingDps(purple, player, {
      G,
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
});
