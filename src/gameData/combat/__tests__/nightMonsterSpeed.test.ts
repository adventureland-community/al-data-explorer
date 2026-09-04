import { readFileSync } from "fs";
import { join } from "path";

import {
  SERVER_NIGHT_MONSTER_SPEED_MULT,
  applyServerNightMonsterSpeed,
} from "../serverCombatOverrides";
import {
  WARP_ON_HIT_REPOSITION_MS,
  monsterCombatChargeSpeed,
  resolveChaseRepositionMs,
  resolveMonsterChaseUptime,
  buildMonsterChaseUptimeInput,
} from "../monsterCombatUptime";

describe("night schedule monster speed", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("ceils speed ×0.7 like calculate_monster_stats", () => {
    expect(SERVER_NIGHT_MONSTER_SPEED_MULT).toBe(0.7);
    expect(applyServerNightMonsterSpeed(100)).toBe(70);
    expect(applyServerNightMonsterSpeed(51)).toBe(36);
  });

  it("lengthens warp/escapist chase when night is assumed", () => {
    const day = resolveChaseRepositionMs(G, "harpy", 0, 0);
    const night = resolveChaseRepositionMs(G, "harpy", 0, 0, { assumeNightSchedule: true });
    expect(day).toBe(WARP_ON_HIT_REPOSITION_MS);
    expect(night).toBeGreaterThan(day);
    const charge = monsterCombatChargeSpeed(G, "harpy");
    expect(night).toBeCloseTo(
      WARP_ON_HIT_REPOSITION_MS * (charge / applyServerNightMonsterSpeed(charge)),
      5,
    );
  });

  it("lowers chase uptime multiplier vs escapist at night", () => {
    const day = resolveMonsterChaseUptime(
      buildMonsterChaseUptimeInput(G, {
        targetMonsterKey: "tinyp",
        classKey: "mage",
        gear: { mainhand: { name: "staff" } },
        hitFrequency: 1,
      }),
    );
    const night = resolveMonsterChaseUptime(
      buildMonsterChaseUptimeInput(G, {
        targetMonsterKey: "tinyp",
        classKey: "mage",
        gear: { mainhand: { name: "staff" } },
        hitFrequency: 1,
        assumeNightSchedule: true,
      }),
    );
    expect(day.escapistActive).toBe(true);
    expect(night.repositionMs).toBeGreaterThan(day.repositionMs);
    expect(night.chaseUptimeMult).toBeLessThan(day.chaseUptimeMult);
  });

  it("applies tangled after night so the set_speed cap is not night-scaled", () => {
    const charge = monsterCombatChargeSpeed(G, "harpy");
    expect(charge).toBeGreaterThan(24);
    const cap = G.conditions.tangled.set_speed;
    expect(cap).toBe(24);

    const nightTangled = resolveChaseRepositionMs(G, "harpy", 0, 1, {
      assumeNightSchedule: true,
    });
    // Server: night then min(speed, 24) → effective 24, not ceil(24*0.7)=17.
    expect(nightTangled).toBeCloseTo(WARP_ON_HIT_REPOSITION_MS * (charge / cap), 5);

    const wrongOrderWouldBe = WARP_ON_HIT_REPOSITION_MS * (charge / Math.ceil(cap * 0.7));
    expect(nightTangled).toBeLessThan(wrongOrderWouldBe);
  });
});
