import {
  burstCastsInDuration,
  effectiveBurstChannelMp,
  estimateTotalDps,
  manastealMpDuringCooldown,
  markedFromSkillRotation,
  matrixItemAtLevel,
  monsterToCombatEntity,
  onHitSustain,
  resolveCombatStatsFromLoadout,
  serverMonsterMpFromHp,
} from "../index";

describe("mpPoolModel", () => {
  it("manasteal restores MP between burst cooldowns", () => {
    const recovered = manastealMpDuringCooldown({
      manasteal: 10,
      hitDamage: 100,
      frequency: 1,
      cooldownMs: 6000,
      targetHp: 10_000,
    });
    expect(recovered).toBeGreaterThan(0);
    expect(
      effectiveBurstChannelMp({
        maxMp: 1000,
        manasteal: 10,
        hitDamage: 100,
        frequency: 1,
        cooldownMs: 6000,
        targetHp: 10_000,
      }),
    ).toBeLessThan(1000);
  });

  it("burst casts drop without MP recovery over long sims", () => {
    const withRecovery = burstCastsInDuration({
      maxMp: 1000,
      cooldownMs: 6000,
      durationMs: 30_000,
      manasteal: 20,
      hitDamage: 200,
      frequency: 1,
      targetHp: 10_000,
    });
    const withoutRecovery = burstCastsInDuration({
      maxMp: 1000,
      cooldownMs: 6000,
      durationMs: 30_000,
      manasteal: 0,
      hitDamage: 200,
      frequency: 1,
      targetHp: 10_000,
    });
    expect(withRecovery).toBeGreaterThan(withoutRecovery);
    expect(withoutRecovery).toBe(1);
  });

  it("caps manasteal recovery by finite monster MP pool", () => {
    const unlimited = manastealMpDuringCooldown({
      manasteal: 10,
      hitDamage: 100,
      frequency: 1,
      cooldownMs: 6000,
      targetHp: 10_000,
    });
    const state = { remaining: 2 };
    const capped = manastealMpDuringCooldown({
      manasteal: 10,
      hitDamage: 100,
      frequency: 1,
      cooldownMs: 6000,
      targetHp: 10_000,
      targetMpState: state,
    });
    expect(unlimited).toBeGreaterThan(capped);
    expect(capped).toBe(2);
    expect(state.remaining).toBe(0);

    const gooMp = serverMonsterMpFromHp(100);
    expect(gooMp).toBe(2);
    const castsOnGoo = burstCastsInDuration({
      maxMp: 1000,
      cooldownMs: 6000,
      durationMs: 30_000,
      manasteal: 20,
      hitDamage: 200,
      frequency: 1,
      targetHp: 100,
      targetMp: gooMp,
    });
    const castsUnlimited = burstCastsInDuration({
      maxMp: 1000,
      cooldownMs: 6000,
      durationMs: 30_000,
      manasteal: 20,
      hitDamage: 200,
      frequency: 1,
      targetHp: 100,
    });
    expect(castsOnGoo).toBeLessThan(castsUnlimited);
  });
});

describe("hunter's mark from skill rotation", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ranger = { className: "ranger", ...data.classes.ranger };
  const ent = monsterToCombatEntity(data.monsters.ent);
  const gear = { mainhand: matrixItemAtLevel("bow", 0) };
  const stats = resolveCombatStatsFromLoadout({
    characterClass: ranger,
    level: 80,
    gear,
    G,
  });

  it("ranger skill rotation applies marked without toggle", () => {
    expect(markedFromSkillRotation({ useSkillRotation: true, classKey: "ranger" })).toBe(true);
    const withRotation = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      useSkillRotation: true,
      playerLevel: 80,
      mainhandWtype: "bow",
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
    });
    const without = estimateTotalDps(stats, ent, G, gear, { classKey: "ranger" });
    expect(withRotation.debuffLines?.some((l) => l.key === "marked")).toBe(true);
    expect(withRotation.totalDps).toBeGreaterThan(without.totalDps);
  });
});

describe("dual wield attack", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const rogue = { className: "rogue", ...data.classes.rogue };

  it("rogue dual daggers increases attack over mainhand only", () => {
    const mainOnly = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("dagger", 0) },
      G,
    });
    const dual = resolveCombatStatsFromLoadout({
      characterClass: rogue,
      level: 80,
      gear: {
        mainhand: matrixItemAtLevel("dagger", 0),
        offhand: matrixItemAtLevel("dagger", 0),
      },
      G,
    });
    expect(dual.attack).toBeGreaterThan(mainOnly.attack);
  });
});

describe("monster MP manasteal", () => {
  const { readFileSync } = require("fs");
  const { join } = require("path");
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;

  it("monsterToCombatEntity sets spawn MP from HP", () => {
    const goo = monsterToCombatEntity(data.monsters.goo);
    expect(goo.mp).toBe(serverMonsterMpFromHp(data.monsters.goo.hp));
    expect(goo.mp).toBe(2);
  });

  it("onHitSustain drains and clamps to remaining target MP", () => {
    const first = onHitSustain({ manasteal: 5 }, 500, 100, 2);
    // ceil(min(500,100)*5/100)=5, clamped to remaining MP 2
    expect(first.manastealMp).toBe(2);
    expect(first.targetMpRemaining).toBe(0);
    const second = onHitSustain({ manasteal: 5 }, 500, 100, 0);
    expect(second.manastealMp).toBe(0);
  });

  it("formulation sustain line caps manasteal vs goo MP pool", () => {
    const mage = { className: "mage", ...data.classes.mage };
    const gear = {
      mainhand: matrixItemAtLevel("staff", 0),
      amulet: matrixItemAtLevel("amuletofm", 0),
    };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    expect((stats.manasteal ?? 0) > 0).toBe(true);
    const goo = monsterToCombatEntity(data.monsters.goo);
    const bd = estimateTotalDps(stats, goo, G, gear, { classKey: "mage" });
    const line = bd.sustainLines?.find((l) => l.key === "manasteal");
    expect(line?.detail).toMatch(/capped by monster MP/i);
    expect(line?.perSecond).toBeLessThan(
      onHitSustain({ manasteal: stats.manasteal }, bd.hitDamage, goo.hp).manastealMp *
        (stats.frequency ?? 1),
    );
  });
});
