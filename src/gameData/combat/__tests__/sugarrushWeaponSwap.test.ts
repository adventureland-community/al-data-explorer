import {
  estimateTotalDps,
  matrixItemAtLevel,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { combatTestClass, loadCombatTestG } from "../testing/combatTestFixtures";

describe("gearSwapRules in Event Sim", () => {
  const G = loadCombatTestG();
  const warrior = combatTestClass(G, "warrior");
  const ent = monsterToCombatEntityFromG(G, G.monsters.ent);

  it("swaps to higher-DPS mainhand while Sugar Rush is active and logs weapon_swap aura", () => {
    const makeRng = () => {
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
      gearSwapRules: [
        {
          id: "sugar-dps",
          trigger: { kind: "condition_active", condition: "sugarrush" },
          source: swapStats,
          gear: swapGear,
          label: "Fireblade +9",
          swapDelayMs: 100,
        },
      ],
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

  it("cleave in-flight impact swap procs Sugar Rush even when base weapon is an axe", () => {
    const axeGear = { mainhand: matrixItemAtLevel("bataxe", 7) };
    const candyGear = { mainhand: matrixItemAtLevel("candycanesword", 0) };

    const axeStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: axeGear,
      G,
    });
    const candyStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: candyGear,
      G,
    });

    const makeRng = () => {
      let i = 0;
      return () => {
        i += 1;
        return i <= 20 ? 0.001 : 0.5;
      };
    };

    const base = estimateTotalDps(axeStats, ent, G, axeGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      playerMp: 2000,
      playerAttackMpCost: axeStats.mp_cost,
      mainhandWtype: "axe",
      durationMs: 30_000,
      assumePlayerInvincible: true,
      useSkillRotation: true,
      splashTargetCount: 5,
      rng: makeRng(),
    });

    const cleaveSwapped = estimateTotalDps(axeStats, ent, G, axeGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      playerMp: 2000,
      playerAttackMpCost: axeStats.mp_cost,
      mainhandWtype: "axe",
      durationMs: 30_000,
      assumePlayerInvincible: true,
      useSkillRotation: true,
      splashTargetCount: 5,
      rng: makeRng(),
      gearSwapRules: [
        {
          id: "cleave-sugar",
          trigger: { kind: "projectile_impact", scope: "cleave" },
          source: candyStats,
          gear: candyGear,
          label: "Candy Cane Sword +0",
        },
      ],
    });

    expect(base.timelineLog?.auras.find((a) => a.key === "sugarrush")).toBeUndefined();
    expect(cleaveSwapped.timelineLog?.auras.find((a) => a.key === "sugarrush")).toBeDefined();
    expect(cleaveSwapped.totalDps).toBeGreaterThan(base.totalDps);
  });

  it("in-flight impact swap applies swapped apiercing at complete_attack against armored targets", () => {
    const baseGear = { mainhand: matrixItemAtLevel("blade", 7) };
    const baseStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: baseGear,
      G,
    });
    const pierceStats = { ...baseStats, apiercing: (baseStats.apiercing ?? 0) + 400 };
    const armoredTarget = { ...ent, armor: 500 };

    const base = estimateTotalDps(baseStats, armoredTarget, G, baseGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      durationMs: 30_000,
      assumePlayerInvincible: true,
      useSkillRotation: false,
      rng: () => 0.5,
    });

    const pierced = estimateTotalDps(baseStats, armoredTarget, G, baseGear, {
      mode: "event",
      classKey: "warrior",
      playerLevel: 80,
      durationMs: 30_000,
      assumePlayerInvincible: true,
      useSkillRotation: false,
      rng: () => 0.5,
      gearSwapRules: [
        {
          id: "pierce-impact",
          trigger: { kind: "projectile_impact", scope: "all" },
          source: pierceStats,
          gear: baseGear,
          label: "Pierce Set",
        },
      ],
    });

    expect(pierced.totalDps).toBeGreaterThan(base.totalDps * 1.1);
  });
});
