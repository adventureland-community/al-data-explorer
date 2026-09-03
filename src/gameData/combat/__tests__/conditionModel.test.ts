import { readFileSync } from "fs";
import { join } from "path";
import {
  applyBurnProc,
  burnTickDamage,
  burnTicksInDuration,
  burnTotalDamageFromProc,
  onHitConditionAppliesForKey,
} from "../conditionModel";
import { collectSplashHitStats, splashRadiusFromIntensity } from "../abilityProc";
import { damageMultiplier } from "../damageMultiplier";
import { estimateHitDamage } from "../estimateHitDamage";
import { expectedCompleteAttackMitigatedDamage } from "../completeAttackDamage";
import { estimateIncomingDps, monsterToCombatEntity } from "../index";

describe("conditionModel burn", () => {
  it("tick damage is ceil(intensity/5)", () => {
    expect(burnTickDamage(100)).toBe(20);
    expect(burnTickDamage(101)).toBe(21);
  });

  it("full burn window has 23 ticks at 210ms interval", () => {
    expect(burnTicksInDuration(5000)).toBe(23);
  });

  it("burn total scales with hit damage", () => {
    const small = burnTotalDamageFromProc(50);
    const large = burnTotalDamageFromProc(200);
    expect(large).toBeGreaterThan(small);
    expect(small).toBe(burnTickDamage(50) * 23);
  });

  it("skips burn when expected hit is lethal (server target.hp > attack)", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const lethal = burnTotalDamageFromProc(500, { G, target: { hp: 100 } });
    const nonLethal = burnTotalDamageFromProc(50, { G, target: { hp: 100 } });
    expect(lethal).toBe(0);
    expect(nonLethal).toBeGreaterThan(0);
  });

  it("firesistance reduces expected burn via land chance, not scaled new hit", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    expect(G.conditions.burned.defense).toBe("firesistance");
    const plain = burnTotalDamageFromProc(200, { G, target: { firesistance: 0 } });
    const resisted = burnTotalDamageFromProc(200, { G, target: { firesistance: 30 } });
    expect(plain).toBe(burnTickDamage(200) * 23);
    expect(resisted / plain).toBeCloseTo(0.7, 5);
  });

  it("applyBurnProc stacks with FR scaling existing intensity only", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const alwaysLand = () => 0;
    const first = applyBurnProc([], 200, false, { firesistance: 30 }, G, alwaysLand);
    expect(first[0]?.intensity).toBe(200);

    const stacked = applyBurnProc(first, 200, false, { firesistance: 30 }, G, alwaysLand);
    // max(200, trunc(0.7*200/3 + 200)) = max(200, trunc(46.666+200)) = 246
    expect(stacked[0]?.intensity).toBe(246);

    const wrongOldStyle = Math.floor(200 / 3) + 200 * 0.7;
    expect(stacked[0]?.intensity).not.toBe(wrongOldStyle);
  });

  it("applyBurnProc extends duration when restacking (server divider 3)", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const alwaysLand = () => 0;
    const first = applyBurnProc([], 200, false, { firesistance: 0 }, G, alwaysLand);
    expect(first[0]?.msRemaining).toBeGreaterThan(0);
    const stacked = applyBurnProc(first, 200, false, { firesistance: 0 }, G, alwaysLand);
    expect(stacked[0]?.msRemaining).toBeGreaterThanOrEqual(first[0]?.msRemaining ?? 0);
  });

  it("applyBurnProc respects firesistance resist roll", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const alwaysResist = () => 0.99;
    const burns = applyBurnProc([], 200, false, { firesistance: 50 }, G, alwaysResist);
    expect(burns).toStrictEqual([]);
  });

  it("fireroamer burn incoming drops with player firesistance", () => {
    const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
    const fireroamer = monsterToCombatEntity(G.monsters.fireroamer);
    const player = {
      attack: 100,
      frequency: 1,
      damage_type: "physical" as const,
      armor: 0,
      resistance: 0,
      hp: 5000,
      firesistance: 0,
    };
    const plain = estimateIncomingDps(fireroamer, player, {
      G,
      abilities: G.monsters.fireroamer.abilities,
    });
    const fr = estimateIncomingDps(
      fireroamer,
      { ...player, firesistance: 30 },
      {
        G,
        abilities: G.monsters.fireroamer.abilities,
      },
    );
    const plainBurn = plain.abilityLines?.find((l) => l.key === "mability:burn")?.dps ?? 0;
    const frBurn = fr.abilityLines?.find((l) => l.key === "mability:burn")?.dps ?? 0;
    expect(plainBurn).toBeGreaterThan(0);
    expect(frBurn / plainBurn).toBeCloseTo(0.7, 5);
  });
});

describe("onHitConditionAppliesForKey", () => {
  it("woven exempt from lethal guard; other debuffs require non-lethal hit", () => {
    expect(onHitConditionAppliesForKey("woven", 500, 100)).toBe(true);
    expect(onHitConditionAppliesForKey("poisoned", 500, 100)).toBe(false);
    expect(onHitConditionAppliesForKey("frozen", 50, 100)).toBe(true);
    expect(onHitConditionAppliesForKey("stunned", 500, 100)).toBe(false);
  });
});

describe("estimateHitDamage crit", () => {
  it("uses expected crit multiplier before mitigation semantics", () => {
    const source = {
      attack: 100,
      frequency: 1,
      damage_type: "physical" as const,
      crit: 50,
      critdamage: 100,
    };
    const target = { armor: 0, resistance: 0 };
    const { damage } = estimateHitDamage(source, target);
    // 50% crit at 3x → E[mult] = 1 + 0.5 * 2 = 2.0, then E[complete_attack] over variance
    expect(damage).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 200,
        comboMult: 1,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }),
    );
  });
});

describe("splash mitigation", () => {
  it("scales splash with primary hit damage and defense-only mitigation", () => {
    const primaryHit = 800;
    const stats = collectSplashHitStats(
      { damage_type: "magical" },
      { resistance: 100 },
      [{ key: "blast", label: "Blast", intensity: 40 }],
      primaryHit,
    );
    const mult = damageMultiplier(100);
    expect(stats[0].damagePerTarget).toBeCloseTo((primaryHit * mult * 40) / 100, 4);
  });

  it("splash factor is zero when primary hit is zero", () => {
    const stats = collectSplashHitStats(
      { damage_type: "magical" },
      { resistance: 100 },
      [{ key: "blast", label: "Blast", intensity: 40 }],
      0,
    );
    expect(stats[0].damagePerTarget).toBe(0);
  });

  it("splash radius matches server intensity / 3.6", () => {
    expect(splashRadiusFromIntensity(36)).toBeCloseTo(10, 5);
    expect(splashRadiusFromIntensity(72)).toBeCloseTo(20, 5);
    const stats = collectSplashHitStats(
      { damage_type: "physical" },
      { armor: 0 },
      [{ key: "explosion", label: "Explosion", intensity: 36 }],
      100,
    );
    expect(stats[0].radius).toBeCloseTo(10, 5);
  });
});
