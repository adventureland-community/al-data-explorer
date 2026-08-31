import { readFileSync } from "fs";
import { join } from "path";

import { resolvePlayerConditionKeys } from "../playerConditions";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("playerConditions", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("withdrawal reduces frequency when assumed", () => {
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const normal = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withdrawn = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, true),
    });
    expect(withdrawn.frequency).toBeLessThan(normal.frequency ?? 0);
  });
});
