import { estimateTotalDps, monsterToCombatEntity, resolveCombatStatsFromLoadout } from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import {
  applyKonamiDamageGate,
  applyKonamiTskinCombatStats,
  effectiveUseSkillRotation,
  konamiBlocksSkills,
  konamiDamageAllowed,
  konamiOverlayLine,
  SERVER_KONAMI_FREQUENCY_BONUS,
  SERVER_KONAMI_RANGE,
} from "../konamiCombat";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("konamiCombat", () => {
  const G = loadCombatTestG();

  it("blocks skills and attack-share when konami skin is active", () => {
    expect(konamiBlocksSkills({ konamiSkin: true })).toBe(true);
    expect(
      effectiveUseSkillRotation({
        konamiSkin: true,
        useSkillRotation: true,
        classKey: "warrior",
      }),
    ).toBe(false);
  });

  it("applyKonamiTskinCombatStats sets range 120 and +0.25 frequency like the server", () => {
    expect(SERVER_KONAMI_RANGE).toBe(120);
    expect(SERVER_KONAMI_FREQUENCY_BONUS).toBe(0.25);
    const stats = { range: 40, frequency: 1.0 };
    applyKonamiTskinCombatStats(stats);
    expect(stats.range).toBe(120);
    expect(stats.frequency).toBeCloseTo(1.25, 5);
  });

  it("resolveCombatStats applies konami tskin range and frequency", () => {
    const warrior = { className: "warrior", ...G.classes.warrior };
    const bare = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
    });
    const konami = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {},
      G,
      assumeKonamiTskin: true,
    });
    expect(konami.range).toBe(SERVER_KONAMI_RANGE);
    expect(konami.frequency ?? 0).toBeCloseTo(
      (bare.frequency ?? 0) + SERVER_KONAMI_FREQUENCY_BONUS,
      5,
    );
  });

  it("allows damage only vs target lock monster type", () => {
    expect(konamiDamageAllowed({ konamiSkin: true, konamiTargetLock: "ent" }, "goo")).toBe(false);
    expect(konamiDamageAllowed({ konamiSkin: true, konamiTargetLock: "ent" }, "ent")).toBe(true);
  });

  it("applyKonamiDamageGate zeros damage when locked", () => {
    expect(applyKonamiDamageGate(120, true)).toBe(0);
    expect(applyKonamiDamageGate(120, false)).toBe(120);
  });
});

describe("konami skin in estimateTotalDps", () => {
  const G = loadCombatTestG();
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const ent = monsterToCombatEntity(G.monsters.ent);
  const goo = monsterToCombatEntity(G.monsters.goo);

  it("zeros DPS vs non-lock target and blocks skill rotation", () => {
    const locked = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      konamiSkin: true,
      konamiTargetLock: "ent",
      targetMonsterKey: "goo",
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(locked.totalDps).toBe(0);
    expect(locked.abilityLines?.some((l) => l.key === "konami")).toBe(true);
    expect(locked.abilityLines?.some((l) => l.key === "skill:cleave")).toBeFalsy();
  });

  it("allows auto DPS vs lock target without skill lines", () => {
    const onLock = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      konamiSkin: true,
      konamiTargetLock: "ent",
      targetMonsterKey: "ent",
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const plain = estimateTotalDps(stats, ent, G, gear, {
      classKey: "warrior",
      useSkillRotation: false,
      targetMonsterKey: "ent",
    });
    expect(onLock.autoAttackDps).toBeCloseTo(plain.autoAttackDps, 5);
    expect(onLock.abilityLines?.some((l) => l.key === "skill:cleave")).toBeFalsy();
    expect(konamiOverlayLine({ konamiSkin: true, konamiTargetLock: "ent" }, "ent")).toBeTruthy();
  });

  it("event sim respects konami lock", () => {
    const event = estimateTotalDps(stats, goo, G, gear, {
      classKey: "warrior",
      useSkillRotation: true,
      konamiSkin: true,
      konamiTargetLock: "ent",
      targetMonsterKey: "goo",
      mode: "event",
      durationMs: 10_000,
      playerLevel: 80,
      mainhandWtype: "axe",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    });
    expect(event.totalDps).toBe(0);
    expect(event.autoAttackDps).toBe(0);
    expect((event.simIterations ?? 0) > 0).toBe(true);
  });
});
