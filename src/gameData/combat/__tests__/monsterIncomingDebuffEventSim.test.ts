import { estimateIncomingDps } from "../estimateIncomingDps";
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
});
