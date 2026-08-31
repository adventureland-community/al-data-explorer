import { readFileSync } from "fs";
import { join } from "path";

import {
  monsterToCombatEntity,
  monsterToCombatEntityFromG,
  scaleMonsterStatsByLevel,
  SERVER_MONSTER_LEVEL_SCALE,
} from "../index";

describe("monster level scaling", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("leaves level 1 stats unchanged", () => {
    expect(scaleMonsterStatsByLevel({ attack: 100, frequency: 1 }, 1)).toStrictEqual({
      attack: 100,
      frequency: 1,
    });
  });

  it("scales attack and frequency like calculate_monster_stats", () => {
    const level = 5;
    const mlevel = Math.min(level, SERVER_MONSTER_LEVEL_SCALE.levelCap);
    const scaled = scaleMonsterStatsByLevel({ attack: 1000, frequency: 1 }, level);
    expect(scaled.attack).toBe(Math.trunc(1000 * (1 + mlevel * 0.125)));
    expect(scaled.frequency).toBeCloseTo(1 + mlevel * 0.034, 10);
  });

  it("uses softer grow-map multipliers", () => {
    const normal = scaleMonsterStatsByLevel({ attack: 1000, frequency: 1 }, 8);
    const grow = scaleMonsterStatsByLevel({ attack: 1000, frequency: 1 }, 8, { grow: true });
    expect(grow.attack).toBeLessThan(normal.attack);
    expect(grow.frequency).toBeLessThan(normal.frequency);
  });

  it("caps effective level at 12", () => {
    const at12 = scaleMonsterStatsByLevel({ attack: 500, frequency: 1 }, 12);
    const at99 = scaleMonsterStatsByLevel({ attack: 500, frequency: 1 }, 99);
    expect(at99).toStrictEqual(at12);
  });

  it("monsterToCombatEntity applies level option", () => {
    const base = monsterToCombatEntity(G.monsters.goo);
    const leveled = monsterToCombatEntity(G.monsters.goo, { level: 4 });
    expect(leveled.attack).toBeGreaterThan(base.attack);
    expect(leveled.frequency).toBeGreaterThan(base.frequency);
  });

  it("monsterToCombatEntity applies grow option", () => {
    const normal = monsterToCombatEntity(G.monsters.goo, { level: 6 });
    const grow = monsterToCombatEntity(G.monsters.goo, { level: 6, grow: true });
    expect(grow.attack).toBeLessThan(normal.attack);
    expect(grow.frequency).toBeLessThan(normal.frequency);
  });

  it("monsterToCombatEntityFromG respects level", () => {
    const base = monsterToCombatEntityFromG(G, G.monsters.goo);
    const leveled = monsterToCombatEntityFromG(G, G.monsters.goo, { level: 6 });
    expect(leveled.attack).toBeGreaterThan(base.attack);
  });
});
