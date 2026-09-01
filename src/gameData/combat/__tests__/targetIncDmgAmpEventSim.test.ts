import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("target incdmgamp event sim", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const priest = { className: "priest", ...G.classes.priest };
  const ent = monsterToCombatEntityFromG(G, G.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("wand", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: priest,
    level: 80,
    gear,
    G,
  });

  it("event sim priest curse matches formulation DPS ratio", () => {
    const simMs = 60_000;
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: true,
      mainhandWtype: "wand",
      durationMs: simMs,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: true,
      mainhandWtype: "wand",
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const vsEntFormulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: true,
      mainhandWtype: "wand",
      durationMs: simMs,
    });
    const vsEntEvent = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      useSkillRotation: true,
      mainhandWtype: "wand",
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    expect(formulation.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(event.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(event.totalDps / vsEntEvent.totalDps).toBeCloseTo(
      formulation.totalDps / vsEntFormulation.totalDps,
      1,
    );
  });

  it("assumeMarked boosts event sim DPS without rotation", () => {
    const marked = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      assumeMarked: true,
      mode: "event",
      durationMs: 30_000,
      rng: () => 0.5,
    });
    const plain = estimateTotalDps(stats, ent, G, gear, {
      classKey: "priest",
      playerLevel: 80,
      assumeMarked: false,
      mode: "event",
      durationMs: 30_000,
      rng: () => 0.5,
    });
    expect(marked.totalDps).toBeGreaterThan(plain.totalDps * 1.05);
    expect(marked.debuffLines?.some((l) => l.key === "marked")).toBe(true);
  });
});
