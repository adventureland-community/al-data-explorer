import { SERVER_FIELDGEN_DAMPENED_MS, SERVER_DEGEN_DAMAGE } from "../serverCombatOverrides";
import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("serverCombatOverrides fieldgen dampened", () => {
  const G = loadCombatTestG();

  it("uses 2000ms pulse matching server fieldgen0 hardcode (not G.dampened 300)", () => {
    expect(SERVER_FIELDGEN_DAMPENED_MS).toBe(2000);
    expect(G.conditions.dampened.duration).toBe(300);
    expect(SERVER_FIELDGEN_DAMPENED_MS).toBeGreaterThan(G.conditions.dampened.duration!);
    expect(SERVER_DEGEN_DAMAGE).toBe(60);
  });

  it("event Timeline paints dampened on the target when fieldgen dampening is assumed", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const tinyp = monsterToCombatEntity(G.monsters.tinyp);
    const bd = estimateTotalDps(stats, tinyp, G, gear, {
      classKey: "warrior",
      mode: "event",
      durationMs: 8_000,
      targetMonsterKey: "tinyp",
      assumeFieldgenDampening: true,
      playerLevel: 80,
      rng: () => 0.5,
    });
    const damp = bd.timelineLog?.auras.find((a) => a.key === "dampened");
    expect(damp?.side).toBe("target");
    expect(damp?.label).toMatch(/2\.0s/);
    expect(damp?.windows.some((w) => w.startMs === 0 && w.endMs >= 8000)).toBe(true);
    expect(bd.debuffLines?.find((l) => l.key === "dampened")?.detail).toMatch(/2\.0s pulse/);
  });
});
