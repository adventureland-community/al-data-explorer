import { readFileSync } from "fs";
import { join } from "path";

import { classSignatureSkillSkin, gConditionSkin, gItemSkin } from "../combatSimSettingsSkins";

const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

describe("combatSimSettingsSkins", () => {
  it("uses G.skills skins for class rotation icons", () => {
    expect(classSignatureSkillSkin(G, "warrior")).toBe(G.skills.cleave.skin);
    expect(classSignatureSkillSkin(G, "ranger")).toBe(G.skills.supershot.skin);
    expect(G.positions[classSignatureSkillSkin(G, "warrior") as string]).toBeTruthy();
  });

  it("uses G.conditions / G.items skins when positions exist", () => {
    expect(gConditionSkin(G, "marked")).toBe(G.conditions.marked.skin);
    expect(gConditionSkin(G, "poisoned")).toBe(G.conditions.poisoned.skin);
    expect(gItemSkin(G, "powerglove")).toBe(G.items.powerglove.skin);
    expect(gItemSkin(G, "shadowstone")).toBe(G.items.shadowstone.skin);
  });
});
