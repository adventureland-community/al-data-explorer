import { readFileSync } from "fs";
import { join } from "path";
import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("class base attack from G.classes", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("adds ranger class_def.attack before item scaling like calculate_player_stats", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    // Bare: class attack + max(item_attack,5)*dex/20, then output/100 (ranger output 100).
    const scaledItem = Math.max(0, 5) * ((stats.dex ?? 0) / 20);
    const expected = Math.round(((G.classes.ranger.attack + scaledItem) * 100) / 100);
    expect(stats.attack).toBe(expected);
    expect(stats.attack ?? 0).toBeGreaterThan(scaledItem);
  });
});
