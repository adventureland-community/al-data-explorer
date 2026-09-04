import { applyTimelineAura, createTimelineAuraBook } from "../combatTimelineEvents";
import { eventChaseRepositionMs } from "../eventChaseReposition";
import { resolveChaseRepositionMs, WARP_ON_HIT_REPOSITION_MS } from "../monsterCombatUptime";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("eventChaseRepositionMs", () => {
  const G = loadCombatTestG();

  it("falls back when woven stacks are omitted", () => {
    const book = createTimelineAuraBook();
    expect(
      eventChaseRepositionMs({
        G,
        targetMonsterKey: "harpy",
        timelineAuras: book,
        tMs: 0,
        fallbackMs: 1234,
      }),
    ).toBe(1234);
  });

  it("uses base chase when woven stacks are 0 and no tangled aura", () => {
    const book = createTimelineAuraBook();
    expect(
      eventChaseRepositionMs({
        G,
        targetMonsterKey: "harpy",
        timelineAuras: book,
        tMs: 0,
        wovenStacks: 0,
      }),
    ).toBe(WARP_ON_HIT_REPOSITION_MS);
  });

  it("lengthens chase while tangled aura is open on the target", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "tangled", "Tangled", "target", 0, 5000);
    const plain = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: createTimelineAuraBook(),
      tMs: 100,
      wovenStacks: 0,
    });
    const tangled = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: book,
      tMs: 100,
      wovenStacks: 0,
    });
    expect(tangled).toBeGreaterThan(plain);
    expect(tangled).toBe(resolveChaseRepositionMs(G, "harpy", 0, 1));
  });

  it("lengthens chase while frozen aura is open on the target", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "frozen", "Frozen", "target", 0, 5000);
    const plain = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: createTimelineAuraBook(),
      tMs: 100,
      wovenStacks: 0,
    });
    const frozen = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: book,
      tMs: 100,
      wovenStacks: 0,
    });
    expect(frozen).toBeGreaterThan(plain);
    expect(frozen).toBe(resolveChaseRepositionMs(G, "harpy", 0, 0, { frozenUptime: 1 }));
  });

  it("lengthens chase while cursed aura is open on the target", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "cursed", "Cursed", "target", 0, 5000);
    const plain = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: createTimelineAuraBook(),
      tMs: 100,
      wovenStacks: 0,
    });
    const cursed = eventChaseRepositionMs({
      G,
      targetMonsterKey: "harpy",
      timelineAuras: book,
      tMs: 100,
      wovenStacks: 0,
    });
    expect(cursed).toBeGreaterThan(plain);
    expect(cursed).toBe(resolveChaseRepositionMs(G, "harpy", 0, 0, { cursedUptime: 1 }));
  });

  it("ignores tangled when aura window has ended", () => {
    const book = createTimelineAuraBook();
    applyTimelineAura(book, "tangled", "Tangled", "target", 0, 5000);
    expect(
      eventChaseRepositionMs({
        G,
        targetMonsterKey: "harpy",
        timelineAuras: book,
        tMs: 6000,
        wovenStacks: 0,
      }),
    ).toBe(WARP_ON_HIT_REPOSITION_MS);
  });
});
