import { readFileSync } from "fs";
import { join } from "path";

import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { resolvePlayerConditionKeys } from "../playerConditions";
import { reflectionBuffAdd, reflectionBuffCap } from "../reflectionCap";
import { SERVER_REFLECTION_CAP_DEFAULT } from "../serverCombatOverrides";
import { estimateIncomingClassBuffModifiers } from "../incomingPlayerModifiers";

describe("reflective shield resolve cap", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const mage = { className: "mage" as const, ...G.classes.mage };

  it("raises reflection cap to G.conditions.reflection.cap_reflection when active", () => {
    expect(reflectionBuffCap(G)).toBe(50);
    expect(reflectionBuffAdd(G)).toBe(20);

    const bare = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: {},
      G,
    });
    expect(bare.reflection ?? 0).toBeLessThanOrEqual(SERVER_REFLECTION_CAP_DEFAULT);

    const shielded = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: {},
      G,
      playerConditions: resolvePlayerConditionKeys(G, {}, false, { assumeReflection: true }),
    });
    expect(shielded.reflection).toBe((bare.reflection ?? 0) + reflectionBuffAdd(G));
    expect(shielded.reflection).toBeLessThanOrEqual(reflectionBuffCap(G));
    expect(shielded.reflection).toBeGreaterThan(bare.reflection ?? 0);
  });

  it("skips rotation reflection blend when condition is already assumed full uptime", () => {
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear: {},
      G,
      playerConditions: ["reflection"],
    });
    const withSkip = estimateIncomingClassBuffModifiers(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      playerStats: stats,
      assumedFullUptimeConditions: ["reflection"],
    });
    expect(withSkip.reflectionBuffUptime).toBe(0);
    expect(withSkip.lines.some((l) => l.key === "skill:reflection")).toBe(false);

    const withoutSkip = estimateIncomingClassBuffModifiers(G, {
      classKey: "mage",
      playerLevel: 80,
      playerMp: stats.mp,
      playerAttackMpCost: stats.mp_cost,
      assumeConsumables: true,
      playerStats: resolveCombatStatsFromLoadout({
        characterClass: mage,
        level: 80,
        gear: {},
        G,
      }),
    });
    expect(withoutSkip.reflectionBuffUptime).toBeGreaterThan(0);
  });
});
