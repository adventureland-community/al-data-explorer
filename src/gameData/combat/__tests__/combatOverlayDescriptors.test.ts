import {
  attackShareOverlayDescriptor,
  comboOverlayDescriptor,
  dynamicMobbingComboOverlayDescriptor,
  eventAttributionLine,
  fearOverlayDescriptor,
  formulationAbilityLine,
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
