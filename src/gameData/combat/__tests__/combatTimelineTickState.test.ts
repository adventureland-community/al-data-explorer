import { processDueTimelineAutoAttacks } from "../combatTimelineAutoAttacks";
import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import {
  baseTimelineTickState,
  makeTimelineTickContext,
} from "../testing/makeTimelineTickContext";

describe("timeline tick state", () => {
  it("shares rogueHitIndex across skill casts and autos in one tick", () => {
    const tickState = baseTimelineTickState({ nextSkillAt: { testskill: 0 } });

    const skillSource = { attack: 500, frequency: 1, damage_type: "physical" as const };
    const ctx = makeTimelineTickContext({
      source: skillSource,
      skillSource,
      options: { classKey: "rogue" },
      timedSkills: [
        {
          key: "testskill",
          label: "test",
          cooldownMs: 1000,
          procs: false,
          rollDamage: () => 100,
        },
      ],
      attackBeforeMitigationBase: 500,
      attackBeforeMitigation: 500,
      baseAutoHit: 50,
      scaledBaseHit: 50,
    });

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.rogueHitIndex).toBe(1);
    processDueTimelineAutoAttacks(0, tickState, ctx);
    expect(tickState.rogueHitIndex).toBe(2);
    expect(tickState.hits).toBeGreaterThan(0);
  });
});
