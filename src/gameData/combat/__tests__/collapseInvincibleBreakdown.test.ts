import { loadCombatTestG } from "../testing/combatTestFixtures";
import { collapseInvincibleBreakdown } from "../targetInvincible";

describe("collapseInvincibleBreakdown", () => {
  const G = loadCombatTestG();

  it("adds invincible debuff line and zeros non-pure DPS", () => {
    const bd = collapseInvincibleBreakdown(G, { invincible: true }, {
      hitDamage: 500,
      mitigationMult: 1,
      autoAttackDps: 100,
      abilityDps: 50,
      totalDps: 150,
      hitsToKill: null,
      abilityLines: [
        { key: "skill:fireball", label: "Fireball", dps: 50, detail: "" },
        { key: "skill:burst", label: "Burst", dps: 80, detail: "" },
      ],
    });
    expect(bd.hitDamage).toBe(0);
    expect(bd.totalDps).toBe(80);
    expect(bd.abilityLines?.map((l) => l.key)).toEqual(["skill:burst"]);
    expect(bd.debuffLines?.some((l) => l.key === "invincible")).toBe(true);
  });
});
