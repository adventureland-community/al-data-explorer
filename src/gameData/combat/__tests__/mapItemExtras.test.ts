import { readFileSync } from "fs";
import { join } from "path";

import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { SERVER_WINTERLAND_SPEED_MULT } from "../serverCombatOverrides";

describe("resolveCombatStats map extras", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("applies iceskates winterland speed extras when mapKey is winterland", () => {
    expect(G.items.iceskates.speed).toBe(-10);
    expect(G.items.iceskates.winterland.speed).toBe(25);
    const ranger = { className: "ranger", ...G.classes.ranger };
    const gear = { shoes: matrixItemAtLevel("iceskates", 0) };
    const winterBare = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
    });
    const winterSkates = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
      mapKey: "winterland",
    });
    // Base −10 + winterland +25 = +15 before ×0.95.
    expect((winterSkates.speed ?? 0) - (winterBare.speed ?? 0)).toBeCloseTo(
      15 * SERVER_WINTERLAND_SPEED_MULT,
      5,
    );
  });

  it("applies server winterland speed ×0.95 (not on G.maps.winterland)", () => {
    expect(G.maps.winterland.speed).toBeUndefined();
    expect(SERVER_WINTERLAND_SPEED_MULT).toBe(0.95);
    const ranger = { className: "ranger", ...G.classes.ranger };
    const bare = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    expect(bare.speed ?? 0).toBeGreaterThan(G.classes.ranger.speed);
    const bareWinter = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
    });
    expect(bareWinter.speed).toBeCloseTo((bare.speed ?? 0) * SERVER_WINTERLAND_SPEED_MULT, 5);

    const gear = { shoes: matrixItemAtLevel("iceskates", 0) };
    const withSkatesNoMap = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    expect(withSkatesNoMap.speed).toBeCloseTo(
      (bare.speed ?? 0) + (G.items.iceskates.speed ?? 0),
      5,
    );
    const winterSkates = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
      mapKey: "winterland",
    });
    expect(winterSkates.speed).toBeCloseTo(
      ((bare.speed ?? 0) + (G.items.iceskates.speed ?? 0) + 25) * SERVER_WINTERLAND_SPEED_MULT,
      5,
    );
  });
});
