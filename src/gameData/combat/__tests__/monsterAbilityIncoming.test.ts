import { readFileSync } from "fs";
import { join } from "path";

import { estimateMonsterAbilityIncoming } from "../monsterAbilityIncoming";
import { mergeMonsterAbilities } from "../serverCombatOverrides";
import {
  estimateIncomingDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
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
});
