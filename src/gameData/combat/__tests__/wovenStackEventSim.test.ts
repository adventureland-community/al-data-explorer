import {
  applyWovenProc,
  createWovenStackState,
  wovenDebuffDetail,
  wovenSpeedAt,
  wovenStacksAt,
} from "../wovenStackEventSim";
import { wovenTotalSpeedDelta } from "../gConditions";
import { loadCombatTestG } from "../testing/combatTestFixtures";

describe("woven stack event sim", () => {
  const G = loadCombatTestG();

  it("starts at 1 stack and increments while active", () => {
    const state = createWovenStackState();
    applyWovenProc(G, state, 0, undefined, true);
    expect(wovenStacksAt(state, 0)).toBe(1);
    applyWovenProc(G, state, 100, undefined, true);
    expect(wovenStacksAt(state, 100)).toBe(2);
    expect(wovenSpeedAt(state, 100, G)).toBe(wovenTotalSpeedDelta(2, G));
  });

  it("resets to 1 stack after duration expires", () => {
    const state = createWovenStackState();
    applyWovenProc(G, state, 0, undefined, true);
    applyWovenProc(G, state, 100, undefined, true);
    const expireAt = state.until + 1;
    applyWovenProc(G, state, expireAt, undefined, true);
    expect(wovenStacksAt(state, expireAt)).toBe(1);
  });

  it("caps monster stacks at 20", () => {
    const state = createWovenStackState();
    for (let i = 0; i < 25; i++) {
      applyWovenProc(G, state, i, undefined, true);
    }
    expect(wovenStacksAt(state, 20)).toBe(20);
    expect(wovenDebuffDetail(20, 25, G)).toContain("−3/stack");
  });
});
