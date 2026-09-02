import {
  escapistProjectileCommenceAvoids,
  escapistProjectileLandMultiplier,
  playerAttackUsesProjectile,
  resolvePlayerProjectileKey,
  targetIsEscapist,
} from "../projectileAttacks";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("projectileAttacks", () => {
  const G = loadCombatTestG();

  it("uses class momentum projectile for warrior melee autos", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    expect(
      resolvePlayerProjectileKey(G, { classKey: "warrior", gear, atype: "attack" }),
    ).toBe("momentum");
    expect(playerAttackUsesProjectile(G, { classKey: "warrior", gear })).toBe(true);
  });

  it("uses bow item projectile over class default", () => {
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    expect(
      resolvePlayerProjectileKey(G, { classKey: "ranger", gear, atype: "attack" }),
    ).toBe("arrow");
  });

  it("reads escapist from G monsters", () => {
    expect(targetIsEscapist(G, "tinyp")).toBe(true);
    expect(targetIsEscapist(G, "goo")).toBe(false);
  });

  it("escapist projectile commence avoids warrior autos vs tinyp", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const ctx = { targetMonsterKey: "tinyp", classKey: "warrior", gear };
    expect(
      escapistProjectileCommenceAvoids(G, ctx, "attack"),
    ).toBe(true);
    expect(escapistProjectileLandMultiplier(G, ctx, "attack")).toBe(0);
    expect(
      escapistProjectileCommenceAvoids(G, { ...ctx, assumeFieldgenDampening: true }, "attack"),
    ).toBe(false);
  });
});
