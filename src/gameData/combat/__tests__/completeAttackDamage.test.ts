import {
  completeAttackMitigatedDamage,
  critDamageMultiplier,
  expectedCompleteAttackMitigatedDamage,
  resolveSkillCompleteAttackHit,
  buildFormulationAutoCompleteAttack,
  formulationAutoHitWithStack,
} from "../completeAttackDamage";
import { damageMultiplier, mitigationMultiplier } from "../damageMultiplier";
import { estimateHitDamage } from "../estimateHitDamage";

describe("completeAttackDamage", () => {
  it("matches server ceil ordering: crit before mitigation", () => {
    const mitigationMult = 0.55;
    const preComboAttack = 57 * critDamageMultiplier({ critdamage: 0 });
    const withCeil = completeAttackMitigatedDamage({
      preComboAttack,
      comboMult: 1,
      variance: 1,
      mitigationMult,
      forMult: 1,
      critApplied: true,
    });
    const withoutCritCeil = completeAttackMitigatedDamage({
      preComboAttack: 57,
      comboMult: 1,
      variance: 1,
      mitigationMult,
      forMult: 1,
    });
    const critAfterMitigation = Math.ceil(
      Math.ceil(57 * mitigationMult) * critDamageMultiplier({ critdamage: 0 }),
    );
    expect(withCeil).toBe(Math.ceil(Math.ceil(57 * 2) * mitigationMult));
    expect(withCeil).not.toBe(critAfterMitigation);
    expect(withCeil).toBeGreaterThan(withoutCritCeil);
  });

  it("estimateHitDamage applies expected crit before mitigation", () => {
    const source = {
      attack: 100,
      frequency: 1,
      damage_type: "physical" as const,
      crit: 100,
      critdamage: 0,
    };
    const target = { armor: 400, resistance: 0 };
    const mitigated = damageMultiplier(400);
    const { damage } = estimateHitDamage(source, target, { expectedEvasion: false });
    expect(damage).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 200,
        comboMult: 1,
        mitigationMult: mitigated,
        forMult: 1,
        ampMult: 1,
      }),
    );
    expect(damage).not.toBeCloseTo(200 * mitigated, 5);
  });

  it("1hp targets collapse to 2 on crit", () => {
    expect(
      completeAttackMitigatedDamage({
        preComboAttack: 9999,
        comboMult: 1,
        variance: 1,
        mitigationMult: 0.1,
        forMult: 1,
        oneHp: true,
        critApplied: true,
      }),
    ).toBe(2);
    expect(
      completeAttackMitigatedDamage({
        preComboAttack: 9999,
        comboMult: 1,
        variance: 1,
        mitigationMult: 0.1,
        forMult: 1,
        oneHp: true,
        critApplied: false,
      }),
    ).toBe(1);
  });

  it("applies combo before mitigation ceil", () => {
    const mit = 0.55;
    const comboBefore = completeAttackMitigatedDamage({
      preComboAttack: 57,
      comboMult: 1.6,
      variance: 1,
      mitigationMult: mit,
      forMult: 1,
    });
    const comboAfter =
      completeAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1,
        variance: 1,
        mitigationMult: mit,
        forMult: 1,
      }) * 1.6;
    expect(comboBefore).toBe(Math.ceil(Math.ceil(57 * 1.6) * mit));
    expect(comboBefore).not.toBe(comboAfter);
  });

  it("skill hits use complete_attack combo-before-mitigation", () => {
    const target = { armor: 400 };
    const source = { apiercing: 0 };
    const mit = mitigationMultiplier({ damage_type: "physical", apiercing: 0 }, target);
    const hit = resolveSkillCompleteAttackHit({
      firstAttack: 57,
      damageType: "physical",
      source,
      target,
      rng: () => 0.5,
      procs: true,
      mode: { kind: "event", comboMult: 1.6, ampMult: 1, rogueStackBonus: 0 },
    });
    expect(hit).toBe(
      completeAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1.6,
        variance: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const afterMitigation =
      completeAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1,
        variance: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }) * 1.6;
    expect(hit).not.toBe(afterMitigation);
  });

  it("event proccing skill 1hp crit is 2", () => {
    expect(
      resolveSkillCompleteAttackHit({
        firstAttack: 9999,
        damageType: "physical",
        source: { crit: 100 },
        target: { armor: 9999, "1hp": true },
        rng: () => 0,
        procs: true,
        mode: { kind: "event", comboMult: 1.6, ampMult: 2, rogueStackBonus: 0 },
      }),
    ).toBe(2);
  });

  it("formulation proccing skill 1hp uses expected crit", () => {
    expect(
      resolveSkillCompleteAttackHit({
        firstAttack: 9999,
        damageType: "physical",
        source: { crit: 50 },
        target: { "1hp": true },
        rng: () => 0.5,
        procs: true,
        mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 0 },
      }),
    ).toBeCloseTo(1.5, 5);
  });

  it("adds rogue stack before combo ceil on event skill hits", () => {
    const stacked = resolveSkillCompleteAttackHit({
      firstAttack: 57,
      damageType: "physical",
      source: {},
      target: { armor: 0 },
      rng: () => 0.5,
      procs: false,
      mode: { kind: "event", comboMult: 1.6, ampMult: 1, rogueStackBonus: 3 },
    });
    expect(stacked).toBe(
      completeAttackMitigatedDamage({
        preComboAttack: 60,
        comboMult: 1.6,
        variance: 1,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const postMitigationStack =
      completeAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1.6,
        variance: 1,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }) + 3;
    expect(stacked).not.toBe(postMitigationStack);
  });

  it("adds rogue stack before combo ceil on formulation skill hits", () => {
    const target = { armor: 400 };
    const mit = mitigationMultiplier({ damage_type: "physical", apiercing: 0 }, target);
    const stacked = resolveSkillCompleteAttackHit({
      firstAttack: 57,
      damageType: "physical",
      source: {},
      target,
      rng: () => 0.5,
      procs: false,
      mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 3 },
    });
    expect(stacked).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 60,
        comboMult: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const postMitigationStack =
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }) + 3;
    expect(stacked).not.toBe(postMitigationStack);
  });

  it("formulation proccing skills apply combo before mitigation ceil", () => {
    const target = { armor: 400 };
    const mit = mitigationMultiplier({ damage_type: "physical", apiercing: 0 }, target);
    const stacked = resolveSkillCompleteAttackHit({
      firstAttack: 57,
      damageType: "physical",
      source: {},
      target,
      rng: () => 0.5,
      procs: true,
      mode: { kind: "formulation", comboMult: 1.6, rogueStackBonus: 0 },
    });
    expect(stacked).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1.6,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const postMitigationCombo =
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }) * 1.6;
    expect(stacked).not.toBe(postMitigationCombo);
  });

  it("formulation auto stack uses complete_attack ceil not post-mitigation add", () => {
    const baseline = expectedCompleteAttackMitigatedDamage({
      preComboAttack: 57,
      comboMult: 1,
      mitigationMult: 1,
      forMult: 1,
      ampMult: 1,
    });
    const auto = buildFormulationAutoCompleteAttack({
      source: { attack: 57, frequency: 1, damage_type: "physical" },
      target: { armor: 0 },
      comboMult: 1.6,
      mitigationMult: 1,
      autoHitDamage: baseline,
      expectedCrit: false,
    });
    expect(formulationAutoHitWithStack(auto, 0)).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 57,
        comboMult: 1.6,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const stacked = formulationAutoHitWithStack(auto, 3);
    expect(stacked).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 60,
        comboMult: 1.6,
        mitigationMult: 1,
        forMult: 1,
        ampMult: 1,
      }),
    );
    expect(stacked).not.toBe(baseline * 1.6 + 3);
  });

  it("formulation expected damage differs from variance=1 ceil when bias matters", () => {
    const atMid = completeAttackMitigatedDamage({
      preComboAttack: 57,
      comboMult: 1.6,
      variance: 1,
      mitigationMult: 1,
      forMult: 1,
      ampMult: 1,
    });
    const expected = expectedCompleteAttackMitigatedDamage({
      preComboAttack: 57,
      comboMult: 1.6,
      mitigationMult: 1,
      forMult: 1,
      ampMult: 1,
    });
    expect(expected).not.toBe(atMid);
  });

  it("pure skill damage is ceil(first_attack) ignoring combo and variance", () => {
    expect(
      resolveSkillCompleteAttackHit({
        firstAttack: 10.2,
        damageType: "pure",
        source: { crit: 100 },
        target: { armor: 800, incdmgamp: 50 },
        rng: () => 0,
        procs: false,
        mode: { kind: "event", comboMult: 1.6, ampMult: 2, rogueStackBonus: 0 },
      }),
    ).toBe(Math.ceil(10.2));
  });

  it("fixed-damage skills apply attacker pierce like commence_attack info copy", () => {
    const armor = 400;
    const ap = 100;
    // Server: defense - attacker.pierce - info.pierce (= 2× AP when info copies attacker).
    const mit = damageMultiplier(armor - 2 * ap);
    const hit = resolveSkillCompleteAttackHit({
      firstAttack: 200,
      damageType: "physical",
      source: { apiercing: ap },
      target: { armor },
      rng: () => 0.5,
      procs: true,
      mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 0 },
    });
    expect(hit).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 200,
        comboMult: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const bare = resolveSkillCompleteAttackHit({
      firstAttack: 200,
      damageType: "physical",
      source: {},
      target: { armor },
      rng: () => 0.5,
      procs: true,
      mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 0 },
    });
    expect(hit).toBeGreaterThan(bare);
  });

  it("magical ratio skills apply attacker rpiercing like commence_attack info copy", () => {
    const resistance = 400;
    const rp = 100;
    const mit = damageMultiplier(resistance - 2 * rp);
    const hit = resolveSkillCompleteAttackHit({
      firstAttack: 1000,
      damageType: "magical",
      source: { rpiercing: rp },
      target: { resistance },
      rng: () => 0.5,
      procs: false,
      mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 0 },
    });
    expect(hit).toBe(
      expectedCompleteAttackMitigatedDamage({
        preComboAttack: 1000,
        comboMult: 1,
        mitigationMult: mit,
        forMult: 1,
        ampMult: 1,
      }),
    );
    const bare = resolveSkillCompleteAttackHit({
      firstAttack: 1000,
      damageType: "magical",
      source: {},
      target: { resistance },
      rng: () => 0.5,
      procs: false,
      mode: { kind: "formulation", comboMult: 1, rogueStackBonus: 0 },
    });
    expect(hit).toBeGreaterThan(bare);
  });
});
