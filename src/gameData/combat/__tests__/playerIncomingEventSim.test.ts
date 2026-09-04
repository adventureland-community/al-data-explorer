import { createPlayerIncomingEventSim } from "../playerIncomingEventSim";
import { monsterToCombatEntityFromG } from "../index";
import { loadCombatTestG } from "../testing/combatTestFixtures";
import type { MonsterAbilityDef } from "../monsterAbilityIncoming";

describe("player incoming event sim composite", () => {
  const G = loadCombatTestG();

  it("composes putrid and poisonous debuff lines", () => {
    const purple = monsterToCombatEntityFromG(G, G.monsters.gpurplepro);
    const scorpio = monsterToCombatEntityFromG(G, G.monsters.bscorpion);
    const player = {
      attack: 100,
      frequency: 2,
      damage_type: "physical" as const,
      armor: 200,
      hp: 5000,
    };
    const purpleSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "gpurplepro",
      monsterAbilities: G.monsters.gpurplepro.abilities as Record<string, MonsterAbilityDef>,
      monster: purple,
      player,
    });
    const scorpioSim = createPlayerIncomingEventSim(G, {
      targetMonsterKey: "bscorpion",
      monster: scorpio,
      player,
    });
    expect(purpleSim).not.toBeNull();
    expect(scorpioSim).not.toBeNull();
    purpleSim!.onPlayerProcHit(1000);
    expect(purpleSim!.debuffLines(G).some((l) => l.key === "cursed")).toBe(true);
    scorpioSim!.onMonsterAttack(0);
    expect(scorpioSim!.debuffLines(G).some((l) => l.key === "poisoned")).toBe(true);
    expect(scorpioSim!.playerDebuffAurasAt(0).some((a) => a.key === "poisoned")).toBe(true);
    purpleSim!.onPlayerProcHit(1000);
    expect(purpleSim!.playerDebuffAurasAt(1000).some((a) => a.key === "cursed")).toBe(true);
  });

  it("returns null when monster has no player debuff sources", () => {
    expect(createPlayerIncomingEventSim(G, { targetMonsterKey: "ent" })).toBeNull();
  });
});
