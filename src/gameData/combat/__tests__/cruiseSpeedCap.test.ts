import { readFileSync } from "fs";
import { join } from "path";

import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import {
  SERVER_CRUISE_DEFAULT,
  applyServerCruiseSpeedCap,
  serverHardshellSetSpeed,
} from "../serverCombatOverrides";

describe("cruise speed cap", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ranger = { className: "ranger" as const, ...G.classes.ranger };

  it("defaults to server cruise || 200000 (no practical cap)", () => {
    expect(SERVER_CRUISE_DEFAULT).toBe(200000);
    expect(applyServerCruiseSpeedCap(120)).toBe(120);
    expect(applyServerCruiseSpeedCap(120, 0)).toBe(120);
    expect(applyServerCruiseSpeedCap(120, undefined)).toBe(120);
    expect(applyServerCruiseSpeedCap(250000)).toBe(SERVER_CRUISE_DEFAULT);
  });

  it("caps at an explicit cruise value", () => {
    expect(applyServerCruiseSpeedCap(120, 40)).toBe(40);
    expect(applyServerCruiseSpeedCap(30, 40)).toBe(30);
  });

  it("resolveCombatStats applies cruise after hardshell, before floor", () => {
    const bare = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    expect(bare.speed ?? 0).toBeGreaterThan(40);

    const cruised = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      cruiseSpeed: 40,
    });
    expect(cruised.speed).toBe(40);

    const shelledThenCruise = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      playerConditions: ["hardshell"],
      cruiseSpeed: 8,
    });
    // Server: hardshell sets 10, then min(10, cruise=8) → 8, then floor.
    expect(serverHardshellSetSpeed(G)).toBe(10);
    expect(shelledThenCruise.speed).toBe(8);
  });
});
