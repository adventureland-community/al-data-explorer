import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterAbilityDebuffDurationMs,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("warpstomp stunned debuff", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntityFromG(G, G.monsters.ent);

  it("uses G ability stun ms over G.conditions.stunned.duration", () => {
    const def = G.monsters.gpurplepro.abilities.warpstomp;
    expect(monsterAbilityDebuffDurationMs(G, "warpstomp", def, "stunned")).toBe(1000);
  });

  it("warpstomp reduces outgoing DPS via stunned blocked uptime", () => {
    const warpOnly = { warpstomp: G.monsters.gpurplepro.abilities.warpstomp };
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsWarp = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: warpOnly,
    });
    expect(vsWarp.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    // 1000ms stun / 8000ms cd → 87.5% outgoing
    expect(vsWarp.totalDps / vsEnt.totalDps).toBeCloseTo(0.875, 2);
  });

  it("shows stunned on incoming debuffs for gpurplepro", () => {
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const incoming = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
    });
    expect(incoming.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
  });

  it("xmagex warpstomp uses 1500ms stun from G ability def", () => {
    const def = G.monsters.xmagex.abilities.warpstomp;
    expect(monsterAbilityDebuffDurationMs(G, "warpstomp", def, "stunned")).toBe(1500);
    const vsEnt = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsMage = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.xmagex.abilities,
      targetMonsterKey: "xmagex",
    });
    // 1500ms / 4000ms cd → 62.5% outgoing
    expect(vsMage.totalDps / vsEnt.totalDps).toBeCloseTo(0.625, 2);
  });

  it("event sim warpstomp reduces DPS vs gpurplepro", () => {
    const simMs = 60_000;
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      durationMs: simMs,
      monsterAbilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: simMs,
      monsterAbilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
      rng: () => 0.5,
    });
    const vsEntEvent = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    expect(event.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
    const formulationRatio = formulation.totalDps / vsEntEvent.totalDps;
    const eventRatio = event.totalDps / vsEntEvent.totalDps;
    expect(eventRatio).toBeGreaterThan(formulationRatio * 0.85);
    expect(event.totalDps).toBeLessThan(vsEntEvent.totalDps);
  });
});
