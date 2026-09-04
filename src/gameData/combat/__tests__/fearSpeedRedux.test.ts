import { readFileSync } from "fs";
import { join } from "path";

import {
  SERVER_FEAR_SPEED_REDUX,
  applyFearSpeedPenalty,
  fearSpeedFlatReduction,
} from "../serverCombatOverrides";
import { fearOverlayDescriptor } from "../combatOverlayDescriptors";
import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("server fear speed redux", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("matches calculate_player_stats sredux table", () => {
    expect([...SERVER_FEAR_SPEED_REDUX]).toStrictEqual([0, 20, 40, 70, 80, 90, 100]);
    expect(fearSpeedFlatReduction(0)).toBe(0);
    expect(fearSpeedFlatReduction(1)).toBe(20);
    expect(fearSpeedFlatReduction(2)).toBe(40);
    expect(fearSpeedFlatReduction(3)).toBe(70);
    expect(fearSpeedFlatReduction(6)).toBe(100);
    expect(fearSpeedFlatReduction(99)).toBe(100);
  });

  it("applies flat reduction then floor/round", () => {
    expect(applyFearSpeedPenalty(57, 1)).toBe(37);
    expect(applyFearSpeedPenalty(30, 2)).toBe(5);
    expect(applyFearSpeedPenalty(10, 6)).toBe(5);
  });

  it("includes speed penalty in fear overlay detail", () => {
    const line = fearOverlayDescriptor({ targetCount: 7, courageBudget: 5, fear: 2 }, 0.4);
    expect(line?.detail).toContain("−40 speed");
    expect(line?.detail).toContain("0.4× attack");
  });

  it("resolveCombatStats applies fear before winterland then floor", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const bare = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    const feared = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      fearStacks: 1,
    });
    expect(feared.speed ?? 0).toBeLessThan(bare.speed ?? 0);
    expect(feared.speed ?? 0).toBeGreaterThanOrEqual(5);
    // Bare is finalized; fear −20 then re-finalize ≈ bare−20 (±1 from prior round).
    expect(feared.speed ?? 0).toBeGreaterThanOrEqual((bare.speed ?? 0) - 21);
    expect(feared.speed ?? 0).toBeLessThanOrEqual((bare.speed ?? 0) - 19);

    const winterFear = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
      mapKey: "winterland",
      fearStacks: 2,
    });
    expect(winterFear.speed ?? 0).toBeLessThan(feared.speed ?? 0);
  });
});
