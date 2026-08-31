import { readFileSync } from "fs";
import { join } from "path";

import { estimateMonsterAbilityIncoming, collectSkippedMonsterAbilityEffects, collectEscapistTargetEffects } from "../monsterAbilityIncoming";
import { mergeMonsterAbilities } from "../serverCombatOverrides";
import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
  collectUnsimulatedOnHitEffects,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("monster aura abilities", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("dampening_aura on a7 shows dampened debuff line", () => {
    const lucinda = G.monsters.a7;
    const monster = monsterToCombatEntityFromG(G, lucinda);
    const result = estimateMonsterAbilityIncoming(
      lucinda.abilities,
      G,
      monster,
      player,
    );
    expect(result.debuffLines.some((l) => l.key === "dampened")).toBe(true);
    expect(result.debuffLines.find((l) => l.key === "dampened")?.detail).toMatch(/300 range/);
  });

  it("weakness_aura on bscorpion shows weakness debuff line", () => {
    const scorpion = G.monsters.bscorpion;
    const monster = monsterToCombatEntityFromG(G, scorpion);
    const result = estimateMonsterAbilityIncoming(
      scorpion.abilities,
      G,
      monster,
      player,
    );
    expect(result.debuffLines.some((l) => l.key === "weakness")).toBe(true);
  });

  it("curse_aura on a8 increases incoming damage via player incdmgamp", () => {
    const angel = G.monsters.a8;
    const monster = monsterToCombatEntityFromG(G, angel);
    const withoutAura = estimateIncomingDps(monster, player, {
      G,
      abilities: {},
      playerHitFrequency: player.frequency,
      playerStats: player,
      playerLevel: 80,
    });
    const withAura = estimateIncomingDps(monster, player, {
      G,
      abilities: angel.abilities,
      playerHitFrequency: player.frequency,
      playerStats: player,
      playerLevel: 80,
    });
    expect(withAura.totalDps).toBeGreaterThan(withoutAura.totalDps);
    expect(withAura.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
  });

  it("bee_queen assign_conditions shows pheromone debuff lines via server override", () => {
    const queen = { attack: 100, frequency: 1, damage_type: "physical" as const, hp: 1000 };
    const abilities = mergeMonsterAbilities("bee_queen", undefined);
    const result = estimateMonsterAbilityIncoming(abilities, G, queen, player);
    expect(result.debuffLines.some((l) => l.key === "bee_pheromones_attack")).toBe(true);
    expect(result.debuffLines.some((l) => l.key === "bee_pheromones_heal")).toBe(true);
  });

  it("flags warp_on_hit as unsimulated on outgoing and incoming vs harpy", () => {
    const harpy = monsterToCombatEntityFromG(G, G.monsters.harpy);
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const skipped = collectSkippedMonsterAbilityEffects(G, G.monsters.harpy.abilities);
    expect(skipped.some((e) => e.key === "mability:warp_on_hit")).toBe(true);
    expect(skipped[0]?.reason).toMatch(/uptime|TTK/i);

    const outgoing = estimateTotalDps(stats, harpy, G, gear, {
      classKey: "warrior",
      monsterAbilities: G.monsters.harpy.abilities,
      targetMonsterKey: "harpy",
    });
    expect(outgoing.unsimulatedEffects?.some((e) => e.key === "mability:warp_on_hit")).toBe(true);

    const incoming = estimateIncomingDps(harpy, stats, {
      G,
      abilities: G.monsters.harpy.abilities,
      targetMonsterKey: "harpy",
    });
    expect(incoming.unsimulatedEffects?.some((e) => e.key === "mability:warp_on_hit")).toBe(true);
  });

  it("flags escapist tinyp as unsimulated on outgoing DPS", () => {
    expect(G.monsters.tinyp.escapist).toBe(true);
    const effects = collectEscapistTargetEffects(G, "tinyp");
    expect(effects).toHaveLength(1);
    expect(effects[0]?.key).toBe("monster:tinyp:escapist");
    expect(effects[0]?.reason).toMatch(/fieldgen|dampen/i);

    const tinyp = monsterToCombatEntityFromG(G, G.monsters.tinyp);
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      targetMonsterKey: "tinyp",
    });
    expect(bd.unsimulatedEffects?.some((e) => e.key === "monster:tinyp:escapist")).toBe(true);
    expect(collectEscapistTargetEffects(G, "goo")).toHaveLength(0);
  });

  it("orboftemporal temporalsurge is flagged as spawn hasten, not gear DPS", () => {
    const gear = { orb: matrixItemAtLevel("orboftemporal", 0) };
    const unsim = collectUnsimulatedOnHitEffects(gear, G, "mage", "magical");
    const row = unsim.find((e) => e.key === "ability-temporalsurge" || e.key.includes("temporalsurge"));
    expect(row?.reason).toMatch(/respawn|spawn/i);
  });
});
