import { readFileSync } from "fs";
import { join } from "path";

import {
  MSHIELD_MP_RESERVE_SERVER,
  mshieldAbsorbHit,
  mshieldDamagePerMp,
  mshieldBuffLine,
  paladinMshieldEligible,
  simulateMshieldIncomingTimeline,
} from "../mshieldModel";

describe("mshieldDamagePerMp", () => {
  it("matches server level tiers", () => {
    expect(mshieldDamagePerMp(50)).toBe(1.5);
    expect(mshieldDamagePerMp(75)).toBe(1.75);
    expect(mshieldDamagePerMp(80)).toBe(2);
    expect(mshieldDamagePerMp(90)).toBe(2.4);
    expect(mshieldDamagePerMp(100)).toBe(3);
  });
});

describe("mshieldAbsorbHit", () => {
  it("fully absorbs small hits at level 80", () => {
    const result = mshieldAbsorbHit(500, 10_000, 80);
    expect(result.hpDamage).toBe(0);
    expect(result.hpAbsorbed).toBe(500);
    expect(result.mpSpent).toBe(250);
    expect(result.mpAfter).toBe(9750);
  });

  it("partially absorbs when shield capacity is exceeded", () => {
    const mp = 10_000;
    const maxHp = Math.ceil((mp - MSHIELD_MP_RESERVE_SERVER) * 2);
    const result = mshieldAbsorbHit(maxHp + 400, mp, 80);
    expect(result.hpDamage).toBe(400);
    expect(result.mpAfter).toBe(MSHIELD_MP_RESERVE_SERVER);
    expect(result.mpSpent).toBe(mp - MSHIELD_MP_RESERVE_SERVER);
  });

  it("passes damage through when MP at reserve", () => {
    const result = mshieldAbsorbHit(500, MSHIELD_MP_RESERVE_SERVER, 80);
    expect(result.hpDamage).toBe(500);
    expect(result.mpSpent).toBe(0);
  });
});

describe("simulateMshieldIncomingTimeline", () => {
  it("extends survival when autos are fully absorbed", () => {
    const sim = simulateMshieldIncomingTimeline({
      hits: [{ key: "auto", damage: 100, intervalMs: 500 }],
      playerHp: 1000,
      playerMp: 500_000,
      playerLevel: 80,
      maxDurationMs: 60_000,
    });
    expect(sim.avgHpDps).toBe(0);
    expect(sim.hpAbsorbedPerSec).toBeGreaterThan(0);
    expect(sim.secondsToDeath).toBeNull();
  });

  it("eventually breaks shield and deals HP damage", () => {
    const sim = simulateMshieldIncomingTimeline({
      hits: [{ key: "auto", damage: 500, intervalMs: 100 }],
      playerHp: 500,
      playerMp: 1000,
      playerLevel: 80,
      maxDurationMs: 60_000,
    });
    expect(sim.secondsToDeath).not.toBeNull();
    expect(sim.avgHpDps).toBeGreaterThan(0);
  });

  it("MP regen extends shield during timeline sim", () => {
    const simNoPot = simulateMshieldIncomingTimeline({
      hits: [{ key: "auto", damage: 500, intervalMs: 200 }],
      playerHp: 5000,
      playerMp: 3000,
      playerLevel: 80,
      maxDurationMs: 30_000,
    });
    const simWithPot = simulateMshieldIncomingTimeline({
      hits: [{ key: "auto", damage: 500, intervalMs: 200 }],
      playerHp: 5000,
      playerMp: 3000,
      playerLevel: 80,
      maxDurationMs: 30_000,
      mpRegenPerSec: 25,
      playerMaxMp: 3000,
    });
    expect(simWithPot.avgHpDps).toBeLessThanOrEqual(simNoPot.avgHpDps);
    expect(
      simWithPot.secondsToDeath == null ||
        (simWithPot.secondsToDeath ?? 0) >= (simNoPot.secondsToDeath ?? 0),
    ).toBe(true);
  });
});

describe("mshield G helpers", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("reads mshield label from G.conditions", () => {
    expect(mshieldBuffLine(G, "test").label).toBe("Mana Shield");
  });

  it("detects paladin mshield skill", () => {
    expect(paladinMshieldEligible(G, "paladin")).toBe(true);
    expect(paladinMshieldEligible(G, "mage")).toBe(false);
  });
});
