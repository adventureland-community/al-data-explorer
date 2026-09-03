import {
  attackShareOverlayDescriptor,
  comboOverlayDescriptor,
  dynamicMobbingComboOverlayDescriptor,
  eventAttributionLine,
  fearOverlayDescriptor,
  formulationAbilityLine,
  formulationComboOverlay,
} from "../combatOverlayDescriptors";

describe("combatOverlayDescriptors", () => {
  it("comboOverlayDescriptor returns null when comboMult is 1", () => {
    expect(comboOverlayDescriptor(1, 1)).toBeNull();
  });

  it("dynamicMobbingComboOverlayDescriptor returns ramping combo detail", () => {
    const line = dynamicMobbingComboOverlayDescriptor(1.42, 12, 5);
    expect(line?.key).toBe("combo");
    expect(line?.detail).toContain("pack 5");
    expect(line?.detail).toContain("12 proc hits");
  });

  it("formulationComboOverlay uses ramp detail when dynamic", () => {
    expect(
      formulationComboOverlay({ comboMult: 1.4, dynamic: true, procCount: 8, packSize: 4 }, 12)
        ?.detail,
    ).toContain("pack 4");
    expect(
      formulationComboOverlay({ comboMult: 1.6, dynamic: false, procCount: 0, packSize: 1 }, 2)
        ?.detail,
    ).toContain("2 stacks");
  });

  it("fearOverlayDescriptor returns null when fearMult is 1", () => {
    expect(fearOverlayDescriptor({ targetCount: 1, courageBudget: 0, fear: 0 }, 1)).toBeNull();
  });

  it("attackShareOverlayDescriptor returns null when swing does not beat base hit", () => {
    expect(
      attackShareOverlayDescriptor(
        {
          skillKey: "piercingshot",
          skillLabel: "Piercing Shot",
          perSwingDamage: 50,
          damageBeforeReflection: 50,
          mitigationMult: 1,
          skillDetail: "test",
        },
        100,
      ),
    ).toBeNull();
  });

  it("formulation and event adapters share the same detail copy", () => {
    const descriptor = comboOverlayDescriptor(3, 1.64, " · event sim");
    expect(descriptor).not.toBeNull();
    const form = formulationAbilityLine(descriptor!);
    const event = eventAttributionLine(descriptor!);
    expect(form.detail).toBe(event.detail);
    expect(form.dps).toBe(0);
    expect(event.dps).toBe(0);
  });
});
