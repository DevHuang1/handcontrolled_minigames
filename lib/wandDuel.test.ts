import { describe, expect, it } from "vitest";
import {
  FROST_SHIELD_CHIP_DAMAGE,
  SPELL_COOLDOWNS_MS,
  SPELL_DAMAGE,
  SPELL_HEAL_AMOUNT,
  applySpell,
  chooseWandAiSpell,
  initialWandState,
  parseWandEvent,
  parseWandState,
  spellForGlyph,
} from "./wandDuel";

describe("wand duel rules", () => {
  it("starts both players at full health with no shields", () => {
    const state = initialWandState();
    expect(state.health).toEqual({ w: 100, b: 100 });
    expect(state.shield).toEqual({ w: false, b: false });
    expect(state.winner).toBeNull();
  });

  it("maps every glyph to its spell and keeps sensible cooldowns", () => {
    expect(spellForGlyph("circle")).toBe("shield");
    expect(spellForGlyph("triangle")).toBe("bolt");
    expect(spellForGlyph("square")).toBe("frost");
    expect(spellForGlyph("zigzag")).toBe("lightning");
    expect(spellForGlyph("infinity")).toBe("heal");
    expect(spellForGlyph("spiral")).toBe("meteor");
    expect(SPELL_DAMAGE.bolt).toBeGreaterThan(0);
    expect(SPELL_DAMAGE.frost).toBeGreaterThan(SPELL_DAMAGE.bolt);
    expect(SPELL_DAMAGE.lightning).toBeGreaterThan(SPELL_DAMAGE.frost);
    expect(SPELL_DAMAGE.meteor).toBeGreaterThan(SPELL_DAMAGE.lightning);
    expect(SPELL_COOLDOWNS_MS.meteor).toBeGreaterThan(
      SPELL_COOLDOWNS_MS.bolt,
    );
  });

  it("applies a bolt and broadcasts the new health", () => {
    const { state, event } = applySpell(initialWandState(), "w", "bolt", 10, 1);
    expect(state.health.b).toBe(100 - SPELL_DAMAGE.bolt);
    expect(event).toMatchObject({
      by: "w",
      target: "b",
      damage: SPELL_DAMAGE.bolt,
      blocked: false,
    });
  });

  it("makes a shield absorb one spell and break, while frost deals chip damage through shields", () => {
    const shielded = applySpell(initialWandState(), "b", "shield", 1, 1);
    expect(shielded.state.shield.b).toBe(true);
    expect(shielded.event?.spell).toBe("shield");

    const hit = applySpell(shielded.state, "w", "lightning", 2, 2);
    expect(hit.event).toMatchObject({
      target: "b",
      damage: 0,
      blocked: true,
    });
    expect(hit.state.health.b).toBe(100);
    expect(hit.state.shield.b).toBe(false);

    // Frost Nova shatters shields and deals chip damage
    const reshielded = applySpell(hit.state, "b", "shield", 3, 3);
    const frostHit = applySpell(reshielded.state, "w", "frost", 4, 4);
    expect(frostHit.event).toMatchObject({
      target: "b",
      damage: FROST_SHIELD_CHIP_DAMAGE,
      blocked: true,
    });
    expect(frostHit.state.health.b).toBe(100 - FROST_SHIELD_CHIP_DAMAGE);
    expect(frostHit.state.shield.b).toBe(false);
  });

  it("heals missing health with Arcane Heal without exceeding max health", () => {
    const damaged = applySpell(initialWandState(), "b", "meteor", 1, 1);
    expect(damaged.state.health.w).toBe(100 - SPELL_DAMAGE.meteor);
    const healed = applySpell(damaged.state, "w", "heal", 2, 2);
    expect(healed.state.health.w).toBe(
      100 - SPELL_DAMAGE.meteor + SPELL_HEAL_AMOUNT,
    );
    expect(healed.event?.healed).toBe(SPELL_HEAL_AMOUNT);

    // Full health heal is a no-op
    const noop = applySpell(initialWandState(), "w", "heal", 3, 3);
    expect(noop.event).toBeNull();
  });

  it("does not stack shields", () => {
    const first = applySpell(initialWandState(), "w", "shield", 1, 1);
    const second = applySpell(first.state, "w", "shield", 2, 2);
    expect(second.event).toBeNull();
    expect(second.state).toBe(first.state);
  });

  it("ends the duel at zero health and ignores later spells", () => {
    let state = initialWandState();
    let id = 0;
    for (let index = 0; index < 10; index += 1) {
      const result = applySpell(state, "w", "lightning", index, id++);
      state = result.state;
      if (state.winner) break;
    }
    expect(state.winner).toBe("w");
    expect(state.health.b).toBe(0);
    const after = applySpell(state, "b", "bolt", 99, id++);
    expect(after.event).toBeNull();
    expect(after.state).toBe(state);
  });

  it("round-trips wire state and events", () => {
    const state = initialWandState();
    expect(parseWandState(state)).toEqual(state);
    expect(parseWandState({ health: { w: "x" } })).toBeNull();
    const { event } = applySpell(state, "w", "meteor", 5, 9);
    expect(event).not.toBeNull();
    expect(parseWandEvent(event)).toEqual(event);
    expect(parseWandEvent({ id: 1 })).toBeNull();
  });

  it("picks smart Wand Duel AI spells: shatters shields, heals low HP, and takes lethal", () => {
    const zeroCooldowns = {
      shield: 0,
      bolt: 0,
      frost: 0,
      lightning: 0,
      heal: 0,
      meteor: 0,
    };
    const now = 10_000;

    // 1. Opponent shielded -> shatter with Frost Nova instead of wasting Meteor
    const oppShielded = {
      health: { w: 80, b: 80 },
      shield: { w: true, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(oppShielded, "b", zeroCooldowns, now)).toBe(
      "frost",
    );

    // 2. Opponent shielded, Frost on cooldown, AI already shielded -> pop cheaply with Bolt
    expect(
      chooseWandAiSpell(
        {
          health: { w: 80, b: 80 },
          shield: { w: true, b: true },
          winner: null,
        },
        "b",
        { ...zeroCooldowns, frost: now - 500 },
        now,
      ),
    ).toBe("bolt");

    // 2b. Opponent shielded, Frost on cooldown, AI unshielded & damaged -> shield up first
    expect(
      chooseWandAiSpell(
        oppShielded,
        "b",
        { ...zeroCooldowns, frost: now - 500 },
        now,
      ),
    ).toBe("shield");

    // 3. Low HP -> heals when hurt
    const lowHp = {
      health: { w: 80, b: 36 },
      shield: { w: false, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(lowHp, "b", zeroCooldowns, now)).toBe("heal");

    // 4. Lethal available -> finishes off low-HP unshielded opponent
    const lethalState = {
      health: { w: 12, b: 40 },
      shield: { w: false, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(lethalState, "b", zeroCooldowns, now)).toBe(
      "bolt",
    );

    // 5. Chip lethal through active shield with Frost Nova
    const chipLethal = {
      health: { w: 5, b: 80 },
      shield: { w: true, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(chipLethal, "b", zeroCooldowns, now)).toBe(
      "frost",
    );
  });

  it("anticipates the player's cooldowns and avoids feeding a ready shield", () => {
    const now = 20_000;
    const ready = {
      shield: 0,
      bolt: 0,
      frost: 0,
      lightning: 0,
      heal: 0,
      meteor: 0,
    };
    const fullHealth = {
      health: { w: 100, b: 100 },
      shield: { w: false, b: false },
      winner: null,
    };

    // Player shield is ready -> bait with Bolt instead of donating Meteor.
    expect(
      chooseWandAiSpell(fullHealth, "b", ready, now, {
        playerLastCastAt: { shield: 0 },
      }),
    ).toBe("bolt");

    // Player has no damage spell ready -> don't waste a defensive cooldown.
    const noThreat = chooseWandAiSpell(
      { ...fullHealth, health: { w: 100, b: 80 } },
      "b",
      ready,
      now,
      {
        playerLastCastAt: {
          bolt: now - 100,
          frost: now - 100,
          lightning: now - 100,
          meteor: now - 100,
        },
      },
    );
    expect(["bolt", "frost", "lightning", "meteor"]).toContain(noThreat);

    // Player can burst and the AI's heal is down -> raise Shield.
    expect(
      chooseWandAiSpell(
        { ...fullHealth, health: { w: 100, b: 50 } },
        "b",
        { ...ready, heal: now - 500 },
        now,
        {
          playerLastCastAt: { meteor: 0, lightning: 0 },
        },
      ),
    ).toBe("shield");

    // Big spell ready but only a ready shield can absorb it -> wait for Bolt.
    expect(
      chooseWandAiSpell(
        fullHealth,
        "b",
        { ...ready, bolt: now - 100, frost: now - 100, heal: now - 100, shield: now - 100 },
        now,
        { playerLastCastAt: { shield: 0 } },
      ),
    ).toBeNull();
  });
});
