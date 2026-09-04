import { readFileSync } from "fs";
import { join } from "path";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { SERVER_PLAYER_SPEED_FLOOR, finalizeServerPlayerSpeed } from "../serverCombatOverrides";

describe("server player speed finalize", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("rounds and floors like calculate_player_stats", () => {
    expect(SERVER_PLAYER_SPEED_FLOOR).toBe(5);
    expect(finalizeServerPlayerSpeed(54.15)).toBe(54);
    expect(finalizeServerPlayerSpeed(4.2)).toBe(5);
    expect(finalizeServerPlayerSpeed(-10)).toBe(5);
  });

  it("applies floor after heavy speed penalties", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {
        elixir: matrixItemAtLevel("cake", 0),
        gloves: matrixItemAtLevel("handofmidas", 0),
        mainhand: matrixItemAtLevel("bowofthedead", 0),
        shoes: matrixItemAtLevel("iceskates", 0),
      },
      G,
      playerConditions: ["withdrawal"],
    });
    expect(stats.speed).toBe(SERVER_PLAYER_SPEED_FLOOR);
  });

  it("rounds winterland speed after ×0.95", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const bare = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    const winter = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
    });
    // bare is already finalized; recover pre-round winter by re-deriving from attribute path is fragile —
    // assert winter is an integer at/above floor and below bare.
    expect(Number.isInteger(winter.speed)).toBe(true);
    expect(winter.speed ?? 0).toBeGreaterThanOrEqual(SERVER_PLAYER_SPEED_FLOOR);
    expect(winter.speed ?? 0).toBeLessThan(bare.speed ?? 0);
  });
});
