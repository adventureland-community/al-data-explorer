import { readFileSync } from "fs";
import { join } from "path";
import {
  BEE_QUEEN_EXPECTED_HEALER_MINIONS,
  estimateTotalDps,
  mergeMonsterAbilities,
  monsterPheromoneAllyHealPerSecond,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  SERVER_CONDITION_DEFS,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("bee_pheromones_heal", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("server override has heal/interval for pheromone heal", () => {
    expect(SERVER_CONDITION_DEFS.bee_pheromones_heal.heal).toBe(350);
    expect(SERVER_CONDITION_DEFS.bee_pheromones_heal.interval).toBe(3000);
    expect(SERVER_CONDITION_DEFS.bee_pheromones_heal.heal_type).toBe("bee_queen");
  });

  it("ally heal HPS is heal/interval × expected healers", () => {
    const abilities = mergeMonsterAbilities("bee_queen", undefined);
    const result = monsterPheromoneAllyHealPerSecond("bee_queen", abilities);
    const expected = (350 / 3) * BEE_QUEEN_EXPECTED_HEALER_MINIONS;
    expect(result.perSecond).toBeCloseTo(expected, 5);
    expect(result.lines.some((l) => l.key === "monster:bee_pheromones_heal")).toBe(true);
  });

  it("extends bee_queen TTK vs zero-heal baseline", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const queen = monsterToCombatEntity({
      ...G.monsters.goo,
      hp: 500_000,
      attack: 100,
      frequency: 1,
      damage_type: "physical",
    });
    const abilities = mergeMonsterAbilities("bee_queen", undefined);
    const withHeal = estimateTotalDps(stats, queen, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "bee_queen",
      monsterAbilities: abilities,
    });
    const without = estimateTotalDps(stats, queen, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "goo",
      monsterAbilities: abilities,
    });
    expect(withHeal.monsterHealPerSecond).toBeGreaterThan(0);
    expect(withHeal.sustainLines?.some((l) => l.key === "monster:bee_pheromones_heal")).toBe(true);
    expect(withHeal.secondsToKill).not.toBeNull();
    expect(without.secondsToKill).not.toBeNull();
    expect(withHeal.secondsToKill!).toBeGreaterThan(without.secondsToKill!);
  });
});
