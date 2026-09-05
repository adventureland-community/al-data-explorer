import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateIncomingDps,
  estimateTotalDps,
  monsterToCombatEntityFromG,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";
import {
  collectMonsterOnHitPlayerConditionKeys,
  monsterAppliesPoisonOnAttack,
  applyPutridOnProcHit,
  createPutridOnHitState,
  putridOutgoingMultipliersAt,
} from "../monsterOnHitPlayerDebuffs";
import { createPutridEventSim } from "../putridEventSim";
import { effectivePotionRestore, potionDefByKey } from "../potionsAndElixirs";
import { proccingPlayerHitFrequency, proccingSkillLineHitFrequency } from "../hitModifiers";
import { mergeMonsterAbilities } from "../serverCombatOverrides";

describe("monster on-hit player debuffs (putrid)", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("server override applies putrid conditions for gpurplepro", () => {
    const keys = collectMonsterOnHitPlayerConditionKeys(
      mergeMonsterAbilities("gpurplepro", G.monsters.gpurplepro.abilities),
    );
    expect(keys).toStrictEqual(["poisoned", "cursed"]);
  });

  it("reduces outgoing DPS vs gpurplepro from poisoned + cursed on-hit", () => {
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const baseline = estimateTotalDps(stats, purple, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      targetMonsterKey: "ent",
      monsterAbilities: G.monsters.gpurplepro.abilities,
    });
    const vsPurple = estimateTotalDps(stats, purple, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      monsterAbilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
    });
    expect(vsPurple.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(vsPurple.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(vsPurple.totalDps).toBeLessThan(baseline.totalDps);
    expect(vsPurple.totalDps / baseline.totalDps).toBeLessThan(0.92);
  });

  it("increases incoming DPS vs gpurplepro from cursed incdmgamp on-hit", () => {
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const hitFreq = stats.frequency ?? 0;
    const plain = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities,
      playerHitFrequency: hitFreq,
      targetMonsterKey: "gpurplepro",
    });
    const noOnHit = estimateIncomingDps(purple, stats, {
      G,
      abilities: G.monsters.gpurplepro.abilities,
      playerHitFrequency: 0,
      targetMonsterKey: "gpurplepro",
    });
    expect(plain.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    expect(plain.totalDps).toBeGreaterThan(noOnHit.totalDps * 1.1);
  });

  it("server always applies poisoned + cursed when putrid exists (ignores G flags)", () => {
    const keys = collectMonsterOnHitPlayerConditionKeys({
      putrid: { poison: true, curse: false },
    });
    expect(keys).toStrictEqual(["poisoned", "cursed"]);
  });

  it("putrid formulation counts proccing skill hits but not burst", () => {
    const autoFreq = 2;
    const quickstabCd = G.skills.quickstab.cooldown ?? 0;
    const lines = [
      { key: "skill:quickstab", dps: 100 },
      { key: "skill:burst", dps: 50 },
    ];
    expect(proccingSkillLineHitFrequency(G, lines)).toBeCloseTo(1000 / quickstabCd, 5);
    const burstOnly = [{ key: "skill:burst", dps: 50 }];
    expect(proccingSkillLineHitFrequency(G, burstOnly)).toBe(0);
    expect(proccingPlayerHitFrequency(G, autoFreq, lines)).toBeCloseTo(
      autoFreq + 1000 / quickstabCd,
      5,
    );
  });

  it("applyPutridOnProcHit refreshes poisoned and cursed windows", () => {
    const state = createPutridOnHitState("gpurplepro", G.monsters.gpurplepro.abilities);
    expect(state).not.toBeNull();
    applyPutridOnProcHit(G, state!, 1000, undefined, undefined, () => 0);
    const poisonedDur = G.conditions.poisoned.duration ?? 5000;
    expect(state!.poisonedUntil).toBe(1000 + poisonedDur);
    expect(putridOutgoingMultipliersAt(G, state, 1500).frequencyMultiplier).toBeLessThan(1);
    expect(putridOutgoingMultipliersAt(G, state, 1500).attackMultiplier).toBeLessThan(1);
    expect(putridOutgoingMultipliersAt(G, state, 20_000).frequencyMultiplier).toBe(1);
  });

  it("applyPutridOnProcHit skips poisoned when pnresistance blocks the land roll", () => {
    const state = createPutridOnHitState("gpurplepro", G.monsters.gpurplepro.abilities);
    expect(state).not.toBeNull();
    applyPutridOnProcHit(G, state!, 1000, undefined, { pnresistance: 100 }, () => 0);
    expect(state!.poisonedUntil).toBe(0);
    expect(state!.cursedUntil).toBeGreaterThan(1000);
  });

  it("applyPutridOnProcHit shortens poisoned by pnresistance duration scale", () => {
    const state = createPutridOnHitState("gpurplepro", G.monsters.gpurplepro.abilities);
    expect(state).not.toBeNull();
    const poisonedDur = G.conditions.poisoned.duration ?? 5000;
    applyPutridOnProcHit(G, state!, 0, undefined, { pnresistance: 50 }, () => 0);
    expect(state!.poisonedUntil).toBe(poisonedDur * 0.5);
  });

  it("event sim applies putrid debuffs vs gpurplepro", () => {
    const purple = {
      ...monsterToCombatEntityFromG(G, G.monsters.gpurplepro),
      // Isolate putrid on player hits — monster autos would rip the warrior first.
      attack: 0,
      frequency: 0,
    };
    const vsPurple = estimateTotalDps(stats, purple, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: false,
      mode: "event",
      durationMs: 30_000,
      monsterAbilities: G.monsters.gpurplepro.abilities,
      targetMonsterKey: "gpurplepro",
      rng: () => 0,
    });
    expect(vsPurple.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(vsPurple.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    const baseline = estimateTotalDps(stats, purple, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      useSkillRotation: false,
      mode: "event",
      durationMs: 30_000,
      targetMonsterKey: "ent",
      monsterAbilities: G.monsters.gpurplepro.abilities,
      rng: () => 0,
    });
    expect(vsPurple.totalDps).toBeLessThan(baseline.totalDps);
  });

  it("event Outgoing amplifies monster→player HP drain while putrid cursed", () => {
    expect(G.conditions.cursed.incdmgamp).toBe(20);
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.gpurplepro),
      attack: 400,
      frequency: 1,
      damage_type: "physical" as const,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "warrior" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 10_000,
      useSkillRotation: false,
      monsterAttackFrequency: 1,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    };
    const withPutrid = estimateTotalDps(stats, bruiser, G, gear, {
      ...opts,
      targetMonsterKey: "gpurplepro",
      monsterAbilities: G.monsters.gpurplepro.abilities,
    });
    const without = estimateTotalDps(stats, bruiser, G, gear, {
      ...opts,
      targetMonsterKey: "goo",
      monsterAbilities: {},
    });
    expect(withPutrid.debuffLines?.some((l) => l.key === "cursed")).toBe(true);
    const hpAt = (bd: typeof withPutrid, tMs: number) => {
      const samples = bd.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples ?? [];
      let best = samples[0];
      for (const s of samples) {
        if (s.tMs <= tMs) best = s;
      }
      return best?.value ?? 0;
    };
    expect(hpAt(withPutrid, 8000)).toBeLessThan(hpAt(without, 8000));
  });

  it("event Outgoing applies curse_aura incdmgamp on monster→player hits", () => {
    expect(G.conditions.cursed.incdmgamp).toBe(20);
    const a8 = {
      ...monsterToCombatEntityFromG(G, G.monsters.a8),
      attack: 400,
      frequency: 1,
      damage_type: "magical" as const,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "warrior" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 6_000,
      useSkillRotation: false,
      monsterAttackFrequency: 1,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      rng: () => 0.5,
    };
    const withAura = estimateTotalDps(stats, a8, G, gear, {
      ...opts,
      targetMonsterKey: "a8",
      monsterAbilities: G.monsters.a8.abilities,
    });
    const without = estimateTotalDps(stats, a8, G, gear, {
      ...opts,
      targetMonsterKey: "goo",
      monsterAbilities: {},
    });
    expect(withAura.timelineLog?.auras.some((a) => a.key === "cursed")).toBe(true);
    const hpAt = (bd: typeof withAura, tMs: number) => {
      const samples = bd.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples ?? [];
      let best = samples[0];
      for (const s of samples) {
        if (s.tMs <= tMs) best = s;
      }
      return best?.value ?? 0;
    };
    expect(hpAt(withAura, 5000)).toBeLessThan(hpAt(without, 5000));
  });

  it("putrid isPoisonedAt halves potion restores via potionsm", () => {
    expect(G.conditions.poisoned.potionsm).toBe(0.5);
    const putrid = createPutridEventSim(
      G,
      "gpurplepro",
      G.monsters.gpurplepro.abilities,
      undefined,
      () => 0,
    );
    expect(putrid).not.toBeNull();
    putrid!.onProcHit(0, true);
    expect(putrid!.isPoisonedAt(100)).toBe(true);
    const def = potionDefByKey(G, "hp");
    expect(def).not.toBeNull();
    expect(effectivePotionRestore(def!, G, putrid!.isPoisonedAt(100))).toBe(
      Math.round(def!.restore * 0.5),
    );
    expect(effectivePotionRestore(def!, G, putrid!.isPoisonedAt(1_000_000))).toBe(def!.restore);
  });
});

describe("monster poisonous attack → player poisoned", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });

  it("reads G.monsters.*.poisonous for known keys", () => {
    expect(monsterAppliesPoisonOnAttack(G, "pppompom")).toBe(true);
    expect(monsterAppliesPoisonOnAttack(G, "bscorpion")).toBe(true);
    expect(monsterAppliesPoisonOnAttack(G, "ent")).toBe(false);
  });

  it("reduces outgoing DPS vs pppompom (no abilities) from poisoned frequencym", () => {
    const pomp = monsterToCombatEntityFromG(G, G.monsters.pppompom);
    const plain = estimateTotalDps(stats, pomp, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
    });
    const vsPomp = estimateTotalDps(stats, pomp, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      targetMonsterKey: "pppompom",
    });
    expect(vsPomp.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(vsPomp.debuffLines?.find((l) => l.key === "poisoned")?.detail).toMatch(
      /poisonous monster attacks/,
    );
    // Near-100% poisoned uptime → G.conditions.poisoned.frequencym 0.9
    expect(vsPomp.totalDps).toBeLessThan(plain.totalDps * 0.95);
    expect(vsPomp.totalDps).toBeGreaterThan(plain.totalDps * 0.85);
  });

  it("marks incoming sustain poisoned vs bscorpion from monster attack frequency", () => {
    const scorpio = monsterToCombatEntityFromG(G, G.monsters.bscorpion);
    const withPoison = estimateIncomingDps(scorpio, stats, {
      G,
      abilities: G.monsters.bscorpion.abilities,
      targetMonsterKey: "bscorpion",
      playerHitFrequency: 0,
    });
    expect(withPoison.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(withPoison.debuffLines?.find((l) => l.key === "poisoned")?.detail).toMatch(
      /poisonous monster attacks/,
    );
  });

  it("event sim poisonous attacks match formulation DPS ratio vs pppompom", () => {
    const simMs = 60_000;
    const pompFreq = G.monsters.pppompom.frequency ?? 1;
    const pomp = {
      ...monsterToCombatEntityFromG(G, G.monsters.pppompom),
      // Keep hero alive so poisonous windows (not rip) drive the DPS ratio.
      attack: 0,
      frequency: 0,
    };
    const baseOpts = {
      classKey: "warrior" as const,
      playerLevel: 80,
      durationMs: simMs,
      // Preserve poisonous tick cadence without lethal autos.
      monsterAttackFrequency: pompFreq,
    };
    const plainFormulation = estimateTotalDps(stats, pomp, G, gear, baseOpts);
    const formulation = estimateTotalDps(stats, pomp, G, gear, {
      ...baseOpts,
      targetMonsterKey: "pppompom",
    });
    const plainEvent = estimateTotalDps(stats, pomp, G, gear, {
      ...baseOpts,
      mode: "event",
      rng: () => 0,
    });
    const event = estimateTotalDps(stats, pomp, G, gear, {
      ...baseOpts,
      mode: "event",
      targetMonsterKey: "pppompom",
      rng: () => 0,
    });
    expect(event.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
    expect(event.debuffLines?.find((l) => l.key === "poisoned")?.detail).toMatch(
      /poisonous monster attacks/,
    );
    expect(formulation.totalDps).toBeLessThan(plainFormulation.totalDps * 0.95);
    expect(event.totalDps / plainEvent.totalDps).toBeCloseTo(
      formulation.totalDps / plainFormulation.totalDps,
      1,
    );
  });
});
