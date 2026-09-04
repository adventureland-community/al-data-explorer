import { estimateTotalDps, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import { averageChargeBuffFrequencyBonus, createChargeBuffEventSim } from "../chargeBuffEventSim";
import { collectGearAbilities } from "../estimateAbilityDps";

describe("charge buff event sim", () => {
  const G = loadCombatTestG();
  const mage = { className: "mage", ...G.classes.mage };
  const gear = { gloves: matrixItemAtLevel("powerglove", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: mage,
    level: 80,
    gear,
    G,
  });
  const ent = {
    attack: 120,
    frequency: 1,
    damage_type: "physical" as const,
    armor: 50,
    hp: 1_000_000,
  };

  it("tracks discrete power buff windows", () => {
    const abilities = collectGearAbilities(gear, G, "mage");
    const sim = createChargeBuffEventSim(G, abilities);
    expect(sim).not.toBeNull();
    expect(sim!.frequencyBonusAt(0)).toBeGreaterThan(0);
    sim!.tick(5000);
    const lines = sim!.buffLines(G);
    expect(lines.some((l) => l.key === "power" && l.detail.includes("event sim"))).toBe(true);
  });

  it("averageChargeBuffFrequencyBonus time-weights partial uptime", () => {
    const sim = {
      tick: () => {},
      frequencyBonusAt: (t: number) => (t < 2000 ? 3.6 : 0),
    };
    expect(averageChargeBuffFrequencyBonus(sim, 4000, 50)).toBeCloseTo(1.8, 5);
  });

  it("event sim matches formulation DPS with assumeChargeBuffs", () => {
    const simMs = 60_000;
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: true,
      durationMs: simMs,
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: true,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    expect(
      event.abilityLines?.some((l) => l.key === "power" && l.detail?.includes("event sim")),
    ).toBe(true);
    expect(event.totalDps / formulation.totalDps).toBeCloseTo(1, 0);
  });

  it("event power line uses measured avg freq bonus, not always-on peak", () => {
    const simMs = 3000;
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: true,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const powerLine = event.abilityLines?.find((l) => l.key === "power");
    expect(powerLine?.detail).toMatch(/avg freq bonus/);
    const abilities = collectGearAbilities(gear, G, "mage");
    const sim = createChargeBuffEventSim(G, abilities)!;
    const measured = averageChargeBuffFrequencyBonus(sim, simMs, 50);
    const hits = event.simIterations ?? 0;
    const seconds = simMs / 1000;
    const buffDisplayHit =
      hits > 0 ? ((event.autoAttackDps ?? 0) * seconds) / hits : event.hitDamage;
    expect(powerLine?.dps).toBeCloseTo(buffDisplayHit * measured, 0);
  });

  it("schedules ~4–8 autos/s with charge buff APS (apply_stats ÷100)", () => {
    const simMs = 10_000;
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: true,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const bare = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      assumeChargeBuffs: false,
      mode: "event",
      durationMs: simMs,
      rng: () => 0.5,
    });
    const hitsPerSec = (event.simIterations ?? 0) / (simMs / 1000);
    const bareHitsPerSec = (bare.simIterations ?? 0) / (simMs / 1000);
    expect(hitsPerSec).toBeLessThan(15);
    expect(hitsPerSec).toBeGreaterThan(bareHitsPerSec + 2);
  });
});
