import {
  burstCastsInDuration,
  effectiveBurstChannelMp,
  estimateTotalDps,
  manastealMpDuringCooldown,
  markedFromSkillRotation,
  matrixItemAtLevel,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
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
