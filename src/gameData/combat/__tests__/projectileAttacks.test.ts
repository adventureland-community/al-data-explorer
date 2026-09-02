import { readFileSync } from "fs";
import { join } from "path";

import {
  playerAttackUsesProjectile,
  resolvePlayerProjectileKey,
  targetIsEscapist,
} from "../projectileAttacks";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("projectileAttacks", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("uses class momentum projectile for warrior melee autos", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    expect(resolvePlayerProjectileKey(G, { classKey: "warrior", gear, atype: "attack" })).toBe(
      "momentum",
    );
    expect(playerAttackUsesProjectile(G, gear, "warrior")).toBe(true);
  });

  it("uses bow item projectile over class default", () => {
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    expect(resolvePlayerProjectileKey(G, { classKey: "ranger", gear, atype: "attack" })).toBe(
      "arrow",
    );
  });

  it("reads escapist from G monsters", () => {
    expect(targetIsEscapist(G, "tinyp")).toBe(true);
    expect(targetIsEscapist(G, "goo")).toBe(false);
  });
});
