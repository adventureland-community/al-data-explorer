import {
  processDueTimelineIncomingAutos,
  timelineIncomingAutoHitDamage,
  timelineIncomingAutoSwing,
} from "../combatTimelineIncomingAutos";
import { playerReflectionReturnDps } from "../outgoingPlayerReflection";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import type { CombatEntity } from "../types";

describe("combatTimelineIncomingAutos", () => {
  it("resolves expected monster→player hit damage", () => {
    const monster: CombatEntity = {
      attack: 1000,
      frequency: 1,
      damage_type: "physical",
    };
    const player = { armor: 0, evasion: 0, hp: 5000 };
    const dmg = timelineIncomingAutoHitDamage(monster, player);
    expect(dmg).toBeGreaterThan(0);
  });

  it("returns 0 when monster cannot swing", () => {
    expect(
      timelineIncomingAutoHitDamage({ attack: 0, frequency: 2, damage_type: "physical" }, {}),
    ).toBe(0);
    expect(
      timelineIncomingAutoHitDamage({ attack: 100, frequency: 0, damage_type: "physical" }, {}),
    ).toBe(0);
  });

  it("zeroes damage vs invincible player", () => {
    const dmg = timelineIncomingAutoHitDamage(
      { attack: 1000, frequency: 1, damage_type: "physical" },
      { invincible: true, armor: 0 },
    );
    expect(dmg).toBe(0);
  });

  it("credits expected reflection return vs magical monsters", () => {
    const monster: CombatEntity = {
      attack: 1000,
      frequency: 1,
      damage_type: "magical",
      resistance: 0,
    };
    const swing = timelineIncomingAutoSwing(monster, {
      armor: 0,
      resistance: 0,
      reflection: 30,
      rpiercing: 0,
    });
    expect(swing.playerDamage).toBeGreaterThan(0);
    expect(swing.returnDamage).toBeGreaterThan(0);
    // Expected return is chance-weighted; below full reflect hit.
    expect(swing.returnDamage).toBeLessThan(
      playerReflectionReturnDps({ reflection: 30, rpiercing: 0 }, monster)!.hitDamage,
    );
  });

  it("credits dreturn return vs melee physical monsters", () => {
    const monster: CombatEntity = {
      attack: 500,
      frequency: 1,
      damage_type: "physical",
      range: 40,
    };
    const swing = timelineIncomingAutoSwing(monster, {
      armor: 0,
      dreturn: 20,
    });
    expect(swing.returnDamage).toBe(Math.ceil((500 * 20) / 100));
  });

  it("drains player HP and target HP on due monster autos", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 1000,
      timelinePlayerHpMax: 1000,
      remainingHp: 5000,
    });
    const next = processDueTimelineIncomingAutos(1000, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 100,
      monsterAutoReturnDamage: 50,
      monsterAutoReturnKey: "dreturn_return",
      monsterAutoReturnLabel: "Damage return",
      nextMonsterAutoAt: 0,
    });
    expect(tick.playerHpRemaining).toBe(800);
    expect(tick.remainingHp).toBe(4900);
    expect(tick.abilityTotals.dreturn_return).toBe(100);
    expect(tick.timelineEvents.some((e) => e.key === "dreturn_return")).toBe(true);
    expect(next).toBe(2000);
  });

  it("procs monster a.burn into playerBurns on landed autos", () => {
    const G = loadCombatTestG();
    const tick = baseTimelineTickState({
      playerHpMax: 10_000,
      playerHpRemaining: 10_000,
      timelinePlayerHpMax: 10_000,
      remainingHp: 5000,
    });
    processDueTimelineIncomingAutos(0, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 200,
      monsterAutoReturnDamage: 0,
      nextMonsterAutoAt: 0,
      onHitBurn: {
        G,
        player: { armor: 0, resistance: 0, hp: 10_000 },
        chancePercent: 100,
        unlimited: true,
        rng: () => 0,
      },
    });
    expect(tick.playerBurns.length).toBeGreaterThan(0);
    expect(tick.playerBurns[0]?.intensity).toBeGreaterThan(0);
    expect(tick.timelineAuras.open.burned?.side).toBe("player");
  });

  it("skips a.burn when proc roll fails", () => {
    const G = loadCombatTestG();
    const tick = baseTimelineTickState({
      playerHpMax: 10_000,
      playerHpRemaining: 10_000,
      timelinePlayerHpMax: 10_000,
      remainingHp: 5000,
    });
    processDueTimelineIncomingAutos(0, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 200,
      monsterAutoReturnDamage: 0,
      nextMonsterAutoAt: 0,
      onHitBurn: {
        G,
        player: { armor: 0, resistance: 0, hp: 10_000 },
        chancePercent: 10,
        unlimited: true,
        rng: () => 0.5,
      },
    });
    expect(tick.playerBurns).toStrictEqual([]);
  });

  it("heals target HP from monster lifesteal on autos", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 1000,
      timelinePlayerHpMax: 1000,
      remainingHp: 4000,
      timelineTargetHpMax: 5000,
    });
    const totals = { monsterHealTotal: 0 };
    processDueTimelineIncomingAutos(
      0,
      tick,
      {
        monsterAutoFreq: 1,
        monsterAutoHitDamage: 100,
        monsterAutoReturnDamage: 0,
        monsterLifesteal: 50,
        nextMonsterAutoAt: 0,
      },
      totals,
      5000,
    );
    // ceil(min(100, 1000) * 50 / 100) = 50
    expect(tick.remainingHp).toBe(4050);
    expect(totals.monsterHealTotal).toBe(50);
    expect(tick.abilityTotals["monster:lifesteal"]).toBe(50);
    expect(tick.playerHpRemaining).toBe(900);
  });

  it("caps lifesteal heal by remaining player HP before the hit", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 30,
      timelinePlayerHpMax: 1000,
      remainingHp: 100,
      timelineTargetHpMax: 5000,
    });
    const totals = { monsterHealTotal: 0 };
    processDueTimelineIncomingAutos(
      0,
      tick,
      {
        monsterAutoFreq: 1,
        monsterAutoHitDamage: 100,
        monsterAutoReturnDamage: 0,
        monsterLifesteal: 100,
        nextMonsterAutoAt: 0,
      },
      totals,
      5000,
    );
    // ceil(min(100, 30) * 100 / 100) = 30
    expect(totals.monsterHealTotal).toBe(30);
    expect(tick.remainingHp).toBe(130);
  });

  it("scales player damage by live monster outputMultiplier", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 1000,
      timelinePlayerHpMax: 1000,
    });
    processDueTimelineIncomingAutos(0, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 100,
      monsterAutoReturnDamage: 0,
      nextMonsterAutoAt: 0,
      monsterAttackMultAt: () => ({
        frequencyMultiplier: 1,
        outputMultiplier: 0.8,
        blocksAttacks: false,
      }),
    });
    expect(tick.playerHpRemaining).toBe(920);
  });

  it("skips damage while blocksAttacks and slows cadence via frequencyMultiplier", () => {
    const tick = baseTimelineTickState({
      playerHpMax: 1000,
      playerHpRemaining: 1000,
      timelinePlayerHpMax: 1000,
    });
    const next = processDueTimelineIncomingAutos(0, tick, {
      monsterAutoFreq: 1,
      monsterAutoHitDamage: 100,
      monsterAutoReturnDamage: 0,
      nextMonsterAutoAt: 0,
      monsterAttackMultAt: () => ({
        frequencyMultiplier: 0.3,
        outputMultiplier: 1,
        blocksAttacks: true,
      }),
    });
    expect(tick.playerHpRemaining).toBe(1000);
    expect(next).toBeCloseTo(1000 / 0.3, 5);
  });
});
