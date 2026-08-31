import { readFileSync } from "fs";
import { join } from "path";

import { estimateSkillRotationDps } from "../skillRotationDps";
import { monsterToCombatEntity, resolveCombatStatsFromLoadout, matrixItemAtLevel } from "../index";

describe("skillRotationDps", () => {
  const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
  const G = data;
  const ent = monsterToCombatEntity(data.monsters.ent);

  it("does not flag attack-share multi skills as unsimulated", () => {
    const ranger = { className: "ranger", ...data.classes.ranger };
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const rotation = estimateSkillRotationDps(stats, ent, G, {
      classKey: "ranger",
      playerLevel: 80,
      mainhandWtype: "bow",
      splashTargetCount: 2,
      useSkillRotation: true,
    });
    expect(rotation.unsimulated.some((u) => u.key === "skill:3shot")).toBe(false);
    expect(rotation.unsimulated.some((u) => u.key === "skill:5shot")).toBe(false);
  });
});
