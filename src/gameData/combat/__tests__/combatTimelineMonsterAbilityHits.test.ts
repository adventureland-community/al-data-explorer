import { readFileSync } from "fs";
import { join } from "path";

import {
  buildTimelineMonsterAbilityHitSchedules,
  processDueTimelineMonsterAbilityHits,
} from "../combatTimelineMonsterAbilityHits";
import { createTimelineAuraBook } from "../combatTimelineEvents";
import { monsterToCombatEntityFromG } from "../index";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { estimateTotalDps } from "../estimateTotalDps";

describe("combatTimelineMonsterAbilityHits", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("schedules zap hits from G monster abilities", () => {
    const zapper = G.monsters.zapper0;
    const monster = monsterToCombatEntityFromG(G, zapper);
    const rows = buildTimelineMonsterAbilityHitSchedules(G, zapper.abilities, monster, player);
    expect(rows.some((r) => r.key === "mability:zap")).toBe(true);
    expect(rows.some((r) => r.key === "mability:degen")).toBe(false);
    const zap = rows.find((r) => r.key === "mability:zap");
    expect(zap?.damage).toBeGreaterThan(0);
    expect(zap?.cooldownMs).toBe(1000);
  });

  it("phases first ability hit like server spawn cooldown * random", () => {
    const zapper = G.monsters.zapper0;
    const monster = monsterToCombatEntityFromG(G, zapper);
    const rows = buildTimelineMonsterAbilityHitSchedules(
      G,
      zapper.abilities,
      monster,
      player,
      () => 0.25,
    );
    const zap = rows.find((r) => r.key === "mability:zap");
    expect(zap?.nextAt).toBe(250);
  });

  it("drains player HP and logs cast markers on due ability hits", () => {
    const zapper = G.monsters.zapper0;
    const monster = monsterToCombatEntityFromG(G, zapper);
    const schedules = buildTimelineMonsterAbilityHitSchedules(G, zapper.abilities, monster, player);
    const zap = schedules.find((r) => r.key === "mability:zap");
    expect(zap).toBeDefined();
    const tick = baseTimelineTickState({
      playerHpMax: 50_000,
      playerHpRemaining: 50_000,
      timelinePlayerHpMax: 50_000,
      timelineAuras: createTimelineAuraBook(),
      timelineEvents: [],
    });
    processDueTimelineMonsterAbilityHits(0, tick, { monsterAbilityHitSchedules: schedules }, G);
    expect(tick.playerHpRemaining).toBe(50_000 - (zap?.damage ?? 0));
    expect(tick.timelineEvents.some((e) => e.key === "mability:zap")).toBe(true);
  });

  it("event Timeline player HP drops from monster ability hits", () => {
    const zapper = monsterToCombatEntityFromG(G, G.monsters.zapper0);
    const withAbilities = estimateTotalDps(player, zapper, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 4_000,
      monsterAbilities: G.monsters.zapper0.abilities,
      targetMonsterKey: "zapper0",
      monsterAttackFrequency: 0,
      rng: () => 0.5,
    });
    const without = estimateTotalDps(player, zapper, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 4_000,
      monsterAttackFrequency: 0,
      rng: () => 0.5,
    });
    const endWith =
      withAbilities.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples.slice(-1)[0]
        ?.value ?? 0;
    const endWithout =
      without.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples.slice(-1)[0]
        ?.value ?? 0;
    expect(endWith).toBeLessThan(endWithout);
    expect(withAbilities.timelineLog?.casts.some((c) => c.key === "mability:zap")).toBe(true);
  });

  it("applies player burned DoT from multi_burn ability hits", () => {
    const mage = G.monsters.xmagefi;
    const monster = monsterToCombatEntityFromG(G, mage);
    const schedules = buildTimelineMonsterAbilityHitSchedules(G, mage.abilities, monster, player);
    const burnHit = schedules.find((r) => r.key === "mability:multi_burn");
    expect(burnHit?.conditionKey).toBe("burned");
    const tick = baseTimelineTickState({
      playerHpMax: 200_000,
      playerHpRemaining: 200_000,
      timelinePlayerHpMax: 200_000,
      timelineAuras: createTimelineAuraBook(),
      timelineEvents: [],
      playerBurns: [],
    });
    processDueTimelineMonsterAbilityHits(0, tick, { monsterAbilityHitSchedules: schedules }, G, {
      rng: () => 0,
      playerTarget: player,
    });
    expect(tick.playerBurns.length).toBeGreaterThan(0);
    expect(tick.playerBurns[0]?.intensity).toBeGreaterThan(0);
  });
});
