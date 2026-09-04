import { readFileSync } from "fs";
import { join } from "path";

import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { SERVER_PLAYER_SPEED_FLOOR, SERVER_WINTERLAND_SPEED_MULT } from "../serverCombatOverrides";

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
    // Base −10 + winterland +25 = +15 before ×0.95; after round/floor, skates stay faster.
    expect((winterSkates.speed ?? 0) - (winterBare.speed ?? 0)).toBeGreaterThanOrEqual(
      Math.floor(15 * SERVER_WINTERLAND_SPEED_MULT) - 1,
    );
    expect(winterSkates.speed ?? 0).toBeGreaterThan(winterBare.speed ?? 0);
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
    expect(Number.isInteger(bare.speed)).toBe(true);
    expect(bare.speed ?? 0).toBeGreaterThanOrEqual(SERVER_PLAYER_SPEED_FLOOR);

    const bareWinter = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
    });
    expect(Number.isInteger(bareWinter.speed)).toBe(true);
    expect(bareWinter.speed ?? 0).toBeLessThan(bare.speed ?? 0);
    expect(bareWinter.speed ?? 0).toBeGreaterThanOrEqual(SERVER_PLAYER_SPEED_FLOOR);
    // ×0.95 on pre-round speed then round — about 5% slower (rounding can differ by 1 vs bare*0.95).
    expect(bareWinter.speed ?? 0).toBeGreaterThanOrEqual(
      Math.round((bare.speed ?? 0) * SERVER_WINTERLAND_SPEED_MULT) - 1,
    );
    expect(bareWinter.speed ?? 0).toBeLessThanOrEqual(
      Math.round((bare.speed ?? 0) * SERVER_WINTERLAND_SPEED_MULT) + 1,
    );

    const gear = { shoes: matrixItemAtLevel("iceskates", 0) };
    const withSkatesNoMap = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    expect(Number.isInteger(withSkatesNoMap.speed)).toBe(true);
    expect(withSkatesNoMap.speed ?? 0).toBeLessThan(bare.speed ?? 0);

    const winterSkates = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
      mapKey: "winterland",
    });
    expect(Number.isInteger(winterSkates.speed)).toBe(true);
    expect(winterSkates.speed ?? 0).toBeGreaterThan(bareWinter.speed ?? 0);
  });
});
