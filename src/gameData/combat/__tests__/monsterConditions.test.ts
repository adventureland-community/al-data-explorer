import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateHitDamage,
  estimateTotalDps,
  monsterToCombatEntity,
  monsterToCombatEntityFromG,
  monsterSpawnConditionLines,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("monster spawn conditions", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("dragold fullguardx from G.monsters.s applies avoidance to target entity", () => {
    const { dragold } = G.monsters;
    const plain = monsterToCombatEntity(dragold);
    const guarded = monsterToCombatEntityFromG(G, dragold);
    expect(guarded.avoidance).toBeGreaterThan(plain.avoidance ?? 0);
    const plainHit = estimateHitDamage(stats, plain);
    const guardedHit = estimateHitDamage(stats, guarded);
    expect(guardedHit.damage).toBeLessThan(plainHit.damage * 0.1);
  });

  it("monsterSpawnConditionLines lists G condition for spawn buffs", () => {
    const lines = monsterSpawnConditionLines(G, G.monsters.dragold);
    expect(lines.some((l) => l.key === "fullguardx")).toBe(true);
  });

  it("reduces total DPS vs dragold compared to same stats without spawn conditions", () => {
    const { dragold } = G.monsters;
    const plainStats = { ...dragold, s: undefined };
    const plainEnt = monsterToCombatEntity(plainStats);
    const guarded = monsterToCombatEntityFromG(G, dragold);
    const vsPlain = estimateTotalDps(stats, plainEnt, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsGuarded = estimateTotalDps(stats, guarded, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    expect(vsGuarded.totalDps).toBeLessThan(vsPlain.totalDps * 0.1);
  });
});
