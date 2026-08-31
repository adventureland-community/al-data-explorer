import { readFileSync } from "fs";
import { join } from "path";

import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("resolveCombatStats map extras", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("applies iceskates winterland speed extras when mapKey is set", () => {
    expect(G.items.iceskates.winterland.speed).toBe(25);
    const ranger = { className: "ranger", ...G.classes.ranger };
    const gear = { shoes: matrixItemAtLevel("iceskates", 0) };
    const plain = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const winter = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
      mapKey: "winterland",
    });
    expect((winter.speed ?? 0) - (plain.speed ?? 0)).toBe(25);
  });
});
