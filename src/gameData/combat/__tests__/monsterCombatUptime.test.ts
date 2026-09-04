import {
  combinedCombatChaseUptimeMultiplier,
  escapistApplies,
  monsterCombatChargeSpeed,
  resolveMonsterChaseUptime,
  rollWarpOnHitDowntime,
  warpOnHitChance,
  warpOnHitUptimeMultiplier,
  WARP_ON_HIT_REPOSITION_MS,
} from "../monsterCombatUptime";
import { deriveMonsterChargeFromSpeed } from "../serverCombatOverrides";
import { expectedFrozenUptime } from "../timedSkillRotation";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("warp_on_hit uptime", () => {
  it("reads attr0 as probability from G monster abilities", () => {
    expect(warpOnHitChance({ warp_on_hit: { attr0: 0.08 } })).toBe(0.08);
    expect(warpOnHitChance(undefined)).toBe(0);
  });

  it("reduces sustained DPS when warps add chase downtime", () => {
    const mult = warpOnHitUptimeMultiplier(0.08, 1, WARP_ON_HIT_REPOSITION_MS);
    expect(mult).toBeLessThan(1);
    expect(mult).toBeCloseTo(1 / (1 + 0.08 * 2), 5);
  });

  it("does not warp on killing blows", () => {
    expect(rollWarpOnHitDowntime(1, 100, 100, () => 0)).toBe(0);
  });

  it("rolls reposition ms on surviving hits", () => {
    expect(rollWarpOnHitDowntime(1, 50, 200, () => 0)).toBe(WARP_ON_HIT_REPOSITION_MS);
    expect(rollWarpOnHitDowntime(0.5, 50, 200, () => 0.99)).toBe(0);
  });

  it("skips warp when target is disabled (server is_disabled)", () => {
    expect(rollWarpOnHitDowntime(1, 50, 200, () => 0, WARP_ON_HIT_REPOSITION_MS, true)).toBe(0);
  });

  it("formulation disabled uptime suppresses warp chase penalty", () => {
    const G = loadCombatTestG();
    const withWarp = resolveMonsterChaseUptime({
      G,
      monsterAbilities: { warp_on_hit: { attr0: 0.08 } },
      hitFrequency: 1,
    });
    const disabled = resolveMonsterChaseUptime({
      G,
      monsterAbilities: { warp_on_hit: { attr0: 0.08 } },
      hitFrequency: 1,
      disabledUptime: 1,
    });
    expect(withWarp.chaseUptimeMult).toBeLessThan(1);
    expect(disabled.chaseUptimeMult).toBe(1);
    expect(disabled.abilityLines.some((l) => l.key === "mability:warp_on_hit")).toBe(false);
  });
});

describe("escapist uptime", () => {
  it("stacks escapist with warp_on_hit downtime", () => {
    const mult = combinedCombatChaseUptimeMultiplier({
      warpChance: 0.08,
      escapistActive: true,
      hitFrequency: 1,
    });
    expect(mult).toBeCloseTo(1 / (1 + 2 * (0.08 + 1)), 5);
  });

  it("applies full escapist penalty at 1 hit/s", () => {
    const mult = combinedCombatChaseUptimeMultiplier({
      warpChance: 0,
      escapistActive: true,
      hitFrequency: 1,
    });
    expect(mult).toBeCloseTo(1 / 3, 5);
  });

  it("woven stacks lengthen harpy warp chase (slower charge-back)", () => {
    const G = loadCombatTestG();
    const plain = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
    });
    const woven = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
      wovenStacks: 10,
    });
    expect(plain.repositionMs).toBe(WARP_ON_HIT_REPOSITION_MS);
    expect(woven.repositionMs).toBeGreaterThan(plain.repositionMs);
    expect(woven.chaseUptimeMult).toBeLessThan(plain.chaseUptimeMult);
  });

  it("tangled uptime lengthens harpy warp chase via speed cap 24", () => {
    const G = loadCombatTestG();
    expect(G.conditions.tangled.set_speed).toBe(24);
    const plain = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
    });
    const tangled = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
      tangledUptime: 1,
    });
    expect(tangled.repositionMs).toBeGreaterThan(plain.repositionMs);
    expect(tangled.chaseUptimeMult).toBeLessThan(plain.chaseUptimeMult);
  });

  it("frozen uptime lengthens harpy warp chase via apply_stats speed −40", () => {
    const G = loadCombatTestG();
    expect(G.conditions.frozen.speed).toBe(-40);
    expect(G.monsters.harpy.charge).toBe(96);
    const plain = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
    });
    const frozen = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } },
      hitFrequency: 2,
      frozenUptime: 1,
    });
    // 2000ms × 96 / (96 − 40) ≈ 3428.57
    expect(frozen.repositionMs).toBeCloseTo(WARP_ON_HIT_REPOSITION_MS * (96 / 56), 5);
    expect(frozen.repositionMs).toBeGreaterThan(plain.repositionMs);
    expect(frozen.chaseUptimeMult).toBeLessThan(plain.chaseUptimeMult);
  });

  it("snowball frozen uptime lengthens harpy chase vs no-freeze loadout", () => {
    const G = loadCombatTestG();
    const abilities = G.monsters.harpy.abilities as { warp_on_hit: { attr0: number } };
    const plain = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: abilities,
      hitFrequency: 2,
    });
    const withSnow = resolveMonsterChaseUptime({
      G,
      targetMonsterKey: "harpy",
      monsterAbilities: abilities,
      hitFrequency: 2,
      frozenUptime: expectedFrozenUptime(G, {
        useSkillRotation: true,
        classKey: "mage",
        playerLevel: 80,
        playerMp: 2000,
        playerAttackMpCost: 10,
        assumeConsumables: true,
      }),
    });
    expect(withSnow.repositionMs).toBeGreaterThan(plain.repositionMs);
  });

  it("respects fieldgen dampening override", () => {
    const G = loadCombatTestG();
    expect(
      escapistApplies(G, {
        targetMonsterKey: "tinyp",
        classKey: "warrior",
        gear: { mainhand: { name: "axe" } },
        assumeFieldgenDampening: true,
      }),
    ).toBe(false);
    expect(
      escapistApplies(G, {
        targetMonsterKey: "tinyp",
        classKey: "warrior",
        gear: { mainhand: { name: "axe" } },
        assumeFieldgenDampening: false,
      }),
    ).toBe(true);
  });
});

describe("monster combat charge speed", () => {
  it("derives charge from speed when G omits charge (process_game_data)", () => {
    const G = loadCombatTestG();
    expect(G.monsters.tinyp.charge).toBeUndefined();
    expect(G.monsters.tinyp.speed).toBe(24);
    expect(monsterCombatChargeSpeed(G, "tinyp")).toBe(38);
    expect(deriveMonsterChargeFromSpeed(12)).toBe(20);
    expect(deriveMonsterChargeFromSpeed(6)).toBe(12);
  });

  it("prefers explicit G.charge over derived speed", () => {
    const G = loadCombatTestG();
    expect(G.monsters.harpy.charge).toBe(96);
    expect(monsterCombatChargeSpeed(G, "harpy")).toBe(96);
  });
});
