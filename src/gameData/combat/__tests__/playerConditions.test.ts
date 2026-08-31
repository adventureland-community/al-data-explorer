import { readFileSync } from "fs";
import { join } from "path";

import {
  applyGearAuraConditionStats,
  resolveMonsterRbuffConditionKey,
  resolvePlayerConditionKeys,
} from "../playerConditions";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { estimateTotalDps, monsterToCombatEntity } from "../index";

describe("playerConditions", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("withdrawal reduces frequency when assumed", () => {
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const normal = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withdrawn = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, true),
    });
    expect(withdrawn.frequency).toBeLessThan(normal.frequency ?? 0);
  });

  it("fvampire/mvampire rbuff is mlifesteal (+2.5 lifesteal)", () => {
    expect(G.monsters.fvampire.rbuff).toBe("mlifesteal");
    expect(G.monsters.mvampire.rbuff).toBe("mlifesteal");
    expect(G.conditions.mlifesteal.lifesteal).toBe(2.5);
    expect(resolveMonsterRbuffConditionKey(G, "fvampire")).toBe("mlifesteal");
    expect(resolveMonsterRbuffConditionKey(G, "goo")).toBeNull();
  });

  it("assuming fvampire rbuff adds mlifesteal to loadout and sustain", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const plain = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withRbuff = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, false, {
        assumeMonsterRbuff: true,
        targetMonsterKey: "fvampire",
      }),
    });
    expect(withRbuff.lifesteal ?? 0).toBeCloseTo((plain.lifesteal ?? 0) + 2.5, 5);

    const fvampire = monsterToCombatEntity(G.monsters.fvampire);
    const bd = estimateTotalDps(withRbuff, fvampire, G, gear, { classKey: "warrior" });
    const plainBd = estimateTotalDps(plain, fvampire, G, gear, { classKey: "warrior" });
    const withHps = bd.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    const plainHps = plainBd.sustainLines?.find((l) => l.key === "lifesteal")?.perSecond ?? 0;
    expect(withHps).toBeGreaterThan(plainHps);
  });

  it("wabbit easterluck rbuff does not change combat lifesteal", () => {
    expect(G.monsters.wabbit.rbuff).toBe("easterluck");
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };
    const plain = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
    });
    const withRbuff = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear,
      G,
      playerConditions: resolvePlayerConditionKeys(G, gear, false, {
        assumeMonsterRbuff: true,
        targetMonsterKey: "wabbit",
      }),
    });
    expect(withRbuff.lifesteal ?? 0).toBeCloseTo(plain.lifesteal ?? 0, 5);
  });

  it("sanguine amulet aura adds G.conditions.sanguine attr0 as lifesteal", () => {
    expect(G.conditions.sanguine.attr0).toBe("lifesteal");
    expect(G.items.sanguine.aura).toBe("sanguine");
    expect(G.items.sanguine.attr0).toBe(2);

    const without = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: { mainhand: matrixItemAtLevel("axe", 0) },
      G,
    });
    const withAura = resolveCombatStatsFromLoadout({
      characterClass: warrior,
      level: 80,
      gear: {
        mainhand: matrixItemAtLevel("axe", 0),
        amulet: matrixItemAtLevel("sanguine", 0),
      },
      G,
    });
    expect(withAura.lifesteal ?? 0).toBeCloseTo((without.lifesteal ?? 0) + 2, 5);

    const bucket: Record<string, number | undefined> = {};
    applyGearAuraConditionStats(bucket, G, { amulet: matrixItemAtLevel("sanguine", 0) }, "warrior");
    expect(bucket.lifesteal).toBe(2);

    const goo = monsterToCombatEntity(G.monsters.goo);
    const bd = estimateTotalDps(
      withAura,
      goo,
      G,
      {
        mainhand: matrixItemAtLevel("axe", 0),
        amulet: matrixItemAtLevel("sanguine", 0),
      },
      { classKey: "warrior" },
    );
    expect(bd.sustainLines?.some((l) => l.key === "lifesteal" && l.perSecond > 0)).toBe(true);
  });
});
