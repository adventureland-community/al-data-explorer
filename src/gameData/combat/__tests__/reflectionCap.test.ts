import { readFileSync } from "fs";
import { join } from "path";

import { SERVER_REFLECTION_CAP_DEFAULT } from "../serverCombatOverrides";
import {
  capPlayerReflectionDefault,
  reflectionBuffAdd,
  reflectionBuffCap,
  sustainedPlayerReflection,
} from "../reflectionCap";

describe("reflectionCap", () => {
  const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));

  it("reads Reflective Shield cap and add from G.conditions.reflection", () => {
    expect(SERVER_REFLECTION_CAP_DEFAULT).toBe(30);
    expect(reflectionBuffCap(G)).toBe(50);
    expect(reflectionBuffAdd(G)).toBe(20);
    expect(G.conditions.reflection.cap_reflection).toBe(50);
  });

  it("caps unbuffed reflection at 30", () => {
    expect(capPlayerReflectionDefault(80)).toBe(30);
    expect(sustainedPlayerReflection(80, 0, G)).toBe(30);
    expect(sustainedPlayerReflection(10, 0, G)).toBe(10);
  });

  it("blends buffed and unbuffed caps by Reflective Shield uptime", () => {
    const uptime = 5 / 30;
    // base 0: outside 0, during min(50,20)=20 → 20*uptime
    expect(sustainedPlayerReflection(0, uptime, G)).toBeCloseTo(20 * uptime, 5);
    // base 25: outside 25, during min(50,45)=45
    expect(sustainedPlayerReflection(25, uptime, G)).toBeCloseTo(
      25 * (1 - uptime) + 45 * uptime,
      5,
    );
  });
});
