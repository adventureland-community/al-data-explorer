import { readFileSync } from "fs";
import { join } from "path";
import { fireEvent, render, screen } from "@testing-library/react";

import { GDataContext } from "../../GDataContext";
import { CombatSimPanel } from "../CombatSimPanel";
import { DEFAULT_POTION_SIM } from "../../gameData/combat/potionsAndElixirs";
import { matrixItemAtLevel } from "../../gameData/combat/resolveCombatStats";

const G = JSON.parse(readFileSync(join(process.cwd(), "public/data.json"), "utf8"));
const mage = { className: "mage", ...G.classes.mage };

/** Open a WowSims-style Results sub-tab (Damage / Buffs / Debuffs / …). */
function openResultsTab(name: RegExp) {
  fireEvent.click(screen.getByRole("tab", { name: /^Results$/i }));
  fireEvent.click(screen.getByRole("tab", { name }));
}

/** Open Incoming, then an Incoming sub-tab (Damage / Defense / Debuffs / …). */
function openIncomingTab(name: RegExp) {
  fireEvent.click(screen.getByRole("tab", { name: /incoming/i }));
  fireEvent.click(screen.getByRole("tab", { name }));
}

function renderPanel(potionSim = DEFAULT_POTION_SIM, onPotionSimChange = jest.fn()) {
  return render(
    <GDataContext.Provider value={G}>
      <CombatSimPanel
        G={G}
        characterClass={mage}
        level={80}
        gear={{}}
        potionSim={potionSim}
        onPotionSimChange={onPotionSimChange}
      />
    </GDataContext.Provider>,
  );
}

describe("CombatSimPanel potion UX", () => {
  it("shows WowSims-style potion icons without duplicate dropdowns", () => {
    renderPanel();
    expect(screen.getByLabelText("MP hotkey")).toBeInTheDocument();
    expect(screen.getByLabelText("HP hotkey")).toBeInTheDocument();
    expect(screen.getByLabelText(/MP Potion \(\+300 MP\)/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("MP potion")).not.toBeInTheDocument();
    expect(screen.queryByText(/Chuck potions during combat/i)).not.toBeInTheDocument();
  });

  it("shows WowSims-style Settings groups on the Settings tab", () => {
    renderPanel();
    expect(screen.getByRole("tab", { name: /^Settings$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Results$/i })).toBeInTheDocument();
    expect(screen.getByText(/^Encounter$/i)).toBeInTheDocument();
    expect(screen.getByText(/^Buffs$/i)).toBeInTheDocument();
    expect(screen.getByText(/^Consumables$/i)).toBeInTheDocument();
    expect(screen.getByText(/^Other$/i)).toBeInTheDocument();
    expect(screen.getByText(/^Rotation$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Fight duration/i)).toBeInTheDocument();
  });

  it("calls onChange when an MP potion icon is clicked", () => {
    const onChange = jest.fn();
    renderPanel({ enabled: false, mpPotion: null, hpPotion: null }, onChange);

    fireEvent.click(screen.getByLabelText("MP hotkey"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, mpPotion: "mp" }),
    );
  });

  it("renders DPS with MP potions enabled", () => {
    renderPanel({
      enabled: true,
      mpPotion: "mp",
      hpPotion: null,
    });
    expect(screen.getByText(/TOTAL DPS/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel incoming debuffs", () => {
  const priest = { className: "priest", ...G.classes.priest };

  it("shows cursed debuff on incoming tab when priest rotation is on", () => {
    const gear = { mainhand: matrixItemAtLevel("wand", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={priest} level={80} gear={gear} useSkillRotation />
      </GDataContext.Provider>,
    );

    openIncomingTab(/^Debuffs$/i);
    expect(screen.getByText(/Cursed/i)).toBeInTheDocument();
    expect(screen.getByText(/MONSTER DPS from/i)).toBeInTheDocument();
  });

  it("shows mana shield line on incoming tab for paladin with rotation", () => {
    const paladin = { className: "paladin", ...G.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={paladin} level={80} gear={gear} useSkillRotation />
      </GDataContext.Provider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /incoming/i }));
    expect(screen.getByRole("button", { name: /mana shield/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("tab", { name: /^Sustain$/i }));
    expect(screen.getByText(/Mana Shield drain/i)).toBeInTheDocument();
  });

  it("mana shield checkbox can disable paladin auto shield", () => {
    const paladin = { className: "paladin", ...G.classes.paladin };
    const gear = { mainhand: matrixItemAtLevel("mace", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={paladin}
          level={80}
          gear={gear}
          useSkillRotation
          assumeMshield={false}
        />
      </GDataContext.Provider>,
    );

    fireEvent.click(screen.getByRole("tab", { name: /incoming/i }));
    expect(screen.queryByText(/HP\/s absorbed/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /mana shield/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

describe("CombatSimPanel monster ability debuffs", () => {
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("shows deepfreezed on outgoing when target is xmagefz", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="xmagefz"
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getByText(/Deepfreezed/i)).toBeInTheDocument();
  });

  it("shows full guard spawn condition on outgoing when target is dragold", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="dragold"
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getByText(/Full Guard/i)).toBeInTheDocument();
  });

  it("shows poisoned and cursed on outgoing when target is gpurplepro", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="gpurplepro"
          assumePlayerInvincible
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getAllByTitle(/on hit from target/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Poison/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Cursed/i)).toBeInTheDocument();
  });

  it("shows stunned debuff on outgoing when target is gpurplepro", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="gpurplepro"
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getAllByText(/Stunned/i).length).toBeGreaterThanOrEqual(1);
  });

  it("shows dampened debuff on incoming when target is a7 (Lucinda)", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={warrior} level={80} gear={gear} targetMonster="a7" />
      </GDataContext.Provider>,
    );

    openIncomingTab(/^Debuffs$/i);
    expect(screen.getByText(/Dampened/i)).toBeInTheDocument();
  });

  it("shows burned debuff on incoming when target is dragold", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="dragold"
        />
      </GDataContext.Provider>,
    );

    openIncomingTab(/^Debuffs$/i);
    expect(screen.getByText(/Burned/i)).toBeInTheDocument();
  });

  it("shows burned debuff on incoming when target is fireroamer (on-hit burn)", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="fireroamer"
        />
      </GDataContext.Provider>,
    );

    openIncomingTab(/^Debuffs$/i);
    expect(screen.getByText(/Burned/i)).toBeInTheDocument();
  });

  it("shows tangled debuff on incoming when target is ggreenpro", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="ggreenpro"
        />
      </GDataContext.Provider>,
    );

    openIncomingTab(/^Debuffs$/i);
    expect(screen.getByText(/Tangled/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel rogue pcoat poison", () => {
  const rogue = { className: "rogue", ...G.classes.rogue };

  it("shows target poisoned debuff from pcoat rotation", () => {
    const gear = { mainhand: matrixItemAtLevel("dagger", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={rogue}
          level={80}
          gear={gear}
          useSkillRotation
          assumeConsumables
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getAllByText(/Poisonous/i).length).toBeGreaterThan(0);
    expect(screen.getByTitle(/% proc · pcoat poisonous buff/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel harpy warp_on_hit", () => {
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("shows warp on hit chase line vs harpy", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="harpy"
          useSkillRotation={false}
          assumePlayerInvincible
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Damage$/i);
    expect(screen.getAllByText(/Warp on hit/i).length).toBeGreaterThan(0);
    expect(screen.getByTitle(/chase/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel mage entangle debuffs", () => {
  it("shows a single tangled debuff line with skill rotation and essenceofnature", () => {
    const gear = { mainhand: matrixItemAtLevel("firestaff", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={mage}
          level={80}
          gear={gear}
          useSkillRotation
          assumeConsumables={false}
          skillInventory={["essenceofnature"]}
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getAllByText(/Tangled/i)).toHaveLength(1);
  });
});

describe("CombatSimPanel escapist tinyp", () => {
  const warrior = { className: "warrior", ...G.classes.warrior };

  it("shows fieldgen dampening checkbox for escapist and warpstomp targets", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    const { unmount } = render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="tinyp"
        />
      </GDataContext.Provider>,
    );

    expect(screen.getByLabelText(/fieldgen dampening/i)).toBeInTheDocument();
    unmount();

    const { unmount: unmountPurple } = render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="gpurplepro"
        />
      </GDataContext.Provider>,
    );
    expect(screen.getByLabelText(/fieldgen dampening/i)).toBeInTheDocument();
    unmountPurple();

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={warrior} level={80} gear={gear} targetMonster="goo" />
      </GDataContext.Provider>,
    );

    expect(screen.queryByLabelText(/fieldgen dampening/i)).not.toBeInTheDocument();
  });

  it("suppresses warpstomp stun on gpurplepro when fieldgen toggled", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="gpurplepro"
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Debuffs$/i);
    expect(screen.getAllByText(/Stunned/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("tab", { name: /^Settings$/i }));
    fireEvent.click(screen.getByLabelText(/fieldgen dampening/i));
    openResultsTab(/^Debuffs$/i);
    expect(screen.queryByText(/^Stunned$/i)).not.toBeInTheDocument();
    expect(screen.getByTitle(/fieldgen0 within 300 range/i)).toBeInTheDocument();
  });

  it("shows escapist uptime line vs tinyp and dampened debuff when fieldgen toggled", () => {
    const gear = { mainhand: matrixItemAtLevel("axe", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={warrior}
          level={80}
          gear={gear}
          targetMonster="tinyp"
        />
      </GDataContext.Provider>,
    );

    openResultsTab(/^Damage$/i);
    // Event sim (default): ports / avoided counts; formulation used "triggering hit avoided".
    expect(screen.getByTitle(/ports · .*avoided|triggering hit avoided/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Settings$/i }));
    fireEvent.click(screen.getByLabelText(/fieldgen dampening/i));
    openResultsTab(/^Debuffs$/i);
    expect(screen.getByTitle(/fieldgen0 within 300 range/i)).toBeInTheDocument();
    openResultsTab(/^Damage$/i);
    expect(
      screen.queryByTitle(/ports · .*avoided|triggering hit avoided/i),
    ).not.toBeInTheDocument();
  });
});

describe("CombatSimPanel dual wield", () => {
  const rogue = { className: "rogue", ...G.classes.rogue };

  it("shows dual wield hint when offhand weapon equipped", () => {
    const gear = {
      mainhand: matrixItemAtLevel("dagger", 0),
      offhand: matrixItemAtLevel("dagger", 0),
    };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={rogue} level={80} gear={gear} />
      </GDataContext.Provider>,
    );

    expect(screen.getByText(/Dual wield — offhand weapon attack at 70%/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel mobbing combo", () => {
  it("notes pack ramp and disables the combo slider when nearby targets are 3+", () => {
    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={mage} level={80} gear={{}} splashTargetCount={3} />
      </GDataContext.Provider>,
    );

    expect(screen.getByText(/pack > 3 ramps combo per hit/i)).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: /Mobbing combo stacks/i })).toBeDisabled();
  });
});

describe("CombatSimPanel heal weapons", () => {
  it("shows heal-weapon line and 0 DPS with cupid equipped", () => {
    const ranger = { className: "ranger", ...G.classes.ranger };
    const gear = { mainhand: matrixItemAtLevel("cupid", 0) };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel G={G} characterClass={ranger} level={80} gear={gear} />
      </GDataContext.Provider>,
    );

    expect(screen.getByText(/TOTAL DPS/i)).toBeInTheDocument();
    expect(screen.getAllByText("0.0").length).toBeGreaterThan(0);
    openResultsTab(/^Buffs$/i);
    expect(screen.getAllByText(/Cupid/i).length).toBeGreaterThan(0);
    expect(screen.getByTitle(/Heal attacks restore HP/i)).toBeInTheDocument();
  });
});

describe("CombatSimPanel merchant throw", () => {
  it("shows essenceoffire throw hint for merchant", () => {
    const merchant = { className: "merchant", ...G.classes.merchant };

    render(
      <GDataContext.Provider value={G}>
        <CombatSimPanel
          G={G}
          characterClass={merchant}
          level={80}
          gear={{}}
          throwItem="essenceoffire"
          useSkillRotation
        />
      </GDataContext.Provider>,
    );

    expect(screen.getByText(/essenceoffire \(eburn DoT\)/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue("essenceoffire")).toBeInTheDocument();
  });
});
