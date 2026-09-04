import { readFileSync } from "fs";
import { join } from "path";

import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { serverMerchantStandSpeed } from "../serverCombatOverrides";

describe("merchant stand speed clamp", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const merchant = { className: "merchant" as const, ...G.classes.merchant };

  it("matches hardshell absolute speed (server stand || hardshell → 10)", () => {
    expect(serverMerchantStandSpeed(G)).toBe(10);
  });

  it("clamps resolved speed when merchant stand is assumed", () => {
    const bare = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear: {},
      G,
    });
    expect(bare.speed ?? 0).toBeGreaterThan(10);

    const standing = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear: {},
      G,
      assumeMerchantStand: true,
    });
    expect(standing.speed).toBe(serverMerchantStandSpeed(G));
  });

  it("still allows cruise to lower speed after the stand clamp", () => {
    const standing = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear: {},
      G,
      assumeMerchantStand: true,
      cruiseSpeed: 8,
    });
    expect(standing.speed).toBe(8);
  });
});
