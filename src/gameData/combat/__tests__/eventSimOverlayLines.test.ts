import { readFileSync } from "fs";
import { join } from "path";

import { mergeEventAbilityLines } from "../eventSimOverlayLines";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("eventSimOverlayLines", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);
  const goo = monsterToCombatEntity(data.monsters.goo);

  function uniqueKeys(lines: { key: string }[] | undefined): string[] {
    return (lines ?? []).map((line) => line.key);
  }

  it("mergeEventAbilityLines keeps base keys and suffixes overlay collisions", () => {
    const merged = mergeEventAbilityLines(
      [{ key: "skill:mfrenzy", label: "Mage frenzy", dps: 42, detail: "rolled" }],
      [
        { key: "skill:mfrenzy", label: "Mage frenzy", dps: 99, detail: "overlay" },
        { key: "combo", label: "Mobbing combo", dps: 0, detail: "info" },
      ],
    );
    expect(merged.map((l) => l.key)).toStrictEqual([
      "skill:mfrenzy",
      "skill:mfrenzy:overlay",
      "combo",
    ]);
    expect(merged[0].dps).toBe(42);
    expect(merged[1].dps).toBe(99);
  });

  it("event sim ability line keys are unique for rogue overlays", () => {
    const rogue = { className: "rogue", ...G.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      mode: "event",
      durationMs: 30_000,
      playerLevel: 80,
      mainhandWtype: "dagger",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    });
    const keys = uniqueKeys(event.abilityLines);
    expect(new Set(keys).size).toBe(keys.length);
    const invis = event.abilityLines?.find((l) => l.key === "skill:invis");
    const stack = event.abilityLines?.find((l) => l.key === "stack");
    expect(invis?.dps).toBe(0);
    expect(stack?.dps).toBe(0);
    expect(invis?.detail).toMatch(/DPS in totals/);
  });

  it("event sim ability line keys are unique for paladin purifier kill-buff", () => {
    const paladin = { className: "paladin", ...G.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: paladin,
      level: 80,
      gear,
      G,
    });
    const event = estimateTotalDps(stats, goo, G, gear, {
      classKey: "paladin",
      useSkillRotation: true,
      mode: "event",
      durationMs: 60_000,
      playerLevel: 80,
      mainhandWtype: "mace",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.01,
    });
    const keys = uniqueKeys(event.abilityLines);
    expect(new Set(keys).size).toBe(keys.length);
    const killbuff = event.abilityLines?.filter((l) => l.key.startsWith("killbuff:purifier"));
    expect(killbuff?.length).toBeGreaterThan(0);
    for (const line of killbuff ?? []) {
      expect(line.dps).toBe(0);
    }
  });
});
