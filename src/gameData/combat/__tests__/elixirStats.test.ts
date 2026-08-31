import { readFileSync } from "fs";
import { join } from "path";

import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("elixir slot in combat stats", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("elixirstr2 increases warrior attack via str", () => {
    const naked = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("firestaff", 0) },
      G,
    });
    const withElixir = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {
        mainhand: matrixItemAtLevel("firestaff", 0),
        elixir: matrixItemAtLevel("elixirstr2", 0),
      },
      G,
    });
    expect(withElixir.attack).toBeGreaterThan(naked.attack);
    expect(withElixir.str).toBeGreaterThan(naked.str ?? 0);
  });
});
