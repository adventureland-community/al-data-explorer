import { loadCombatTestG } from "../testing/combatTestFixtures";
import {
  skillCommenceIAttack,
  skillCommenceOverwritesAttack,
  skillReflectionCommenceAttack,
} from "../skillDamageMultipliers";

describe("skillCommenceOverwritesAttack", () => {
  const G = loadCombatTestG();

  it("flags G.skills.damage and ratio skills (server overwrites attack)", () => {
    expect(skillCommenceOverwritesAttack(G, "purify")).toBe(true);
    expect(skillCommenceOverwritesAttack(G, "poisonarrow")).toBe(true);
    expect(skillCommenceOverwritesAttack(G, "burst")).toBe(true);
    expect(skillCommenceOverwritesAttack(G, "cburst")).toBe(true);
    expect(skillCommenceOverwritesAttack(G, "snowball")).toBe(true);
  });

  it("keeps weapon-scaled skills on attacker.attack", () => {
    expect(skillCommenceOverwritesAttack(G, "cleave")).toBe(false);
    expect(skillCommenceOverwritesAttack(G, "smash")).toBe(false);
    expect(skillCommenceOverwritesAttack(G, "supershot")).toBe(false);
    expect(skillCommenceOverwritesAttack(G, "mentalburst")).toBe(false);
  });
});

describe("skillReflectionCommenceAttack", () => {
  const G = loadCombatTestG();

  it("uses channel MP × ratio for cburst per target", () => {
    const commence = skillReflectionCommenceAttack(G, "cburst", 500, 500, {
      channelMp: 400,
      splashTargetCount: 3,
    });
    // 4 targets → 100 MP each × 0.5 ratio
    expect(commence).toBeCloseTo(50, 5);
  });

  it("scales weapon magical skills from auto i_attack", () => {
    const commence = skillReflectionCommenceAttack(G, "mentalburst", 400, 500);
    expect(commence).toBeCloseTo(400 * 0.6, 5);
  });

  it("returns 0 for pure damage skills", () => {
    expect(skillReflectionCommenceAttack(G, "snowball", 400, 500)).toBe(0);
  });

  it("returns 0 for physical skills", () => {
    expect(skillCommenceIAttack(G, "cleave", 500)).toBeGreaterThan(0);
    expect(skillReflectionCommenceAttack(G, "cleave", 400, 500)).toBe(0);
  });
});
