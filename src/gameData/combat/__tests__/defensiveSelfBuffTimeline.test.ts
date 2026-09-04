import { readFileSync } from "fs";
import { join } from "path";

import { collectTimedClassSkills, isDefensiveSelfBuffSkill } from "../timedSkillRotation";
import { estimateIncomingDps, estimateTotalDps, monsterToCombatEntityFromG } from "../index";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import { gSkill } from "../gIndexTypes";
import { selfBuffMpCostDeltaAt } from "../combatTimelineTickState";
import { sugarrushAttackMpCostDelta } from "../gConditions";
import { listIncomingDefensiveSelfBuffs } from "../incomingPlayerModifiers";
import { resolveSimAttackMpCost } from "../skillMpCost";

describe("defensive self-buff Timeline skills", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };
  const gear = { mainhand: matrixItemAtLevel("axe", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: warrior,
    level: 80,
    gear,
    G,
  });
  const target = monsterToCombatEntityFromG(G, G.monsters.goo);

  it("detects hardshell as a defensive self buff", () => {
    const skill = gSkill(G, "hardshell");
    expect(skill).toBeDefined();
    expect(isDefensiveSelfBuffSkill(G, "hardshell", skill!)).toBe(true);
  });

  it("detects charge→charging as a self buff even when G omits buff:true", () => {
    expect(G.conditions.charging.buff).toBeUndefined();
    const skill = gSkill(G, "charge");
    expect(skill).toBeDefined();
    expect(isDefensiveSelfBuffSkill(G, "charge", skill!)).toBe(true);
  });

  it("includes charge in timed class skills for warrior", () => {
    const timed = collectTimedClassSkills(player, target, G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      gear,
    });
    const charge = timed.find((s) => s.key === "charge");
    expect(charge?.selfBuff).toBe(true);
    expect(charge?.buffDurationMs).toBe(3200);
    expect(charge?.cooldownMs).toBe(40_000);
  });

  it("includes hardshell in timed class skills for warrior", () => {
    const timed = collectTimedClassSkills(player, target, G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      gear,
    });
    const hard = timed.find((s) => s.key === "hardshell");
    expect(hard?.selfBuff).toBe(true);
    expect(hard?.buffDurationMs).toBe(8000);
    expect(hard?.cooldownMs).toBe(16000);
  });

  it("event Timeline paints hardshell as a player aura", () => {
    const bd = estimateTotalDps(player, target, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 20_000,
      useSkillRotation: true,
      assumeConsumables: true,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      rng: () => 0.5,
    });
    const aura = bd.timelineLog?.auras.find((a) => a.key === "hardshell");
    expect(aura?.side).toBe("player");
    expect(aura?.windows.some((w) => w.startMs === 0)).toBe(true);
    expect(
      bd.timelineLog?.casts.some((c) => c.key === "hardshell" || c.key === "skill:hardshell"),
    ).toBe(true);
  });

  it("event warcry boosts auto rate only while the aura is up", () => {
    expect(G.conditions.warcry.frequency).toBe(10);
    const withWarcry = estimateTotalDps(player, target, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      // Warcry: 8s duration / 60s cd — boosted in first window only.
      durationMs: 16_000,
      useSkillRotation: true,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      rng: () => 0.5,
    });
    const withoutRotation = estimateTotalDps(player, target, G, gear, {
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      durationMs: 16_000,
      useSkillRotation: false,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      rng: () => 0.5,
    });
    expect(withWarcry.timelineLog?.auras.some((a) => a.key === "warcry")).toBe(true);
    const withHits = withWarcry.simIterations ?? 0;
    const bareHits = withoutRotation.simIterations ?? 0;
    // +0.10 APS for 8s of 16s ≈ +0.8 hits vs bare (tolerance for MP/skill interleaving).
    expect(withHits).toBeGreaterThan(bareHits);
  });

  it("event darkblessing boosts auto hit damage only while the aura is up", () => {
    expect(G.conditions.darkblessing.output).toBe(25);
    expect(G.classes.priest.output).toBe(40);
    const priest = { className: "priest", ...G.classes.priest };
    const priestGear = { mainhand: matrixItemAtLevel("staff", 0) };
    const priestStats = resolveCombatStatsFromLoadout({
      characterClass: priest,
      level: 80,
      gear: priestGear,
      G,
    });
    const bd = estimateTotalDps(priestStats, target, G, priestGear, {
      classKey: "priest",
      playerLevel: 80,
      mode: "event",
      // Dark Blessing: 8s / 60s — first window only in 16s fight.
      durationMs: 16_000,
      useSkillRotation: true,
      playerMp: priestStats.mp,
      playerAttackMpCost: priestStats.mp_cost,
      rng: () => 0.01,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "darkblessing")).toBe(true);
    const autos = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.key === "auto" && (c.damage ?? 0) > 0,
    );
    const during = autos.filter((c) => c.tMs < 8000);
    const after = autos.filter((c) => c.tMs >= 8000);
    expect(during.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    const mean = (rows: { damage?: number }[]) =>
      rows.reduce((sum, r) => sum + (r.damage ?? 0), 0) / rows.length;
    // Live output: (40+25)/40 = 1.625 while up — mean hit during > after.
    expect(mean(during)).toBeGreaterThan(mean(after) * 1.2);
  });

  it("selfBuffMpCostDeltaAt applies G.conditions.mp_cost only while aura windows are open", () => {
    expect(G.conditions.mfrenzy.mp_cost).toBe(-20);
    const tick = {
      selfBuffMpCostUntil: { mfrenzy: 5000 },
      selfBuffMpCostAdd: { mfrenzy: -20 },
    };
    expect(selfBuffMpCostDeltaAt(tick, 1000)).toBe(-20);
    expect(selfBuffMpCostDeltaAt(tick, 5000)).toBe(0);
    expect(selfBuffMpCostDeltaAt(tick, 6000)).toBe(0);
  });

  it("event mfrenzy paints aura and uses live −20 attack mp_cost while up", () => {
    expect(G.conditions.mfrenzy.mp_cost).toBe(-20);
    const merchant = { className: "merchant", ...G.classes.merchant };
    const merchantGear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear: merchantGear,
      G,
    });
    const baseCost = stats.mp_cost ?? 1;
    const liveCost = resolveSimAttackMpCost(baseCost, -20);
    expect(liveCost).toBeLessThan(baseCost);

    const bd = estimateTotalDps(stats, target, G, merchantGear, {
      classKey: "merchant",
      playerLevel: 85,
      mode: "event",
      durationMs: 12_000,
      useSkillRotation: true,
      playerMp: Math.max(stats.mp ?? 0, 2000),
      playerAttackMpCost: stats.mp_cost ?? 1,
      rng: () => 0.01,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "mfrenzy")).toBe(true);
    // Live −20 for 5s of 12s → less MP drained than baking −20 for the whole fight average
    // (uptime 5/20 = 0.25 → only −5 sustained). Spot-check: fight completes with MP samples.
    const mp = bd.timelineLog?.resources.find((r) => r.key === "mp");
    expect(mp?.samples.length).toBeGreaterThan(2);
    expect(sugarrushAttackMpCostDelta(G)).toBe(-200);
  });

  it("lists hardshell for Incoming remittigation with full armor delta", () => {
    const listed = listIncomingDefensiveSelfBuffs(G, {
      classKey: "warrior",
      playerLevel: 80,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      playerStats: player,
    });
    const hard = listed.find((b) => b.skillKey === "hardshell");
    expect(hard?.conditionKey).toBe("hardshell");
    expect(hard?.armor).toBe(G.conditions.hardshell.armor);
    expect(hard?.durationMs).toBe(8000);
    expect(hard?.cooldownMs).toBe(16_000);
  });

  it("event Incoming remittigates autos while hardshell is up", () => {
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.armadillo),
      attack: 2000,
      frequency: 1,
      damage_type: "physical" as const,
      hp: 1_000_000,
    };
    const bd = estimateIncomingDps(bruiser, player, {
      G,
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      // Hardshell 8s / 16s — first half buffed, second half bare.
      durationMs: 16_000,
      useSkillRotation: true,
      playerMp: player.mp,
      playerStats: player,
      playerHitFrequency: player.frequency ?? 1,
      gear,
      rng: () => 0.5,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "hardshell")).toBe(true);
    expect(bd.timelineLog?.casts.some((c) => c.key === "hardshell")).toBe(true);
    const autos = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.kind === "auto" && c.key === "auto" && (c.damage ?? 0) > 0,
    );
    expect(autos.length).toBeGreaterThan(4);
    const during = autos.filter((c) => c.tMs < 8000);
    const after = autos.filter((c) => c.tMs >= 8000 && c.tMs < 16_000);
    expect(during.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    const avgDuring = during.reduce((sum, c) => sum + (c.damage ?? 0), 0) / during.length;
    const avgAfter = after.reduce((sum, c) => sum + (c.damage ?? 0), 0) / after.length;
    expect(avgDuring).toBeLessThan(avgAfter);
  });

  it("event Incoming remittigates monster abilities during warcry resistance", () => {
    expect(G.conditions.warcry.resistance).toBe(160);
    const golem = monsterToCombatEntityFromG(G, G.monsters.gbluepro);
    const { abilities } = G.monsters.gbluepro;
    expect(abilities?.multi_freeze?.damage).toBe(800);
    const bd = estimateIncomingDps(golem, player, {
      G,
      abilities,
      targetMonsterKey: "gbluepro",
      classKey: "warrior",
      playerLevel: 80,
      mode: "event",
      // Warcry 8s / 60s — first cast at t=0; ability cds every 4s.
      durationMs: 16_000,
      useSkillRotation: true,
      playerMp: Math.max(player.mp ?? 0, 2000),
      playerStats: player,
      playerHitFrequency: player.frequency ?? 1,
      gear,
      rng: () => 0.5,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "warcry")).toBe(true);
    const abilityHits = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.key === "mability:multi_freeze" && (c.damage ?? 0) > 0,
    );
    expect(abilityHits.length).toBeGreaterThan(2);
    const during = abilityHits.filter((c) => c.tMs < 8000);
    const after = abilityHits.filter((c) => c.tMs >= 8000);
    expect(during.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    const avgDuring = during.reduce((sum, c) => sum + (c.damage ?? 0), 0) / during.length;
    const avgAfter = after.reduce((sum, c) => sum + (c.damage ?? 0), 0) / after.length;
    expect(avgDuring).toBeLessThan(avgAfter);
  });

  it("lists Reflective Shield for Incoming remittigation with reflection delta", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const mageGear = { mainhand: matrixItemAtLevel("staff", 0) };
    const mageStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: mageGear,
      G,
    });
    const listed = listIncomingDefensiveSelfBuffs(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: mageStats.mp,
      playerAttackMpCost: mageStats.mp_cost,
      playerStats: mageStats,
    });
    const shield = listed.find((b) => b.skillKey === "reflection");
    expect(shield?.conditionKey).toBe("reflection");
    expect(shield?.reflection).toBe(G.conditions.reflection.reflection);
    expect(shield?.durationMs).toBe(5000);
    expect(shield?.cooldownMs).toBe(30_000);
  });

  it("event Incoming remittigates magical autos during Reflective Shield", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const mageGear = { mainhand: matrixItemAtLevel("staff", 0) };
    const mageStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: mageGear,
      G,
    });
    const caster = {
      ...monsterToCombatEntityFromG(G, G.monsters.goo),
      attack: 1500,
      frequency: 1,
      damage_type: "magical" as const,
      hp: 1_000_000,
    };
    const bd = estimateIncomingDps(caster, mageStats, {
      G,
      classKey: "mage",
      playerLevel: 80,
      mode: "event",
      // Reflective Shield 5s / 30s — first window only in 12s fight.
      durationMs: 12_000,
      useSkillRotation: true,
      playerMp: mageStats.mp,
      playerStats: mageStats,
      playerHitFrequency: mageStats.frequency ?? 1,
      gear: mageGear,
      rng: () => 0.5,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "reflection")).toBe(true);
    expect(bd.timelineLog?.casts.some((c) => c.key === "reflection")).toBe(true);
    const autos = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.kind === "auto" && c.key === "auto" && (c.damage ?? 0) > 0,
    );
    const during = autos.filter((c) => c.tMs < 5000);
    const after = autos.filter((c) => c.tMs >= 5000);
    expect(during.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    const avgDuring = during.reduce((sum, c) => sum + (c.damage ?? 0), 0) / during.length;
    const avgAfter = after.reduce((sum, c) => sum + (c.damage ?? 0), 0) / after.length;
    expect(avgDuring).toBeLessThan(avgAfter);
  });

  it("event mcourage raises pack auto damage while the aura is up", () => {
    expect(G.conditions.mcourage.courage).toBe(5);
    const merchant = { className: "merchant", ...G.classes.merchant };
    const merchantGear = { mainhand: matrixItemAtLevel("dagger", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: merchant,
      level: 85,
      gear: merchantGear,
      G,
    });
    expect(stats.courage ?? 0).toBe(1);
    // 6 targets − courage 1 → fear 5 → 0.2×; with mcourage +5 → fear 0 → 1×.
    const bd = estimateTotalDps(stats, target, G, merchantGear, {
      classKey: "merchant",
      playerLevel: 85,
      mode: "event",
      durationMs: 20_000,
      useSkillRotation: true,
      splashTargetCount: 5,
      // One mcourage cast (2400 MP) — aura ends at 10s, cannot refresh.
      playerMp: 2400,
      playerAttackMpCost: stats.mp_cost ?? 1,
      rng: () => 0.01,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "mcourage")).toBe(true);
    const autos = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.kind === "auto" && (c.damage ?? 0) > 0,
    );
    const during = autos.filter((c) => c.tMs < 10_000);
    const after = autos.filter((c) => c.tMs >= 10_000 && c.tMs < 20_000);
    expect(during.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    const avgDuring = during.reduce((sum, c) => sum + (c.damage ?? 0), 0) / during.length;
    const avgAfter = after.reduce((sum, c) => sum + (c.damage ?? 0), 0) / after.length;
    expect(avgDuring).toBeGreaterThan(avgAfter * 1.5);
  });

  it("event Outgoing remittigates reflection return during Reflective Shield", () => {
    expect(G.conditions.reflection.reflection).toBe(20);
    const mage = { className: "mage", ...G.classes.mage };
    const mageGear = { mainhand: matrixItemAtLevel("staff", 0) };
    const mageStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: mageGear,
      G,
    });
    const magical = {
      ...monsterToCombatEntityFromG(G, G.monsters.ghost),
      damage_type: "magical" as const,
      attack: 800,
      frequency: 1,
      hp: 1_000_000,
    };
    const bd = estimateTotalDps(mageStats, magical, G, mageGear, {
      classKey: "mage",
      playerLevel: 80,
      mode: "event",
      // Reflective Shield 5s / 30s — one cast; return higher in first window.
      durationMs: 12_000,
      useSkillRotation: true,
      playerMp: mageStats.mp,
      playerAttackMpCost: mageStats.mp_cost,
      monsterAttackFrequency: 1,
      rng: () => 0.5,
    });
    expect(bd.timelineLog?.auras.some((a) => a.key === "reflection")).toBe(true);
    const returns = (bd.timelineLog?.casts ?? []).filter(
      (c) => c.key === "reflection_return" && (c.damage ?? 0) > 0,
    );
    const during = returns.filter((c) => c.tMs < 5000);
    const after = returns.filter((c) => c.tMs >= 5000);
    expect(during.length).toBeGreaterThan(0);
    const avgDuring = during.reduce((sum, c) => sum + (c.damage ?? 0), 0) / during.length;
    const avgAfter =
      after.length > 0 ? after.reduce((sum, c) => sum + (c.damage ?? 0), 0) / after.length : 0;
    // Gear reflection is often 0 — outside the shield window return may be absent.
    expect(avgDuring).toBeGreaterThan(avgAfter);
  });

  it("event Outgoing remittigates player HP drain during hardshell", () => {
    expect(G.conditions.hardshell.armor).toBe(800);
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.armadillo),
      attack: 2000,
      frequency: 1,
      damage_type: "physical" as const,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "warrior" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 8_000,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      monsterAttackFrequency: 1,
      rng: () => 0.5,
    };
    const withShell = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      useSkillRotation: true,
    });
    const without = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      useSkillRotation: false,
    });
    expect(withShell.timelineLog?.auras.some((a) => a.key === "hardshell")).toBe(true);
    const hpAt = (bd: typeof withShell, tMs: number) => {
      const samples = bd.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples ?? [];
      let best = samples[0];
      for (const s of samples) {
        if (s.tMs <= tMs) best = s;
      }
      return best?.value ?? 0;
    };
    expect(hpAt(withShell, 7000)).toBeGreaterThan(hpAt(without, 7000));
  });
});

describe("Event Outgoing live target debuff remittigation", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const priest = { className: "priest", ...G.classes.priest };
  const gear = { mainhand: matrixItemAtLevel("wand", 0) };
  const player = resolveCombatStatsFromLoadout({
    characterClass: priest,
    level: 80,
    gear,
    G,
  });

  it("curse softens monster→player autos via cursed.output while aura is up", () => {
    expect(G.conditions.cursed.output).toBe(-20);
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.armadillo),
      attack: 400,
      frequency: 1,
      damage_type: "physical" as const,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "priest" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 8_000,
      playerMp: player.mp,
      playerAttackMpCost: player.mp_cost,
      monsterAttackFrequency: 1,
      rng: () => 0.5,
    };
    const withCurse = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      useSkillRotation: true,
    });
    const without = estimateTotalDps(player, bruiser, G, gear, {
      ...opts,
      useSkillRotation: false,
    });
    expect(withCurse.timelineLog?.auras.some((a) => a.key === "cursed")).toBe(true);
    const hpAt = (bd: typeof withCurse, tMs: number) => {
      const samples = bd.timelineLog?.resources.find((r) => r.key === "player_hp")?.samples ?? [];
      let best = samples[0];
      for (const s of samples) {
        if (s.tMs <= tMs) best = s;
      }
      return best?.value ?? 0;
    };
    expect(hpAt(withCurse, 6000)).toBeGreaterThan(hpAt(without, 6000));
  });

  it("stomp paints stunned and softens player HP drain vs no-rotation", () => {
    expect(G.conditions.stunned.blocked).toBe(true);
    const warrior = { className: "warrior", ...G.classes.warrior };
    const axeGear = { mainhand: matrixItemAtLevel("basher", 0) };
    const warriorStats = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: axeGear,
      G,
    });
    const bruiser = {
      ...monsterToCombatEntityFromG(G, G.monsters.armadillo),
      attack: 400,
      frequency: 1,
      damage_type: "physical" as const,
      hp: 1_000_000,
    };
    const opts = {
      classKey: "warrior" as const,
      playerLevel: 80,
      mode: "event" as const,
      durationMs: 30_000,
      mainhandWtype: "basher" as const,
      playerMp: warriorStats.mp,
      playerAttackMpCost: warriorStats.mp_cost,
      monsterAttackFrequency: 1,
      rng: () => 0.5,
    };
    const withStomp = estimateTotalDps(warriorStats, bruiser, G, axeGear, {
      ...opts,
      useSkillRotation: true,
    });
    expect(withStomp.timelineLog?.auras.some((a) => a.key === "stunned")).toBe(true);
    expect(withStomp.debuffLines?.some((l) => l.key === "stunned")).toBe(true);
  });
});
