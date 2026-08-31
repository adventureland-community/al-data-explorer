import { readFileSync } from "fs";
import { join } from "path";

import {
  listCombatPotions,
  listCombatElixirs,
  potionDefByKey,
  potionRestoreOverMs,
  potionRestorePerSecond,
  potionSustainLines,
  resolvePotionSimConfig,
  SHORTCUT_HP_POTION_KEY,
  SHORTCUT_MP_POTION_KEY,
} from "../potionsAndElixirs";
import { estimateTotalDps, monsterToCombatEntity } from "../index";
import { matrixItemAtLevel, resolveCombatStatsFromLoadout } from "../resolveCombatStats";
import { parseCombatSimParams, writeCombatSimParams } from "../../combatSimUrl";

describe("potionsAndElixirs", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("lists shortcut and item potions", () => {
    const pots = listCombatPotions(G);
    expect(pots.some((p) => p.key === SHORTCUT_MP_POTION_KEY)).toBe(true);
    expect(pots.some((p) => p.key === "mpot0")).toBe(true);
    expect(pots.some((p) => p.key === "hpot1")).toBe(true);
  });

  it("mpot0 restores more per second than shortcut MP", () => {
    const shortcut = potionDefByKey(G, SHORTCUT_MP_POTION_KEY)!;
    const mpot0 = potionDefByKey(G, "mpot0")!;
    expect(potionRestorePerSecond(mpot0, G)).toBeGreaterThan(potionRestorePerSecond(shortcut, G));
  });

  it("resolvePotionSimConfig maps legacy assumeMpPotions", () => {
    expect(resolvePotionSimConfig({ assumeMpPotions: true })).toEqual({
      enabled: true,
      mpPotion: SHORTCUT_MP_POTION_KEY,
      hpPotion: null,
      poisoned: false,
    });
  });

  it("resolvePotionSimConfig preserves poisoned flag", () => {
    expect(
      resolvePotionSimConfig({
        potionSim: { enabled: false, mpPotion: null, hpPotion: null, poisoned: true },
      }).poisoned,
    ).toBe(true);
  });

  it("potionSustainLines includes HP and MP when configured", () => {
    const lines = potionSustainLines(G, {
      enabled: true,
      mpPotion: SHORTCUT_MP_POTION_KEY,
      hpPotion: SHORTCUT_HP_POTION_KEY,
    });
    expect(lines).toHaveLength(2);
    expect(lines[0].perSecond).toBeGreaterThan(0);
  });

  it("potionRestoreOverMs scales with duration", () => {
    const def = potionDefByKey(G, SHORTCUT_MP_POTION_KEY)!;
    expect(potionRestoreOverMs(def, 8000, G)).toBeCloseTo(200, 5);
  });

  it("halves restore when poisoned", () => {
    const def = potionDefByKey(G, SHORTCUT_MP_POTION_KEY)!;
    expect(potionRestorePerSecond(def, G, { poisoned: true })).toBeCloseTo(12.5, 5);
  });

  it("poisoned slows player attack frequency from G.conditions.poisoned", () => {
    const data = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const G = data;
    const ranger = { className: "ranger", ...data.classes.ranger };
    const ent = monsterToCombatEntity(data.monsters.ent);
    const gear = { mainhand: matrixItemAtLevel("bow", 0) };
    const stats = resolveCombatStatsFromLoadout({
      characterClass: ranger,
      level: 80,
      gear,
      G,
    });
    const clean = estimateTotalDps(stats, ent, G, gear, { classKey: "ranger" });
    const poisoned = estimateTotalDps(stats, ent, G, gear, {
      classKey: "ranger",
      potionSim: { enabled: false, mpPotion: null, hpPotion: null, poisoned: true },
    });
    expect(poisoned.autoAttackDps / clean.autoAttackDps).toBeCloseTo(0.9, 5);
    expect(poisoned.debuffLines?.some((l) => l.key === "poisoned")).toBe(true);
  });
});

describe("combatSimUrl potion params", () => {
  it("roundtrips potion sim settings", () => {
    const parsed = parseCombatSimParams(
      new URLSearchParams("simPots=1&simMpPot=mpot0&simHpPot=hp"),
    );
    expect(parsed.potionSim).toEqual({
      enabled: true,
      mpPotion: "mpot0",
      hpPotion: SHORTCUT_HP_POTION_KEY,
    });

    const next = new URLSearchParams();
    writeCombatSimParams(next, { potionSim: parsed.potionSim });
    expect(next.get("simPots")).toBe("1");
    expect(next.get("simMpPot")).toBe("mpot0");
    expect(next.get("simHpPot")).toBe("hp");
  });

  it("migrates legacy simMpPots", () => {
    const parsed = parseCombatSimParams(new URLSearchParams("simMpPots=1"));
    expect(parsed.potionSim?.enabled).toBe(true);
    expect(parsed.potionSim?.mpPotion).toBe(SHORTCUT_MP_POTION_KEY);
  });

  it("round-trips simMap for proc multipliers", () => {
    const next = new URLSearchParams();
    writeCombatSimParams(next, { mapKey: "winterland" });
    expect(next.get("simMap")).toBe("winterland");
    expect(parseCombatSimParams(next).mapKey).toBe("winterland");
  });
});
