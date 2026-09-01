import { collectMergedTimedSkills, sortMergedTimedSkills } from "../mergedTimedSkills";
import {
  loadCombatTestG,
  combatTestClass,
  combatTestMonsterEntityPlain,
} from "../testing/combatTestFixtures";
import { matrixItemAtLevel } from "../resolveCombatStats";
import { resolveCombatStatsFromLoadout } from "../index";

describe("mergedTimedSkills", () => {
  const G = loadCombatTestG();
  const ent = combatTestMonsterEntityPlain(G, "ent");

  it("collectMergedTimedSkills includes slot-gated zapperzap", () => {
    const mage = combatTestClass(G, "mage");
    const gear = { ring1: matrixItemAtLevel("zapper", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const withoutGear = collectMergedTimedSkills(
      G,
      stats,
      ent,
      {},
      {
        classKey: "mage",
        playerLevel: 80,
        playerMp: stats.mp,
        playerAttackMpCost: stats.mp_cost,
      },
    );
    const withZapper = collectMergedTimedSkills(G, stats, ent, gear, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
    });
    expect(withZapper.map((s) => s.key)).toContain("zapperzap");
    expect(withoutGear.map((s) => s.key)).not.toContain("zapperzap");
  });

  it("sortMergedTimedSkills schedules utility skills before damaging skills", () => {
    const sorted = sortMergedTimedSkills([
      { key: "cleave", label: "Cleave", cooldownMs: 1000, procs: true, rollDamage: () => 1 },
      {
        key: "stomp",
        label: "Stomp",
        cooldownMs: 1000,
        procs: false,
        rollDamage: () => 0,
        conditionOnly: true,
      },
    ]);
    expect(sorted[0].key).toBe("stomp");
  });
});
