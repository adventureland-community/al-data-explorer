import { readFileSync } from "fs";
import { join } from "path";
import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("server rounded player combat stats", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("rounds ranger hp like calculate_player_stats (level/3 vit term is fractional)", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    expect(Number.isInteger(stats.hp)).toBe(true);
    expect(Number.isInteger(stats.mp)).toBe(true);
    expect(Number.isInteger(stats.armor)).toBe(true);
    expect(Number.isInteger(stats.resistance)).toBe(true);
    expect(Number.isInteger(stats.range)).toBe(true);
    // Pre-round hp is …333 from vit*(48+level/3); server rounds.
    expect(stats.hp).toBe(4628);
  });
});
