import { channelMpForSkillCast } from "../skillMpChannel";

describe("channelMpForSkillCast", () => {
  it("returns channel MP for cburst after upfront cost", () => {
    expect(channelMpForSkillCast("cburst", 500)).toBe(420);
  });

  it("returns full MP pool for burst", () => {
    expect(channelMpForSkillCast("burst", 500)).toBe(500);
  });

  it("returns undefined for non-ratio skills", () => {
    expect(channelMpForSkillCast("cleave", 500)).toBeUndefined();
  });
});
