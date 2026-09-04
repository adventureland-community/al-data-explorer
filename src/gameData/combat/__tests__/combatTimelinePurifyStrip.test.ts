import { createTimelineAuraBook, applyTimelineAura } from "../combatTimelineEvents";
import { applyLivePurifyStrip } from "../combatTimelinePurifyStrip";
import { createTargetIncDmgAmpEventSim } from "../targetIncDmgAmpEventSim";
import { createWovenStackState, applyWovenProc } from "../wovenStackEventSim";
import { baseTimelineTickState, makeTimelineTickContext } from "../testing/makeTimelineTickContext";
import { processTimelineSkillCasts } from "../combatTimelineSkillCasts";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("applyLivePurifyStrip", () => {
  const G = loadCombatTestG();

  it("strips tracked marked and ends the target aura", () => {
    const amp = createTargetIncDmgAmpEventSim(G, { assumeMarked: true, durationMs: 30_000 });
    const tickState = baseTimelineTickState();
    applyTimelineAura(tickState.timelineAuras, "marked", "Marked", "target", 0, 30_000);
    expect(amp.incDmgAmpMultAt(1000)).toBeGreaterThan(1);

    const strip = applyLivePurifyStrip(G, tickState, 1000, (t) => amp.stripAt(t));
    expect(strip.keys).toContain("marked");
    expect(strip.count).toBe(1);
    expect(amp.incDmgAmpMultAt(1000)).toBe(1);
    expect(tickState.timelineAuras.open.marked).toBeUndefined();
  });

  it("strips burns and woven parallel state", () => {
    const amp = createTargetIncDmgAmpEventSim(G, { durationMs: 30_000 });
    const tickState = baseTimelineTickState({
      burns: [
        {
          intensity: 100,
          msRemaining: 5000,
          msUntilNextTick: 200,
          tickIntervalMs: 200,
        },
      ],
      targetWoven: createWovenStackState(),
    });
    applyWovenProc(G, tickState.targetWoven, 0, undefined, true);
    applyTimelineAura(tickState.timelineAuras, "burned", "Burned", "target", 0, 5000);
    applyTimelineAura(tickState.timelineAuras, "woven", "Woven", "target", 0, 5000);

    const strip = applyLivePurifyStrip(G, tickState, 100, (t) => amp.stripAt(t));
    expect([...strip.keys].sort()).toStrictEqual(["burned", "woven"].sort());
    expect(tickState.burns).toStrictEqual([]);
    expect(tickState.targetWoven.stacks).toBe(0);
  });
});

describe("event purify live strip damage", () => {
  const G = loadCombatTestG();

  it("adds +400 per live stripped condition on landed purify", () => {
    const { purify } = G.skills;
    const amp = createTargetIncDmgAmpEventSim(G, { assumeMarked: true, durationMs: 30_000 });
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      timedSkills: [
        {
          key: "purify",
          label: purify.name ?? "purify",
          cooldownMs: purify.cooldown ?? 1000,
          procs: false,
          castMp: 0,
          rollDamage: () => 2000,
        },
      ],
      purifyStripTrackedAt: (t) => amp.stripAt(t),
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({
      nextSkillAt: { purify: 0 },
      timelineAuras: createTimelineAuraBook(),
    });
    applyTimelineAura(tickState.timelineAuras, "marked", "Marked", "target", 0, 30_000);

    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(2400);
    expect(amp.incDmgAmpMultAt(0)).toBe(1);
  });

  it("adds manual strip slider on top of live strips", () => {
    const { purify } = G.skills;
    const amp = createTargetIncDmgAmpEventSim(G, { durationMs: 30_000 });
    const ctx = makeTimelineTickContext({
      source: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      skillSource: { attack: 100, frequency: 1, damage_type: "physical", range: 32 },
      options: { targetStripConditionCount: 2 },
      timedSkills: [
        {
          key: "purify",
          label: purify.name ?? "purify",
          cooldownMs: purify.cooldown ?? 1000,
          procs: false,
          castMp: 0,
          rollDamage: () => 2000,
        },
      ],
      purifyStripTrackedAt: (t) => amp.stripAt(t),
      rng: () => 0.9,
    });
    const tickState = baseTimelineTickState({ nextSkillAt: { purify: 0 } });
    processTimelineSkillCasts(0, tickState, ctx);
    expect(tickState.abilityDamage).toBe(2800);
  });
});
