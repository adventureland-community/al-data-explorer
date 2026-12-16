import { estimateIncomingDps } from "../estimateIncomingDps";
import {
  createMonsterIncomingDebuffEventSim,
  createNoopMonsterIncomingDebuffEventSim,
} from "../monsterIncomingDebuffEventSim";
import { createPlayerIncomingEventSim } from "../playerIncomingEventSim";
import { simulateIncomingAutoAttackTimeline } from "../simulateIncomingAutoTimeline";
import {
  combatTestMonsterEntityPlain,
  loadCombatTestG,
  tankyPlayer as withTankyHp,
} from "../testing/combatTestFixtures";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";

describe("simulateIncomingAutoAttackTimeline recordTimeline", () => {
  it("records auto casts and Hero HP drain", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 2000,
      hitDamage: 50,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: { playerHp: 200 },
    });

    expect(result.timelineLog).toBeDefined();
    expect(result.timelineLog!.casts.some((c) => c.kind === "auto")).toBe(true);
    const hp = result.timelineLog!.resources.find((r) => r.key === "player_hp");
    expect(hp).toBeDefined();
    expect(hp!.samples[0]?.value).toBe(200);
    const last = hp!.samples[hp!.samples.length - 1];
    expect(last?.value).toBeLessThan(200);
  });

  it("interleaves ability hits and ends the clock on Hero death", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 30_000,
      hitDamage: 40,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 100,
        abilityHits: [{ key: "mability:zap", label: "Zap", damage: 80, intervalMs: 1000 }],
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "mability:zap")).toBe(true);
    expect(result.timelineLog!.durationMs).toBe(30_000);
    const lastHp = result
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0];
    expect(lastHp?.value).toBe(0);
    const deathSample = result
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.find((s) => s.value === 0);
    expect(deathSample?.tMs).toBeLessThan(30_000);
  });

  it("respects spawn-phased nextAt for first monster ability hit", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5_000,
      hitDamage: 0,
      baseFrequency: 0,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 500,
        abilityHits: [
          { key: "mability:zap", label: "Zap", damage: 50, intervalMs: 1000, nextAt: 400 },
        ],
      },
    });
    const zapCasts =
      result.timelineLog?.casts.filter((c) => c.key === "mability:zap").map((c) => c.tMs) ?? [];
    expect(zapCasts[0]).toBe(400);
    expect(zapCasts[1]).toBe(1400);
  });

  it("absorbs Hero HP through mana shield and samples MP", () => {
    const without = simulateIncomingAutoAttackTimeline({
      durationMs: 3000,
      hitDamage: 100,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: { playerHp: 500 },
    });
    const withShield = simulateIncomingAutoAttackTimeline({
      durationMs: 3000,
      hitDamage: 100,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 500,
        mshield: { playerMp: 800, playerLevel: 80 },
      },
    });

    const hpWithout = without
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    const hpWith = withShield
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    expect(hpWith).toBeGreaterThan(hpWithout);
    expect(withShield.timelineLog!.resources.some((r) => r.key === "mp")).toBe(true);
    expect(withShield.timelineLog!.auras.some((a) => a.key === "mshield")).toBe(true);
    const mpLast = withShield
      .timelineLog!.resources.find((r) => r.key === "mp")!
      .samples.slice(-1)[0]!.value;
    expect(mpLast).toBeLessThan(800);
    expect(withShield.timelineMetrics!.hpAbsorbedTotal).toBeGreaterThan(0);
    expect(withShield.timelineMetrics!.hpDamageTotal).toBeLessThan(
      without.timelineMetrics!.hpDamageTotal,
    );
  });

  it("restores Hero HP from heal casts and lifesteal", () => {
    const bare = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 80,
      baseFrequency: 1,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: { playerHp: 400 },
    });
    const sustained = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 80,
      baseFrequency: 1,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: {
        playerHp: 400,
        heals: [{ key: "selfheal", label: "Heal", damage: 200, intervalMs: 2000 }],
        lifestealPerHit: 20,
      },
    });

    const hpBare = bare
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    const hpSustained = sustained
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    expect(hpSustained).toBeGreaterThan(hpBare);
    expect(sustained.timelineLog!.casts.some((c) => c.key === "selfheal")).toBe(true);
    expect(sustained.timelineLog!.casts.find((c) => c.key === "selfheal")!.damage).toBe(200);
  });

  it("applies reflection/dreturn self-damage on player hits", () => {
    const safe = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 100,
      recordTimeline: { playerHp: 500 },
    });
    const risky = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 100,
      recordTimeline: {
        playerHp: 500,
        playerHitSelfDamage: [
          { key: "reflection", label: "Reflect risk", damage: 40 },
          { key: "dreturn", label: "Dreturn risk", damage: 30 },
        ],
      },
    });

    const hpSafe = safe
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    const hpRisky = risky
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    expect(hpRisky).toBeLessThan(hpSafe);
    expect(risky.timelineLog!.casts.some((c) => c.key === "reflection")).toBe(true);
    expect(risky.timelineLog!.casts.some((c) => c.key === "dreturn")).toBe(true);
  });

  it("drains Gold resource on goldsteal autos", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 3000,
      hitDamage: 40,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 500,
        goldsteal: { startingGold: 100, perAuto: 6.5, label: "Goldsteal" },
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "goldsteal")).toBe(true);
    const gold = result.timelineLog!.resources.find((r) => r.key === "gold");
    expect(gold).toBeDefined();
    expect(gold!.samples[0]?.value).toBe(100);
    expect(gold!.samples[gold!.samples.length - 1]?.value).toBeLessThan(100);
  });

  it("ticks player burned DoTs from ability hits", () => {
    const G = loadCombatTestG();
    const withoutBurn = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 10,
      baseFrequency: 0.25,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 2000,
        abilityHits: [
          { key: "mability:multi_burn", label: "Fireball", damage: 100, intervalMs: 2000 },
        ],
      },
    });
    const withBurn = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 10,
      baseFrequency: 0.25,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 2000,
        abilityHits: [
          {
            key: "mability:multi_burn",
            label: "Fireball",
            damage: 100,
            intervalMs: 2000,
            conditionKey: "burned",
          },
        ],
        burnContext: {
          G,
          player: { firesistance: 0, hp: 2000 },
          rng: () => 0,
        },
      },
    });

    const hpWithout = withoutBurn
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    const hpWith = withBurn
      .timelineLog!.resources.find((r) => r.key === "player_hp")!
      .samples.slice(-1)[0]!.value;
    expect(hpWith).toBeLessThan(hpWithout);
    expect(withBurn.timelineLog!.auras.some((a) => a.key === "burned")).toBe(true);
    expect(withBurn.timelineMetrics!.hpDamageTotal).toBeGreaterThan(
      withoutBurn.timelineMetrics!.hpDamageTotal,
    );
  });

  it("paints non-burn ability conditions with G duration windows", () => {
    const G = loadCombatTestG();
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 10,
      baseFrequency: 0.2,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 2000,
        abilityHits: [
          {
            key: "mability:deepfreeze",
            label: "Deepfreeze",
            damage: 50,
            intervalMs: 4000,
            conditionKey: "frozen",
            conditionDurationMs: 3200,
          },
        ],
        burnContext: { G, player: { hp: 2000 }, rng: () => 0 },
      },
    });

    const frozen = result.timelineLog!.auras.find((a) => a.key === "frozen");
    expect(frozen).toBeDefined();
    expect(frozen!.windows[0]?.endMs - frozen!.windows[0]?.startMs).toBe(3200);
  });

  it("records ability Timeline when monster auto frequency is zero", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 3000,
      hitDamage: 0,
      baseFrequency: 0,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 500,
        abilityHits: [{ key: "mability:zap", label: "Zap", damage: 80, intervalMs: 1000 }],
      },
    });

    expect(result.timelineLog).toBeDefined();
    expect(result.timelineLog!.casts.some((c) => c.key === "mability:zap")).toBe(true);
    expect(
      result.timelineLog!.resources.find((r) => r.key === "player_hp")!.samples.slice(-1)[0]!.value,
    ).toBeLessThan(500);
  });

  it("paints poisoned aura from poisonous monster autos", () => {
    const G = loadCombatTestG();
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
    });
    expect(playerIncomingSim).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 20,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 0,
      recordTimeline: { playerHp: 2000 },
    });

    const poisoned = result.timelineLog!.auras.find((a) => a.key === "poisoned");
    expect(poisoned).toBeDefined();
    expect(poisoned!.windows.length).toBeGreaterThan(0);
    expect(poisoned!.windows[0]!.endMs).toBeGreaterThan(poisoned!.windows[0]!.startMs);
  });

  it("shortens poisonous aura duration with player pnresistance", () => {
    const G = loadCombatTestG();
    const poisonDuration = G.conditions.poisoned?.duration ?? 5000;
    const plain = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
      player: { pnresistance: 0 },
    });
    const resisted = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
      player: { pnresistance: 50 },
      rng: () => 0.01,
    });
    expect(plain).not.toBeNull();
    expect(resisted).not.toBeNull();

    const plainLog = simulateIncomingAutoAttackTimeline({
      durationMs: 12_000,
      hitDamage: 20,
      baseFrequency: 0.05,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: plain!,
      playerHitDamage: 0,
      recordTimeline: { playerHp: 2000 },
    });
    const resistLog = simulateIncomingAutoAttackTimeline({
      durationMs: 12_000,
      hitDamage: 20,
      baseFrequency: 0.05,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: resisted!,
      playerHitDamage: 0,
      recordTimeline: { playerHp: 2000 },
    });

    const plainAura = plainLog.timelineLog!.auras.find((a) => a.key === "poisoned");
    const resistAura = resistLog.timelineLog!.auras.find((a) => a.key === "poisoned");
    expect(plainAura).toBeDefined();
    expect(resistAura).toBeDefined();
    const plainSpan = plainAura!.windows[0]!.endMs - plainAura!.windows[0]!.startMs;
    const resistSpan = resistAura!.windows[0]!.endMs - resistAura!.windows[0]!.startMs;
    expect(plainSpan).toBeCloseTo(poisonDuration, 0);
    expect(resistSpan).toBeCloseTo(poisonDuration * 0.5, 0);
    expect(resistSpan).toBeLessThan(plainSpan);
  });

  it("paints poisoned and cursed auras from putrid proc hits", () => {
    const G = loadCombatTestG();
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "gpurplepro",
      monsterAbilities: G.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
    });
    expect(playerIncomingSim).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 10,
      baseFrequency: 0.25,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: { playerHp: 5000 },
    });

    expect(result.timelineLog!.auras.some((a) => a.key === "poisoned")).toBe(true);
    expect(result.timelineLog!.auras.some((a) => a.key === "cursed")).toBe(true);
  });

  it("ticks burned DoT from monster a.burn on landed autos", () => {
    const G = loadCombatTestG();
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 100,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      rng: () => 0,
      recordTimeline: {
        playerHp: 5000,
        burnContext: {
          G,
          player: { hp: 5000, firesistance: 0 },
          rng: () => 0,
          onHitBurn: { chancePercent: 100 },
        },
      },
    });

    expect(result.timelineLog!.auras.some((a) => a.key === "burned")).toBe(true);
    expect(result.timelineMetrics!.hpDamageTotal).toBeGreaterThan(100 * 5);
  });

  it("paints stunned aura from warpstomp monster ability casts", () => {
    const G = loadCombatTestG();
    const purple = combatTestMonsterEntityPlain(G, "gpurplepro");
    const warpstomp = G.monsters.gpurplepro.abilities?.warpstomp as MonsterAbilityDef | undefined;
    expect(warpstomp).toBeDefined();
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "gpurplepro",
      monsterAbilities: { warpstomp: warpstomp! },
      monster: purple,
      player: { hp: 8000, armor: 50, damage_type: "physical" },
    });
    expect(playerIncomingSim).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 10000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 100,
      recordTimeline: { playerHp: 8000 },
    });

    const stunned = result.timelineLog!.auras.find((a) => a.key === "stunned");
    expect(stunned).toBeDefined();
    expect(stunned!.windows.length).toBeGreaterThan(0);
    expect(result.timelineLog!.casts.some((c) => c.key === "mability:warpstomp")).toBe(true);
  });

  it("resists warpstomp stun with full phresistance", () => {
    const G = loadCombatTestG();
    const purple = combatTestMonsterEntityPlain(G, "gpurplepro");
    const warpstomp = G.monsters.gpurplepro.abilities?.warpstomp as MonsterAbilityDef | undefined;
    expect(warpstomp).toBeDefined();
    const resisted = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "gpurplepro",
      monsterAbilities: { warpstomp: warpstomp! },
      monster: purple,
      player: { hp: 8000, armor: 50, damage_type: "physical", phresistance: 100 },
      rng: () => 0,
    });
    expect(resisted).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 10000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: resisted!,
      playerHitDamage: 100,
      rng: () => 0,
      recordTimeline: { playerHp: 8000 },
    });

    expect(result.timelineLog!.auras.some((a) => a.key === "stunned")).toBe(false);
    expect(result.timelineLog!.casts.some((c) => c.key === "mability:warpstomp")).toBe(false);
  });

  it("fieldgen dampening skips warpstomp casts on Incoming Timeline", () => {
    const G = loadCombatTestG();
    const purple = combatTestMonsterEntityPlain(G, "gpurplepro");
    const warpstomp = G.monsters.gpurplepro.abilities?.warpstomp as MonsterAbilityDef | undefined;
    expect(warpstomp).toBeDefined();
    const dampened = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "gpurplepro",
      monsterAbilities: { warpstomp: warpstomp! },
      monster: purple,
      player: { hp: 8000, armor: 50, damage_type: "physical" },
      assumeFieldgenDampening: true,
    });
    expect(dampened).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 10000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: dampened!,
      playerHitDamage: 100,
      recordTimeline: { playerHp: 8000 },
    });

    expect(result.timelineLog!.auras.some((a) => a.key === "stunned")).toBe(false);
    expect(result.timelineLog!.casts.some((c) => c.key === "mability:warpstomp")).toBe(false);
  });

  it("casts discrete MP potions on Mana Shield fights", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 9000,
      hitDamage: 80,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 2000,
        mpPotions: [{ key: "potion:mpot0", label: "MP Potion", damage: 200, intervalMs: 4000 }],
        mshield: {
          playerMp: 400,
          playerLevel: 80,
          mpRegenPerSec: 0,
          label: "Mana Shield",
        },
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "potion:mpot0")).toBe(true);
    const mp = result.timelineLog!.resources.find((r) => r.key === "mp");
    expect(mp).toBeDefined();
    expect(Math.max(...mp!.samples.map((s) => s.value))).toBeGreaterThan(0);
  });

  it("halves HP potion restores while event-poisoned", () => {
    const G = loadCombatTestG();
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
    });
    expect(playerIncomingSim).not.toBeNull();
    const potionsm = G.conditions.poisoned?.potionsm ?? 0.5;

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 10,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 0,
      recordTimeline: {
        playerHp: 500,
        hpPotions: [{ key: "potion:hpot0", label: "HP Potion", damage: 200, intervalMs: 4000 }],
        burnContext: { G, player: { hp: 500 } },
      },
    });

    const pot = result.timelineLog!.casts.find((c) => c.key === "potion:hpot0");
    expect(pot).toBeDefined();
    expect(pot!.damage).toBe(Math.round(200 * potionsm));
  });

  it("slows player hit cadence while event-poisoned (G frequencym)", () => {
    const G = loadCombatTestG();
    const freqm = G.conditions.poisoned?.frequencym ?? 0.9;
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
    });
    expect(playerIncomingSim).not.toBeNull();

    const hitMarker = {
      playerHitSelfDamage: [{ key: "probe", label: "Hit probe", damage: 1 }],
    };

    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 10000,
      hitDamage: 5,
      baseFrequency: 0.2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: {
        playerHp: 5000,
        ...hitMarker,
        burnContext: { G, player: { hp: 5000 } },
      },
    });
    const poisoned = simulateIncomingAutoAttackTimeline({
      durationMs: 10000,
      hitDamage: 5,
      baseFrequency: 1,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: {
        playerHp: 5000,
        ...hitMarker,
        burnContext: { G, player: { hp: 5000 } },
      },
    });

    const plainHits = plain.timelineLog!.casts.filter((c) => c.key === "probe").length;
    const poisonedHits = poisoned.timelineLog!.casts.filter((c) => c.key === "probe").length;
    expect(plainHits).toBeGreaterThan(0);
    expect(poisonedHits).toBeLessThan(plainHits);
    expect(poisonedHits / plainHits).toBeGreaterThan(freqm * 0.85);
    expect(poisonedHits / plainHits).toBeLessThan(0.98);
  });

  it("emits lifesteal cast markers on player hits", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 3000,
      hitDamage: 10,
      baseFrequency: 0.5,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: {
        playerHp: 200,
        lifestealPerHit: 25,
      },
    });

    const steals = result.timelineLog!.casts.filter((c) => c.key === "lifesteal");
    expect(steals.length).toBeGreaterThan(0);
    expect(steals[0]!.damage).toBe(25);
  });

  it("restores MP from manasteal on Mana Shield fights", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 4000,
      hitDamage: 200,
      baseFrequency: 2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 80,
      recordTimeline: {
        playerHp: 3000,
        manastealPerHit: 40,
        mshield: {
          // Must exceed MSHIELD_MP_RESERVE_SERVER (200) so autos drain MP and manasteal has room.
          playerMp: 500,
          playerLevel: 80,
          mpRegenPerSec: 0,
          label: "Mana Shield",
        },
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "manasteal")).toBe(true);
    const mp = result.timelineLog!.resources.find((r) => r.key === "mp")!;
    expect(mp.samples.some((s) => s.value < 500)).toBe(true);
  });

  it("slows player hits while frozen from monster ability", () => {
    const G = loadCombatTestG();
    const frozenFreq = G.conditions.frozen?.frequencym ?? 0.3;
    const purple = combatTestMonsterEntityPlain(G, "gpurplepro");
    // Use a short-cd frozen schedule via warpstomp-shaped ability with frozen condition.
    // icegolem multi_freeze is collected as player debuff when it affects incoming.
    const ice = combatTestMonsterEntityPlain(G, "icegolem");
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "icegolem",
      monsterAbilities: G.monsters.icegolem.abilities as Record<string, MonsterAbilityDef>,
      monster: ice ?? purple,
      player: { hp: 20000, armor: 50, damage_type: "physical" },
    });
    expect(playerIncomingSim).not.toBeNull();

    const hitMarker = {
      playerHitSelfDamage: [{ key: "probe", label: "Hit probe", damage: 1 }],
    };
    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 12000,
      hitDamage: 5,
      baseFrequency: 0.2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: { playerHp: 20000, ...hitMarker },
    });
    const frozen = simulateIncomingAutoAttackTimeline({
      durationMs: 12000,
      hitDamage: 5,
      baseFrequency: 0.2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: { playerHp: 20000, ...hitMarker },
    });

    const plainHits = plain.timelineLog!.casts.filter((c) => c.key === "probe").length;
    const frozenHits = frozen.timelineLog!.casts.filter((c) => c.key === "probe").length;
    expect(plainHits).toBeGreaterThan(0);
    expect(frozenHits).toBeLessThan(plainHits);
    // multi_freeze uptime is partial; require a clear slow vs full rate.
    expect(frozenHits / plainHits).toBeLessThan(0.95);
    expect(frozenHits / plainHits).toBeGreaterThan(frozenFreq * 0.5);
  });

  it("paints tangled cast and aura from ent mtangle", () => {
    const G = loadCombatTestG();
    const ent = combatTestMonsterEntityPlain(G, "ent");
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "ent",
      monsterAbilities: { mtangle: G.monsters.ent.abilities?.mtangle as MonsterAbilityDef },
      monster: ent!,
      player: { hp: 20000, armor: 50, damage_type: "physical" },
    });
    expect(playerIncomingSim).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 8000,
      hitDamage: 10,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: { playerHp: 20000 },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "mability:mtangle")).toBe(true);
    expect(result.timelineLog!.auras.some((a) => a.key === "tangled")).toBe(true);
  });

  it("paints stoned cast/aura and blocks player hits from oneeye stone", () => {
    const G = loadCombatTestG();
    const oneeye = combatTestMonsterEntityPlain(G, "oneeye");
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "oneeye",
      monsterAbilities: { stone: G.monsters.oneeye.abilities?.stone as MonsterAbilityDef },
      monster: oneeye!,
      player: { hp: 20000, armor: 50, damage_type: "physical" },
    });
    expect(playerIncomingSim).not.toBeNull();

    const hitMarker = {
      playerHitSelfDamage: [{ key: "probe", label: "Hit probe", damage: 1 }],
    };
    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 20000,
      hitDamage: 5,
      baseFrequency: 0.25,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      recordTimeline: { playerHp: 20000, ...hitMarker },
    });
    const stoned = simulateIncomingAutoAttackTimeline({
      durationMs: 20000,
      hitDamage: 5,
      baseFrequency: 0.25,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: { playerHp: 20000, ...hitMarker },
    });

    expect(stoned.timelineLog!.casts.some((c) => c.key === "mability:stone")).toBe(true);
    expect(stoned.timelineLog!.auras.some((a) => a.key === "stoned")).toBe(true);
    const plainHits = plain.timelineLog!.casts.filter((c) => c.key === "probe").length;
    const stonedHits = stoned.timelineLog!.casts.filter((c) => c.key === "probe").length;
    expect(plainHits).toBeGreaterThan(0);
    expect(stonedHits).toBeLessThan(plainHits);
  });

  it("paints deepfreezed aura and deepfreeze ability casts from xmagefz", () => {
    const G = loadCombatTestG();
    const mage = combatTestMonsterEntityPlain(G, "xmagefz");
    const abilities = G.monsters.xmagefz.abilities as Record<string, MonsterAbilityDef>;
    const playerIncomingSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "xmagefz",
      monsterAbilities: abilities,
      monster: mage!,
      player: { hp: 50000, armor: 50, resistance: 50, damage_type: "physical" },
    });
    expect(playerIncomingSim).not.toBeNull();

    const abilityHits = [
      {
        key: "mability:deepfreeze",
        label: "Deepfreeze",
        damage: 200,
        intervalMs: 6000,
        conditionKey: "deepfreezed",
        conditionDurationMs: G.conditions.deepfreezed?.duration ?? 12000,
      },
    ];

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 12000,
      hitDamage: 20,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerIncomingSim: playerIncomingSim!,
      playerHitDamage: 50,
      recordTimeline: {
        playerHp: 50000,
        abilityHits,
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "mability:deepfreeze")).toBe(true);
    expect(result.timelineLog!.auras.some((a) => a.key === "deepfreezed")).toBe(true);
  });

  it("revives Hero to max HP on lethal hit with secondchance", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 100,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      rng: () => 0,
      recordTimeline: {
        playerHp: 80,
        secondChance: { attr0: 100, label: "Second Chance" },
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "secondchance")).toBe(true);
    const hp = result.timelineLog!.resources.find((r) => r.key === "player_hp")!;
    expect(hp.samples.some((s) => s.value === 0)).toBe(true);
    expect(hp.samples[hp.samples.length - 1]!.value).toBe(hp.max);
    expect(result.timelineMetrics!.deathAtMs).toBeNull();
  });

  it("dies on lethal hit when secondchance roll fails", () => {
    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 5000,
      hitDamage: 100,
      baseFrequency: 1,
      playerHitFrequency: 0,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 0,
      rng: () => 0.99,
      recordTimeline: {
        playerHp: 80,
        secondChance: { attr0: 10, label: "Second Chance" },
      },
    });

    expect(result.timelineLog!.casts.some((c) => c.key === "secondchance")).toBe(false);
    expect(result.timelineMetrics!.deathAtMs).not.toBeNull();
    expect(result.timelineMetrics!.deathAtMs).toBeLessThan(5000);
  });

  it("paints event-accurate poisoned target aura from gear poison procs", () => {
    const G = loadCombatTestG();
    const poisonDuration = G.conditions.poisoned?.duration ?? 5000;
    const debuffSim = createMonsterIncomingDebuffEventSim(G, {
      playerAbilities: { poison: { key: "poison", attr0: 100, unlimited: false } },
      rng: () => 0,
    });
    expect(debuffSim).not.toBeNull();

    const result = simulateIncomingAutoAttackTimeline({
      durationMs: 12_000,
      hitDamage: 10,
      baseFrequency: 0.5,
      playerHitFrequency: 0.1,
      debuffSim: debuffSim!,
      playerHitDamage: 50,
      targetHp: 100_000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });

    const poisoned = result.timelineLog!.auras.find(
      (a) => a.side === "target" && a.key === "poisoned",
    );
    expect(poisoned).toBeDefined();
    expect(poisoned!.windows.length).toBeGreaterThan(0);
    const window = poisoned!.windows[0]!;
    expect(window.endMs - window.startMs).toBeCloseTo(poisonDuration, 0);
    expect(window.endMs).toBeLessThan(12_000);
  });

  it("paints warp_on_hit cast and chase aura on surviving player hits", () => {
    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 6000,
      hitDamage: 40,
      baseFrequency: 2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });
    const warped = simulateIncomingAutoAttackTimeline({
      durationMs: 6000,
      hitDamage: 40,
      baseFrequency: 2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      warpOnHitChance: 1,
      warpRepositionMs: 2000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });

    expect(warped.timelineLog!.casts.some((c) => c.key === "mability:warp_on_hit")).toBe(true);
    const aura = warped.timelineLog!.auras.find(
      (a) => a.side === "target" && a.key === "warp_on_hit",
    );
    expect(aura).toBeDefined();
    expect(aura!.windows.length).toBeGreaterThan(0);
    expect(aura!.windows[0]!.endMs - aura!.windows[0]!.startMs).toBeGreaterThanOrEqual(2000);
    expect(
      warped.timelineLog!.casts.filter((c) => c.key === "mability:warp_on_hit").length,
    ).toBeGreaterThan(1);
    expect(warped.attackCount).toBeLessThan(plain.attackCount);
  });

  it("paints escapist cast and chase aura on every player hit", () => {
    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 6000,
      hitDamage: 40,
      baseFrequency: 2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });
    const escaped = simulateIncomingAutoAttackTimeline({
      durationMs: 6000,
      hitDamage: 40,
      baseFrequency: 2,
      playerHitFrequency: 2,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      escapistActive: true,
      warpRepositionMs: 2000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });

    expect(escaped.timelineLog!.casts.some((c) => c.key === "monster:escapist")).toBe(true);
    const aura = escaped.timelineLog!.auras.find(
      (a) => a.side === "target" && a.key === "escapist",
    );
    expect(aura).toBeDefined();
    expect(aura!.windows[0]!.endMs - aura!.windows[0]!.startMs).toBeGreaterThanOrEqual(2000);
    expect(escaped.attackCount).toBeLessThan(plain.attackCount);
  });

  it("procs sugarrush aura and speeds player hits on Incoming Timeline", () => {
    const plain = simulateIncomingAutoAttackTimeline({
      durationMs: 10_000,
      hitDamage: 10,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      rng: () => 0,
      recordTimeline: { playerHp: 5000 },
    });
    const rushed = simulateIncomingAutoAttackTimeline({
      durationMs: 10_000,
      hitDamage: 10,
      baseFrequency: 0.5,
      playerHitFrequency: 1,
      debuffSim: createNoopMonsterIncomingDebuffEventSim(),
      playerHitDamage: 50,
      targetHp: 100_000,
      rng: () => 0,
      recordTimeline: {
        playerHp: 5000,
        sugarrush: {
          attr0: 100,
          durationMs: 10_000,
          frequencyBonus: 2.4,
          label: "Sugar Rush",
        },
      },
    });

    expect(rushed.timelineLog!.casts.some((c) => c.key === "sugarrush")).toBe(true);
    const aura = rushed.timelineLog!.auras.find(
      (a) => a.side === "player" && a.key === "sugarrush",
    );
    expect(aura).toBeDefined();
    expect(aura!.windows[0]!.endMs - aura!.windows[0]!.startMs).toBeGreaterThanOrEqual(10_000);
    const rushedProcs = rushed.timelineLog!.casts.filter((c) => c.key === "sugarrush").length;
    expect(rushedProcs).toBeGreaterThan(1);
    // Plain has no player-side cast markers; rushed floods sugarrush casts from accelerated hits.
    expect(plain.timelineLog!.casts.filter((c) => c.key === "sugarrush")).toHaveLength(0);
  });
});

describe("estimateIncomingDps timelineLog", () => {
  it("attaches a timelineLog in event mode", () => {
    const G = loadCombatTestG();
    const player = withTankyHp({
      attack: 100,
      frequency: 1,
      damage_type: "physical" as const,
      armor: 50,
      resistance: 50,
      hp: 800,
    });
    const monster = combatTestMonsterEntityPlain(G, "goo") ?? {
      hp: 5000,
      attack: 80,
      frequency: 1,
      damage_type: "physical" as const,
      armor: 0,
      resistance: 0,
    };

    const bd = estimateIncomingDps(monster, player, {
      G,
      mode: "event",
      playerHitFrequency: 1,
      classKey: "warrior",
      playerLevel: 80,
      durationMs: 5000,
      rng: () => 0.5,
    });

    expect(bd.timelineLog).toBeDefined();
    expect(bd.timelineLog!.casts.length).toBeGreaterThan(0);
    expect(bd.timelineLog!.resources.some((r) => r.key === "player_hp")).toBe(true);
  });
});
