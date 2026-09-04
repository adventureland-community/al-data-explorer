import { readFileSync } from "fs";
import { join } from "path";

import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { resolvePlayerConditionKeys } from "../playerConditions";
import { SERVER_HARDSHELL_SPEED_FALLBACK, serverHardshellSetSpeed } from "../serverCombatOverrides";

describe("hardshell set_speed clamp", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior" as const, ...G.classes.warrior };

  it("reads set_speed from G.conditions.hardshell", () => {
    expect(G.conditions.hardshell.set_speed).toBe(10);
    expect(serverHardshellSetSpeed(G)).toBe(10);
    expect(SERVER_HARDSHELL_SPEED_FALLBACK).toBe(10);
  });

  it("clamps resolved speed when hardshell is active", () => {
    const bare = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
    });
    expect(bare.speed).toBeGreaterThan(10);

    const shelled = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      playerConditions: resolvePlayerConditionKeys(G, {}, false, { assumeHardshell: true }),
    });
    expect(shelled.speed).toBe(serverHardshellSetSpeed(G));
    expect(shelled.armor).toBe((bare.armor ?? 0) + (G.conditions.hardshell.armor ?? 0));
  });

  it("overrides fear/winterland reductions (server absolute set)", () => {
    const shelled = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
      fearStacks: 3,
      playerConditions: ["hardshell"],
    });
    expect(shelled.speed).toBe(10);
  });
});
