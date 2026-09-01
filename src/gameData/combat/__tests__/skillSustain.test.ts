import {
  applySkillKillMpGain,
  mentalburstKillMpGain,
  mentalburstSustainLine,
} from "../skillSustain";

describe("mentalburstKillMpGain", () => {
  it("returns null when hit does not kill", () => {
    expect(mentalburstKillMpGain(50, 100)).toBeNull();
  });

  it("returns target HP when damage overkills", () => {
    expect(mentalburstKillMpGain(500, 100)).toBe(100);
  });

  it("returns exact damage when hit equals remaining HP", () => {
    expect(mentalburstKillMpGain(100, 100)).toBe(100);
  });
});

describe("applySkillKillMpGain", () => {
  it("caps MP at pool max", () => {
    const pool = { current: 90, max: 100 };
    applySkillKillMpGain(20, pool);
    expect(pool.current).toBe(100);
  });
});

describe("mentalburstSustainLine", () => {
  it("includes cooldown in formulation detail", () => {
    const line = mentalburstSustainLine({
      mpPerSecond: 10,
      mpPerKill: 100,
      cooldownMs: 5000,
      mode: "formulation",
    });
    expect(line.detail).toContain("5.0s cd");
  });

  it("labels event sim total MP from kills", () => {
    const line = mentalburstSustainLine({
      mpPerSecond: 5,
      mpTotal: 150,
      mode: "event",
    });
    expect(line.detail).toContain("+150 MP total");
    expect(line.detail).toContain("event sim");
  });
});
