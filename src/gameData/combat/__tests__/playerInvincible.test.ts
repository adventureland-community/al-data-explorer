import {
  applyPlayerInvincibleAttackMult,
  estimateIncomingDps,
  estimateTotalDps,
  SERVER_INVINCIBLE_ATTACK_MULT,
} from "../index";
import { resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../resolveCombatStats";
import {
  combatTestClass,
  combatTestMonsterEntityPlain,
  loadCombatTestG,
} from "../testing/combatTestFixtures";

describe("player invincible (s.invincible)", () => {
  it("rounds attack by server 0.45 mult", () => {
    expect(applyPlayerInvincibleAttackMult(100)).toBe(
      Math.round(100 * SERVER_INVINCIBLE_ATTACK_MULT),
    );
    expect(applyPlayerInvincibleAttackMult(0)).toBe(0);
  });

  it("assumePlayerInvincible reduces resolved attack and marks invincible", () => {
    const G = loadCombatTestG();
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const plain = resolveCombatStatsFromLoadout({ characterClass: mage, level: 80, gear, G });
    const inv = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
      assumePlayerInvincible: true,
    });
    expect(inv.attack).toBe(Math.round(plain.attack * SERVER_INVINCIBLE_ATTACK_MULT));
    expect(inv.invincible).toBe(true);
    expect(plain.invincible).toBeFalsy();
  });

  it("outgoing DPS scales ~0.45× with assumePlayerInvincible", () => {
    const G = loadCombatTestG();
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const plainStats = resolveCombatStatsFromLoadout({ characterClass: mage, level: 80, gear, G });
    const invStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
      assumePlayerInvincible: true,
    });
    const ent = combatTestMonsterEntityPlain(G, "goo");
    const plain = estimateTotalDps(plainStats, ent, G, gear, { classKey: "mage" });
    const inv = estimateTotalDps(invStats, ent, G, gear, {
      classKey: "mage",
      assumePlayerInvincible: true,
    });
    expect(inv.autoAttackDps / plain.autoAttackDps).toBeCloseTo(SERVER_INVINCIBLE_ATTACK_MULT, 1);
    expect(inv.abilityLines?.some((l) => l.key === "player_invincible")).toBe(true);
  });

  it("incoming direct hits deal 0 while player is invincible", () => {
    const G = loadCombatTestG();
    const mage = combatTestClass(G, "mage");
    const gear = { mainhand: matrixItemAtLevel("staff", 0) };
    const invStats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
      assumePlayerInvincible: true,
    });
    const monster = combatTestMonsterEntityPlain(G, "goo");
    const incoming = estimateIncomingDps(monster, invStats, { G });
    expect(incoming.hitDamage).toBe(0);
    expect(incoming.autoAttackDps).toBe(0);
  });
});
