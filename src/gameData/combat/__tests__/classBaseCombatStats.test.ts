import { readFileSync } from "fs";
import { join } from "path";
import { resolveCombatStatsFromLoadout } from "../resolveCombatStats";

describe("class base combat stats from G.classes", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("seeds ranger armor/resistance/pnresistance/speed/hp/mp from class def like server", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear: {},
      G,
    });
    // Class armor 10 + str-derived; must exceed str-only (no class base).
    const strOnlyArmor = Math.min(stats.str ?? 0, 160) + Math.max(0, (stats.str ?? 0) - 160) * 0.25;
    expect(stats.armor ?? 0).toBeGreaterThan(strOnlyArmor);
    expect((stats.armor ?? 0) - strOnlyArmor).toBeCloseTo(G.classes.ranger.armor, 5);

    const intOnlyRes = Math.min(stats.int ?? 0, 180) + Math.max(0, (stats.int ?? 0) - 180) * 0.25;
    expect((stats.resistance ?? 0) - intOnlyRes).toBeCloseTo(G.classes.ranger.resistance, 5);

    expect(stats.pnresistance).toBe(G.classes.ranger.pnresistance);
    expect(stats.speed ?? 0).toBeGreaterThan(G.classes.ranger.speed);
    expect(stats.hp ?? 0).toBeGreaterThan(G.classes.ranger.hp);
    expect(stats.mp ?? 0).toBeGreaterThan(G.classes.ranger.mp);
  });
});
