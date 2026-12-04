import { describe, expect, it } from "vitest";
import {
  ALL_SPELLS,
  DEFAULT_WAND_LOADOUT,
  DRAIN_HEAL_AMOUNT,
  EMPOWER_DAMAGE_MULTIPLIER,
  FROST_SHIELD_CHIP_DAMAGE,
  PHOENIX_HEAL_AMOUNT,
  REFLECT_DAMAGE,
  SOLAR_SHIELD_CHIP_DAMAGE,
  SPELL_DAMAGE,
  SPELL_HEAL_AMOUNT,
  SPELL_MANA_COST,
  SURGE_HEAL_AMOUNT,
  VOID_SHIELD_CHIP_DAMAGE,
  WAND_MANA_PER_TURN,
  WAND_MAX_HEALTH,
  WAND_MAX_MANA,
  WAND_MEDITATE_HEAL,
  WAND_MEDITATE_MANA_BONUS,
  WAND_STARTING_MANA,
  applySpell,
  chooseWandAiSpell,
  initialWandState,
  parseSpellLoadout,
  parseWandEvent,
  parseWandState,
  passTurn,
  spellForGlyph,
} from "./wandDuel";

describe("turn-based wand duel with mana", () => {
  it("starts both players at 200 HP, 4 Mana, turn 1 White, with no shields", () => {
    const state = initialWandState();
    expect(state.health).toEqual({ w: WAND_MAX_HEALTH, b: WAND_MAX_HEALTH });
    expect(WAND_MAX_HEALTH).toBe(200);
    expect(state.mana).toEqual({
      w: WAND_STARTING_MANA,
      b: WAND_STARTING_MANA,
    });
    expect(state.turn).toBe("w");
    expect(state.turnNumber).toBe(1);
    expect(state.shield).toEqual({ w: false, b: false });
    expect(state.reflect).toEqual({ w: false, b: false });
    expect(state.empowered).toEqual({ w: false, b: false });
    expect(state.winner).toBeNull();
  });

  it("maps every glyph to its default spell and supports custom loadouts", () => {
    expect(ALL_SPELLS.length).toBe(12);
    expect(spellForGlyph("circle")).toBe("shield");
    expect(spellForGlyph("triangle")).toBe("bolt");
    expect(spellForGlyph("square")).toBe("frost");
    expect(spellForGlyph("zigzag")).toBe("lightning");
    expect(spellForGlyph("infinity")).toBe("heal");
    expect(spellForGlyph("spiral")).toBe("meteor");
    expect(SPELL_DAMAGE.meteor).toBeGreaterThan(SPELL_DAMAGE.lightning);
    expect(SPELL_MANA_COST.meteor).toBeGreaterThan(SPELL_MANA_COST.bolt);

    const custom = parseSpellLoadout({
      circle: "reflect",
      triangle: "drain",
      square: "void",
      zigzag: "solar",
      infinity: "surge",
      spiral: "phoenix",
    });
    expect(spellForGlyph("circle", custom)).toBe("reflect");
    expect(spellForGlyph("spiral", custom)).toBe("phoenix");
    const deduped = parseSpellLoadout({ circle: "meteor", spiral: "meteor" });
    expect(new Set(Object.values(deduped)).size).toBe(6);
    expect(parseSpellLoadout("not-json")).toEqual(DEFAULT_WAND_LOADOUT);
  });

  it("enforces turn order, spends Mana, and regenerates +3 Mana for the next player", () => {
    const start = initialWandState();
    // Black cannot act on White's turn
    expect(applySpell(start, "b", "bolt", 1, 1).event).toBeNull();
    // White cannot cast 6-mana Meteor with only 4 starting Mana
    expect(applySpell(start, "w", "meteor", 2, 2).event).toBeNull();

    // White casts 2-mana Fire Bolt -> drops to 2 Mana, turn passes to Black (+3 -> 7 Mana)
    const afterW = applySpell(start, "w", "bolt", 3, 3);
    expect(afterW.event).toMatchObject({
      by: "w",
      target: "b",
      damage: SPELL_DAMAGE.bolt,
      manaSpent: SPELL_MANA_COST.bolt,
      blocked: false,
    });
    expect(afterW.state.health.b).toBe(WAND_MAX_HEALTH - SPELL_DAMAGE.bolt);
    expect(afterW.state.mana.w).toBe(WAND_STARTING_MANA - SPELL_MANA_COST.bolt);
    expect(afterW.state.mana.b).toBe(WAND_STARTING_MANA + WAND_MANA_PER_TURN);
    expect(afterW.state.turn).toBe("b");
    expect(afterW.state.turnNumber).toBe(2);

    // White cannot cast again immediately
    expect(applySpell(afterW.state, "w", "bolt", 4, 4).event).toBeNull();
  });

  it("supports Meditate (passTurn) for bonus Mana and light healing", () => {
    const hurt = {
      ...initialWandState(),
      health: { w: 150, b: 180 },
      mana: { w: 2, b: 4 },
    };
    const med = passTurn(hurt, "w", 10, 1);
    expect(med.event?.spell).toBe("meditate");
    expect(med.event?.manaGained).toBe(WAND_MEDITATE_MANA_BONUS);
    expect(med.event?.healed).toBe(WAND_MEDITATE_HEAL);
    expect(med.state.mana.w).toBe(2 + WAND_MEDITATE_MANA_BONUS);
    expect(med.state.mana.b).toBe(4 + WAND_MANA_PER_TURN);
    expect(med.state.health.w).toBe(150 + WAND_MEDITATE_HEAL);
    expect(med.state.turn).toBe("b");
  });

  it("handles shields, pierce spells, Mirror Ward reflect, Drain, Surge, Void strip, and Phoenix", () => {
    const rich = {
      ...initialWandState(),
      mana: { w: WAND_MAX_MANA, b: WAND_MAX_MANA },
    };

    // White passes to Black, Black casts Arcane Shield
    const t1 = passTurn(rich, "w", 1, 1).state;
    const shielded = applySpell(t1, "b", "shield", 2, 2);
    expect(shielded.state.shield.b).toBe(true);

    // Lightning is fully absorbed
    const blocked = applySpell(shielded.state, "w", "lightning", 3, 3);
    expect(blocked.event?.blocked).toBe(true);
    expect(blocked.event?.damage).toBe(0);
    expect(blocked.state.shield.b).toBe(false);

    // Frost, Void, and Solar pierce shields for chip damage
    const s2 = applySpell(blocked.state, "b", "shield", 4, 4).state;
    const frostHit = applySpell(s2, "w", "frost", 5, 5);
    expect(frostHit.event?.damage).toBe(FROST_SHIELD_CHIP_DAMAGE);
    expect(frostHit.state.shield.b).toBe(false);

    const s3 = applySpell(frostHit.state, "b", "shield", 6, 6).state;
    const solarHit = applySpell(s3, "w", "solar", 7, 7);
    expect(solarHit.event?.damage).toBe(SOLAR_SHIELD_CHIP_DAMAGE);

    const s4 = applySpell(solarHit.state, "b", "shield", 8, 8).state;
    const voidHit = applySpell(s4, "w", "void", 9, 9);
    expect(voidHit.event?.damage).toBe(VOID_SHIELD_CHIP_DAMAGE);

    // Mirror Ward reflects damage back to attacker
    const warded = applySpell(voidHit.state, "b", "reflect", 10, 10).state;
    const reflected = applySpell(warded, "w", "meteor", 11, 11);
    expect(reflected.event?.blocked).toBe(true);
    expect(reflected.event?.reflectedDamage).toBe(REFLECT_DAMAGE);
    expect(reflected.state.health.w).toBe(WAND_MAX_HEALTH - REFLECT_DAMAGE);

    // Black passes -> White casts Arcane Surge (+10 HP, ×1.45 next spell)
    const backToW = passTurn(reflected.state, "b", 12, 12).state;
    const surged = applySpell(backToW, "w", "surge", 13, 13);
    expect(surged.state.empowered.w).toBe(true);
    expect(surged.event?.healed).toBe(SURGE_HEAL_AMOUNT);

    const backToW2 = passTurn(surged.state, "b", 14, 14).state;
    const empoweredBolt = applySpell(backToW2, "w", "bolt", 15, 15);
    expect(empoweredBolt.event?.empoweredHit).toBe(true);
    expect(empoweredBolt.event?.damage).toBe(
      Math.round(SPELL_DAMAGE.bolt * EMPOWER_DAMAGE_MULTIPLIER),
    );
    expect(empoweredBolt.state.empowered.w).toBe(false);

    // Shadow Drain lifesteal & Phoenix Flame heal (with freeCast helper for direct check)
    const hurt = {
      ...initialWandState(),
      health: { w: 120, b: 150 },
      mana: { w: WAND_MAX_MANA, b: WAND_MAX_MANA },
    };
    const drained = applySpell(hurt, "w", "drain", 16, 16, { freeCast: true });
    expect(drained.state.health.w).toBe(120 + DRAIN_HEAL_AMOUNT);
    expect(drained.state.health.b).toBe(150 - SPELL_DAMAGE.drain);

    const phoenix = applySpell(hurt, "w", "phoenix", 17, 17, { freeCast: true });
    expect(phoenix.state.health.w).toBe(120 + PHOENIX_HEAL_AMOUNT);
    expect(phoenix.state.health.b).toBe(150 - SPELL_DAMAGE.phoenix);

    const healed = applySpell(hurt, "w", "heal", 18, 18, { freeCast: true });
    expect(healed.state.health.w).toBe(120 + SPELL_HEAL_AMOUNT);
  });

  it("round-trips wire state and events including mana and turn fields", () => {
    const state = initialWandState();
    expect(parseWandState(state)).toEqual(state);
    expect(parseWandState({ health: { w: "x" } })).toBeNull();
    const { event } = applySpell(state, "w", "bolt", 5, 9);
    expect(event).not.toBeNull();
    expect(parseWandEvent(event)).toEqual(event);
    expect(parseWandEvent({ id: 1 })).toBeNull();
  });

  it("chooses smart turn-based AI actions respecting Mana", () => {
    const base = {
      ...initialWandState(),
      turn: "b" as const,
      mana: { w: 4, b: 6 },
    };

    // 1. Lethal takes cheapest kill
    expect(
      chooseWandAiSpell({ ...base, health: { w: 20, b: 140 } }, "b"),
    ).toBe("bolt");

    // 2. Opponent shielded -> shatters with Frost Nova instead of wasting Meteor
    expect(
      chooseWandAiSpell(
        { ...base, shield: { w: true, b: false }, health: { w: 160, b: 160 } },
        "b",
      ),
    ).toBe("frost");

    // 3. Low HP -> casts Arcane Heal
    expect(
      chooseWandAiSpell({ ...base, health: { w: 160, b: 70 } }, "b"),
    ).toBe("heal");

    // 4. Not enough Mana for any spell -> Meditates
    expect(
      chooseWandAiSpell({ ...base, mana: { w: 4, b: 1 } }, "b"),
    ).toBe("meditate");

    // 5. Opponent empowered with Surge -> Void Nova strips it
    expect(
      chooseWandAiSpell(
        {
          ...base,
          empowered: { w: true, b: false },
          health: { w: 160, b: 180 },
        },
        "b",
        {
          allowedSpells: ["reflect", "drain", "void", "solar", "surge", "phoenix"],
        },
      ),
    ).toBe("void");
  });
});
