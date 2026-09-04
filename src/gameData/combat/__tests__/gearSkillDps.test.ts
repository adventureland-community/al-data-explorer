import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateSlotGatedSkillDps,
  estimateThrowSkillDps,
  estimateTotalDps,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../index";
import { collectMerchantThrowTimedSkill, merchantThrowDamageDealt } from "../gearSkillDps";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("zapperzap slot skill", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("adds magical DPS when zapper ring is equipped", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = {
      mainhand: matrixItemAtLevel("firestaff", 0),
      ring1: matrixItemAtLevel("zapper", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const withZap = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const withoutRing = estimateTotalDps(
      stats,
      ent,
      G,
      { mainhand: matrixItemAtLevel("firestaff", 0) },
      {
        classKey: "mage",
        useSkillRotation: true,
        playerLevel: 80,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
      },
    );
    expect(withZap.abilityLines?.some((l) => l.key === "skill:zapperzap")).toBe(true);
    expect(withZap.totalDps).toBeGreaterThan(withoutRing.totalDps);
    expect(withZap.unsimulatedEffects?.some((e) => e.key.includes("zapperzap"))).toBeFalsy();
  });

  it("estimateSlotGatedSkillDps requires zapper in a ring slot", () => {
    const withRing = estimateSlotGatedSkillDps(
      ent,
      G,
      { ring1: matrixItemAtLevel("zapper", 0) },
      {
        playerMp: 500,
      },
    );
    const bare = estimateSlotGatedSkillDps(ent, G, {}, { playerMp: 500 });
    expect(withRing.lines.some((l) => l.key === "skill:zapperzap")).toBe(true);
    expect(bare.lines).toHaveLength(0);
  });

  it("estimateSlotGatedSkillDps scales with attacker rpiercing", () => {
    const resistant = { ...ent, resistance: 600 };
    const bare = estimateSlotGatedSkillDps(
      resistant,
      G,
      { ring1: matrixItemAtLevel("zapper", 0) },
      { playerMp: 500, source: { rpiercing: 0, crit: 0 } },
    );
    const pierced = estimateSlotGatedSkillDps(
      resistant,
      G,
      { ring1: matrixItemAtLevel("zapper", 0) },
      { playerMp: 500, source: { rpiercing: 200, crit: 0 } },
    );
    const bareDps = bare.lines.find((l) => l.key === "skill:zapperzap")?.dps ?? 0;
    const piercedDps = pierced.lines.find((l) => l.key === "skill:zapperzap")?.dps ?? 0;
    expect(piercedDps).toBeGreaterThan(bareDps * 1.15);
  });
});

describe("merchant throw", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("deals expected raw DPS from thrown item attack", () => {
    const { dagger } = data.items;
    expect(dagger.attack).toBeGreaterThan(0);
    const result = estimateThrowSkillDps(G, {
      classKey: "merchant",
      playerLevel: 80,
      playerMp: 500,
      throwItem: "dagger",
    });
    const expected = (0.5 * dagger.attack * 15 * 1000) / 400;
    expect(result.skillDps).toBeCloseTo(expected, 5);
    expect(result.lines[0]?.detail).toContain("ignores mitigation");
  });

  it("essenceoffire throw uses G.conditions.eburn sustained tick DPS", () => {
    const { eburn } = data.conditions;
    expect(eburn.damage).toBe(50);
    expect(eburn.interval).toBe(200);
    expect(eburn.duration).toBe(12000);
    const result = estimateThrowSkillDps(G, {
      classKey: "merchant",
      playerLevel: 80,
      playerMp: 500,
      throwItem: "essenceoffire",
    });
    const tickDps = (50 * 1000) / 200;
    expect(result.skillDps).toBeCloseTo(tickDps, 5);
    expect(result.lines[0]?.detail).toMatch(/eburn|Burn/i);
  });

  it("essenceoffire throw deals 0 DPS vs immune targets", () => {
    const result = estimateThrowSkillDps(G, {
      classKey: "merchant",
      playerLevel: 80,
      playerMp: 500,
      throwItem: "essenceoffire",
      targetImmune: true,
    });
    expect(result.skillDps).toBe(0);
    expect(result.lines[0]?.detail).toMatch(/immune/i);
  });

  it("includes throw in merchant total DPS when throwItem is set", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const withThrow = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "dagger",
    });
    expect(withThrow.abilityLines?.some((l) => l.key === "skill:throw")).toBe(true);
  });

  it("event sim rolls merchant throw damage with dagger", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "dagger",
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      mode: "event",
      durationMs: 30_000,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "dagger",
      rng: () => 0.5,
    });
    const formThrow = formulation.abilityLines?.find((l) => l.key === "skill:throw")?.dps ?? 0;
    const eventThrow = event.abilityLines?.find((l) => l.key === "skill:throw")?.dps ?? 0;
    expect(formThrow).toBeGreaterThan(0);
    expect(eventThrow).toBeGreaterThan(0);
    expect(eventThrow / formThrow).toBeCloseTo(1, 1);
  });

  it("event sim applies eburn DoT ticks from essenceoffire throw", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "essenceoffire",
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      mode: "event",
      durationMs: 60_000,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "essenceoffire",
      rng: () => 0.5,
    });
    const formThrow = formulation.abilityLines?.find((l) => l.key === "skill:throw")?.dps ?? 0;
    const eventEburn = event.abilityLines?.find((l) => l.key === "eburn")?.dps ?? 0;
    expect(formThrow).toBeGreaterThan(0);
    expect(eventEburn).toBeGreaterThan(0);
    expect(eventEburn / formThrow).toBeGreaterThan(0.9);
    expect(eventEburn / formThrow).toBeLessThanOrEqual(1.01);
  });

  it("essenceoflife throw heals target and reduces net DPS", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const formulation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "essenceoflife",
    });
    const event = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      mode: "event",
      durationMs: 60_000,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "essenceoflife",
      rng: () => 0.5,
    });
    const throwLine = formulation.abilityLines?.find((l) => l.key === "skill:throw");
    expect(throwLine?.dps).toBeLessThan(0);
    expect(throwLine?.detail).toContain("essenceoflife");
    expect(formulation.monsterHealPerSecond).toBeGreaterThan(0);
    const eventEheal = event.abilityLines?.find((l) => l.key === "eheal");
    expect(eventEheal?.dps).toBeLessThan(0);
    expect(event.monsterHealPerSecond).toBeGreaterThan(0);
    expect(event.totalDps).toBeLessThan(
      estimateTotalDps(stats, ent, G, gear, {
        classKey: "merchant",
        useSkillRotation: true,
        playerLevel: 80,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
        throwItem: "dagger",
      }).totalDps,
    );
  });

  it("merchantThrowDamageDealt caps throw at leaving 1 HP (server max(1, hp - damage))", () => {
    expect(merchantThrowDamageDealt(500, 100)).toBe(99);
    expect(merchantThrowDamageDealt(10, 5)).toBe(4);
    expect(merchantThrowDamageDealt(10, 1)).toBe(0);
    expect(merchantThrowDamageDealt(50, 10, true)).toBe(1);
    expect(merchantThrowDamageDealt(50, 1, true)).toBe(0);
  });

  it("collectMerchantThrowTimedSkill wires capDealtDamage for instant throws", () => {
    const skill = collectMerchantThrowTimedSkill(G, {
      classKey: "merchant",
      playerLevel: 80,
      playerMp: 500,
      throwItem: "dagger",
    });
    expect(skill?.capDealtDamage?.(500, { remainingHp: 5, oneHp: false })).toBe(4);
    expect(skill?.capDealtDamage?.(500, { remainingHp: 5, oneHp: true })).toBe(1);
  });

  it("event sim caps throw damage when target HP is low", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const lowHp = { ...data.monsters.goo, hp: 3, armor: 0, resistance: 0 };
    const event = estimateTotalDps(stats, lowHp, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      mode: "event",
      durationMs: 10_000,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "dagger",
      rng: () => 0.99,
    });
    const throwLine = event.abilityLines?.find((l) => l.key === "skill:throw");
    expect(throwLine).toBeDefined();
    expect(throwLine!.dps).toBeLessThan(
      estimateThrowSkillDps(G, {
        classKey: "merchant",
        playerLevel: 80,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
        throwItem: "dagger",
      }).skillDps,
    );
  });

  it("event sim throw DPS drops once target is left at 1 HP", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 80,
      gear,
      G,
    });
    const lowHp = { ...data.monsters.goo, hp: 2, armor: 0, resistance: 0 };
    const event = estimateTotalDps(stats, lowHp, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      mode: "event",
      durationMs: 10_000,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      throwItem: "dagger",
      rng: () => 0.99,
    });
    const throwLine = event.abilityLines?.find((l) => l.key === "skill:throw");
    expect(throwLine?.dps ?? 0).toBeLessThan(1);
  });
});

describe("class buff coverage", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("mage energize adds frequency buff line", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:energize")).toBe(true);
  });

  it("rogue rspeed adds permanent frequency buff line", () => {
    const rogue = { className: "rogue", ...data.classes.rogue };
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "rogue",
      useSkillRotation: true,
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      mainhandWtype: "dagger",
    });
    expect(bd.abilityLines?.some((l) => l.key === "skill:rspeed")).toBe(true);
  });

  it("merchant mfrenzy merges frequency and output into one ability line", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const frenzyLines = (bd.abilityLines ?? []).filter(
      (l) => l.key === "skill:mfrenzy" || l.key.startsWith("skill:mfrenzy:"),
    );
    expect(frenzyLines.filter((l) => l.key === "skill:mfrenzy")).toHaveLength(1);
    expect(bd.abilityLines?.some((l) => l.key === "skill:mfrenzy:mp_cost")).toBe(true);
    expect(bd.abilityLines?.find((l) => l.key === "skill:mfrenzy")?.detail).toMatch(/frequency/);
    expect(bd.abilityLines?.find((l) => l.key === "skill:mfrenzy")?.detail).toMatch(/output/);
    expect(bd.abilityLines?.find((l) => l.key === "skill:mfrenzy:mp_cost")?.detail).toMatch(
      /-20 attack mp_cost/,
    );
  });

  it("merchant without dartgun has zero auto-attack DPS (server commence_attack)", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const blade = { mainhand: matrixItemAtLevel("blade", 0) };
    const dart = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const bladeStats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear: blade,
      G,
    });
    const dartStats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear: dart,
      G,
    });
    const noDart = estimateTotalDps(bladeStats, ent, G, blade, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: bladeStats.mp,
      playerAttackMpCost: bladeStats.mp_cost,
    });
    const withDart = estimateTotalDps(dartStats, ent, G, dart, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: dartStats.mp,
      playerAttackMpCost: dartStats.mp_cost,
      playerGold: 50_000_000,
    });
    expect(noDart.autoAttackDps).toBe(0);
    expect(noDart.abilityLines?.some((l) => l.key === "merchant")).toBe(true);
    expect(withDart.autoAttackDps).toBeGreaterThan(0);
  });

  it("merchant dartgun gold pool caps auto-attack DPS", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear,
      G,
    });
    const rich = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerGold: 50_000_000,
    });
    const poor = estimateTotalDps(stats, ent, G, gear, {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerGold: 50,
    });
    expect(poor.totalDps).toBeLessThan(rich.totalDps);
    expect(poor.riskLines?.some((l) => l.key === "gold")).toBe(true);
  });

  it("grinch goldsteal drains merchant gold pool and lowers DPS", () => {
    const merchant = { className: "merchant", ...data.classes.merchant };
    const gear = { mainhand: matrixItemAtLevel("dartgun", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear,
      G,
    });
    const target = monsterToCombatEntity(data.monsters.ent);
    const baseOpts = {
      classKey: "merchant",
      useSkillRotation: true,
      playerLevel: 85,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      playerGold: 5000,
      monsterAttackFrequency: 0.5,
    };
    const withoutSteal = estimateTotalDps(stats, target, G, gear, {
      ...baseOpts,
      targetMonsterKey: "ent",
    });
    const withSteal = estimateTotalDps(stats, target, G, gear, {
      ...baseOpts,
      targetMonsterKey: "grinch",
    });
    expect(withSteal.totalDps).toBeLessThan(withoutSteal.totalDps);
    expect(withSteal.riskLines?.find((l) => l.key === "gold")?.detail).toMatch(/stolen/);
  });
});
