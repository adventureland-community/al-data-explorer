import { readFileSync } from "fs";
import { join } from "path";

import {
  abilityProcRateOnMap,
  estimateTotalDps,
  mapProcMultipliers,
  mapsWithProcMultipliers,
  monsterToCombatEntity,
  resolveCombatStatsFromLoadout,
} from "../index";
import { matrixItemAtLevel } from "../resolveCombatStats";

describe("mapProcMultipliers", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("reads winterland and desertland multipliers from G.maps", () => {
    expect(mapProcMultipliers(G, "winterland")).toStrictEqual({
      freeze: 1.5,
      poison: 1,
      burn: 0.6,
    });
    expect(mapProcMultipliers(G, "desertland")).toStrictEqual({
      freeze: 0.4,
      poison: 1,
      burn: 1.6,
    });
    expect(mapProcMultipliers(G)).toStrictEqual({ freeze: 1, poison: 1, burn: 1 });
  });

  it("lists only maps with non-default multipliers", () => {
    const rows = mapsWithProcMultipliers(G);
    expect(rows.map((r) => r.key).sort()).toStrictEqual(["desertland", "winterland"]);
  });

  it("scales burn proc chance by map burn_multiplier", () => {
    const ability = { key: "burn", attr0: 50 };
    expect(abilityProcRateOnMap(ability)).toBe(0.5);
    expect(abilityProcRateOnMap(ability, mapProcMultipliers(G, "winterland"))).toBeCloseTo(0.3, 5);
    expect(abilityProcRateOnMap(ability, mapProcMultipliers(G, "desertland"))).toBeCloseTo(0.8, 5);
  });

  it("firestaff burn DPS is higher on desertland than winterland", () => {
    const mage = { className: "mage", ...G.classes.mage };
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: mage,
      level: 80,
      gear,
      G,
    });
    const ent = monsterToCombatEntity(G.monsters.ent);
    const winter = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      mapKey: "winterland",
    });
    const desert = estimateTotalDps(stats, ent, G, gear, {
      classKey: "mage",
      mapKey: "desertland",
    });
    const winterBurn = winter.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    const desertBurn = desert.abilityLines?.find((l) => l.key === "burn")?.dps ?? 0;
    expect(desertBurn).toBeGreaterThan(winterBurn);
    expect(desertBurn / winterBurn).toBeCloseTo(1.6 / 0.6, 5);
  });
});
