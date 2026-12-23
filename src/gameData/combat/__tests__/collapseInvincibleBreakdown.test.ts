import { loadCombatTestG } from "../testing/combatTestFixtures";
import { collapseInvincibleBreakdown } from "../targetInvincible";

describe("collapseInvincibleBreakdown", () => {
  const G = loadCombatTestG();

  it("keeps pure skills and burn DoT lines", () => {
    const bd = collapseInvincibleBreakdown(
      G,
      { invincible: true },
      {
        hitDamage: 500,
        mitigationMult: 1,
        autoAttackDps: 100,
        abilityDps: 130,
        totalDps: 230,
        hitsToKill: null,
        abilityLines: [
          { key: "skill:fireball", label: "Fireball", dps: 50, detail: "" },
          { key: "skill:burst", label: "Burst", dps: 80, detail: "" },
          { key: "burn", label: "Burn", dps: 25, detail: "" },
        ],
      },
    );
    expect(bd.hitDamage).toBe(0);
    expect(bd.totalDps).toBe(105);
    expect(bd.abilityLines?.map((l) => l.key)).toStrictEqual(["skill:burst", "burn"]);
    expect(bd.debuffLines?.some((l) => l.key === "invincible")).toBe(true);
  });
});
