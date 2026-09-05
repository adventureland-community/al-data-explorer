import { applyTimelineOnHitProcs } from "../combatTimelineHitProcs";
import { createTargetIncDmgAmpEventSim } from "../targetIncDmgAmpEventSim";
import { applyLivePurifyStrip } from "../combatTimelinePurifyStrip";
import { baseTimelineTickState } from "../testing/makeTimelineTickContext";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import { applyTimelineAura, createTimelineAuraBook } from "../combatTimelineEvents";

describe("applyTimelineOnHitProcs burned tracking", () => {
  const G = loadCombatTestG();

  it("registers burned via onTargetCondition when gear burn procs", () => {
    const amp = createTargetIncDmgAmpEventSim(G, { durationMs: 30_000 });
    const conditions: string[] = [];
    const outcome = applyTimelineOnHitProcs({
      hitDamage: 500,
      t: 0,
      procTarget: { armor: 0, hp: 10_000 },
      burns: [],
      burnAbility: { key: "burn", attr0: 100, unlimited: true },
      G,
      source: { attack: 100, frequency: 1, damage_type: "physical" },
      abilities: {},
      rng: () => 0,
      forcePoison: false,
      abilityTotals: {},
      debuffProcCounts: {},
      onTargetCondition: (key, durationMs) => {
        conditions.push(key);
        amp.onCondition(key, 0, durationMs);
      },
      sugarrushUntil: 0,
      sugarrushDuration: 0,
    });
    expect(outcome.burns.length).toBeGreaterThan(0);
    expect(conditions).toContain("burned");
    expect(amp.activeStripKeysAt(0)).toContain("burned");
  });

  it("lets purify strip counted burned from gear burn tracking", () => {
    const amp = createTargetIncDmgAmpEventSim(G, { durationMs: 30_000 });
    const tickState = baseTimelineTickState({
      timelineAuras: createTimelineAuraBook(),
    });
    const outcome = applyTimelineOnHitProcs({
      hitDamage: 500,
      t: 0,
      procTarget: { armor: 0, hp: 10_000 },
      burns: [],
      burnAbility: { key: "burn", attr0: 100, unlimited: true },
      G,
      source: { attack: 100, frequency: 1, damage_type: "physical" },
      abilities: {},
      rng: () => 0,
      forcePoison: false,
      abilityTotals: {},
      debuffProcCounts: {},
      onTargetCondition: (key, durationMs) => {
        amp.onCondition(key, 0, durationMs);
        applyTimelineAura(tickState.timelineAuras, key, key, "target", 0, durationMs ?? 5000);
      },
      sugarrushUntil: 0,
      sugarrushDuration: 0,
    });
    tickState.burns = outcome.burns;
    const strip = applyLivePurifyStrip(G, tickState, 100, (t) => amp.stripAt(t));
    expect(strip.keys).toContain("burned");
    expect(strip.count).toBeGreaterThanOrEqual(1);
    expect(tickState.burns).toStrictEqual([]);
    expect(amp.activeStripKeysAt(100)).toStrictEqual([]);
  });
});
