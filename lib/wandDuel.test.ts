import { describe, expect, it } from "vitest";
import {
  SPELL_COOLDOWNS_MS,
  SPELL_DAMAGE,
  applySpell,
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
    expect(spellForGlyph("zigzag")).toBe("lightning");
    expect(SPELL_DAMAGE.bolt).toBeGreaterThan(0);
    expect(SPELL_DAMAGE.lightning).toBeGreaterThan(SPELL_DAMAGE.bolt);
    expect(SPELL_COOLDOWNS_MS.lightning).toBeGreaterThan(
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

  it("makes a shield absorb one spell and break", () => {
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

    const next = applySpell(hit.state, "w", "bolt", 3, 3);
    expect(next.state.health.b).toBe(100 - SPELL_DAMAGE.bolt);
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
    const { event } = applySpell(state, "w", "bolt", 5, 9);
    expect(event).not.toBeNull();
    expect(parseWandEvent(event)).toEqual(event);
    expect(parseWandEvent({ id: 1 })).toBeNull();
  });
});
