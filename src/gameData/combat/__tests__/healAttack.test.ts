import { readFileSync } from "fs";
import { join } from "path";

import {
  estimateHealHitAmount,
  estimateTotalDps,
  isGhostMonsterTarget,
  isHealAttackWeapon,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
  SERVER_HEAL_MULTIPLIER,
} from "../index";
import { damageMultiplier } from "../damageMultiplier";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("healAttack helpers", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("detects cupid via G damage_type heal and name", () => {
    expect(G.items.cupid.damage_type).toBe("heal");
    expect(isHealAttackWeapon(G, { mainhand: matrixItemAtLevel("cupid", 0) })).toBe(true);
    expect(isHealAttackWeapon(G, { mainhand: matrixItemAtLevel("bow", 0) })).toBe(false);
  });

  it("treats G.monsters.ghost as the complete_attack ghost type", () => {
    expect(isGhostMonsterTarget(G, "ghost")).toBe(true);
    expect(isGhostMonsterTarget(G, "ent")).toBe(false);
  });

  it("heal hit uses server 0.6× and half-armor mitigation", () => {
    const heal = estimateHealHitAmount({ attack: 1000, apiercing: 0 }, { armor: 0 });
    expect(SERVER_HEAL_MULTIPLIER).toBe(0.6);
    const preVariance = 0.6 * 1000 * damageMultiplier(0);
    // E[ceil(preVariance * V)] over U[0.9,1.1], not ceil(preVariance) at V=1.
    expect(heal).toBeGreaterThan(0);
    expect(heal).not.toBe(Math.ceil(preVariance));
    expect(heal).toBeCloseTo(preVariance, 0);
  });

  it("self-target heal skips armor mitigation (server target===attacker)", () => {
    const armored = estimateHealHitAmount(
      { attack: 1000, apiercing: 0 },
      { armor: 600 },
      { selfTarget: true },
    );
    const bare = estimateHealHitAmount({ attack: 1000, apiercing: 0 }, { armor: 0 });
    const mitigated = estimateHealHitAmount({ attack: 1000, apiercing: 0 }, { armor: 600 });
    expect(armored).toBeCloseTo(bare, 5);
    expect(mitigated).toBeLessThan(bare);
  });

  it("applies healm when target is poisoned", () => {
    const clean = estimateHealHitAmount({ attack: 1000 }, { armor: 0 });
    const poisoned = estimateHealHitAmount(
      { attack: 1000 },
      { armor: 0 },
      {
        targetPoisoned: true,
        healm: 0.25,
      },
    );
    expect(poisoned).toBe(Math.round(clean * 0.25));
  });
});

describe("cupid vs monsters", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const ranger = { className: "ranger", ...G.classes.ranger };
  const ent = monsterToCombatEntity(G.monsters.ent);

  it("zeros outgoing DPS — heal weapon does not damage monsters", () => {
    const gear = { mainhand: matrixItemAtLevel("cupid", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const bd = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      playerLevel: 80,
      useSkillRotation: true,
    });
    expect(bd.totalDps).toBe(0);
    expect(bd.hitDamage).toBe(0);
    expect(bd.abilityLines?.some((l) => l.key === "heal_weapon")).toBe(true);
  });

  it("notes server-only healed + essenceoflife drop vs ghost", () => {
    const gear = { mainhand: matrixItemAtLevel("cupid", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const ghost = monsterToCombatEntity(G.monsters.ghost);
    const bd = estimateTotalDps(stats, ghost, G, gear, {
      classKey: "ranger",
      playerLevel: 80,
      targetMonsterKey: "ghost",
    });
    expect(bd.totalDps).toBe(0);
    expect(bd.abilityLines?.some((l) => l.key === "healed")).toBe(true);
  });
});
