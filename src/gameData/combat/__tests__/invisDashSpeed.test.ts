import { readFileSync } from "fs";
import { join } from "path";

import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import {
  SERVER_DASH_SPEED_FALLBACK,
  SERVER_INVIS_SPEED_FLAT,
  SERVER_INVIS_SPEED_MULT,
  applyServerInvisSpeed,
  serverDashSetSpeed,
} from "../serverCombatOverrides";

describe("invis and dash speed (calculate_player_stats)", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const rogue = { className: "rogue" as const, ...G.classes.rogue };
  const warrior = { className: "warrior" as const, ...G.classes.warrior };

  it("applies max(speed×0.6, speed−25) for invis", () => {
    expect(SERVER_INVIS_SPEED_MULT).toBe(0.6);
    expect(SERVER_INVIS_SPEED_FLAT).toBe(25);
    expect(applyServerInvisSpeed(100)).toBe(75);
    expect(applyServerInvisSpeed(40)).toBe(24);
    // 30×0.6=18 vs 30−25=5 → 18
    expect(applyServerInvisSpeed(30)).toBe(18);
  });

  it("reads dash set_speed from G.conditions.dash", () => {
    expect(G.conditions.dash.set_speed).toBe(500);
    expect(serverDashSetSpeed(G)).toBe(500);
    expect(SERVER_DASH_SPEED_FALLBACK).toBe(500);
  });

  it("resolve applies invis before fear, then floor", () => {
    const bare = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: {},
      G,
    });
    const stealthed = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: {},
      G,
      assumeInvis: true,
    });
    expect(stealthed.speed ?? 0).toBeLessThan(bare.speed ?? 0);
    expect(stealthed.speed).toBe(Math.round(Math.max(5, applyServerInvisSpeed(bare.speed ?? 0))));
  });

  it("resolve applies dash absolute speed after invis", () => {
    const dashed = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      assumeDash: true,
    });
    expect(dashed.speed).toBe(500);

    const invisThenDash = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      assumeInvis: true,
      assumeDash: true,
    });
    // Dash overwrites invis (server order: invis then dash).
    expect(invisThenDash.speed).toBe(500);
  });

  it("hardshell still wins after dash (server stand/hardshell after fear)", () => {
    const shelled = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      assumeDash: true,
      playerConditions: ["hardshell"],
    });
    expect(shelled.speed).toBe(10);
  });
});
