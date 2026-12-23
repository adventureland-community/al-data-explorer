import {
  estimateTotalDps,
  matrixItemAtLevel,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("sugarrushWeaponSwap in Event Sim", () => {
  const G = loadCombatTestG();
  const warrior = combatTestClass(G, "warrior");
  const ent = monsterToCombatEntityFromG(G, G.monsters.ent);

  it("swaps to higher-DPS mainhand while Sugar Rush is active and logs weapon_swap aura", () => {
    const makeRng = () => {
      // Trigger sugarrush on early hit, then neutral rolls so both runs share the same 10s window.
      let i = 0;
      return () => {
        i += 1;
        return i <= 6 ? 0.001 : 0.5;
      };
    };

    const procGear = { mainhand: matrixItemAtLevel("candycanesword", 0) };
    const swapGear = { mainhand: matrixItemAtLevel("fireblade", 9) };

    const procStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: procGear,
      G,
    });
    const swapStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: swapGear,
      G,
    });

    const base = estimateTotalDps(procStats, ent, G, procGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      durationMs: 60_000,
      assumePlayerInvincible: true,
      useSkillRotation: false,
      rng: makeRng(),
    });

    const swapped = estimateTotalDps(procStats, ent, G, procGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      durationMs: 60_000,
      assumePlayerInvincible: true,
      useSkillRotation: false,
      rng: makeRng(),
      sugarrushWeaponSwap: {
        source: swapStats,
        gear: swapGear,
        label: "Fireblade +9",
        swapDelayMs: 100,
      },
    });

    expect(swapped.totalDps).toBeGreaterThan(base.totalDps * 1.15);
    const swapAura = swapped.timelineLog?.auras.find((a) => a.key === "weapon_swap");
    const sugarAura = swapped.timelineLog?.auras.find((a) => a.key === "sugarrush");
    expect(sugarAura).toBeDefined();
    expect(swapAura).toBeDefined();
    expect(swapAura!.windows.length).toBeGreaterThan(0);
    expect(swapAura!.windows[0]!.startMs).toBeGreaterThanOrEqual(
      sugarAura!.windows[0]!.startMs + 100,
    );
  });
});
