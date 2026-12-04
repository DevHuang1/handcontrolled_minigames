import { describe, expect, it } from "vitest";
import {
  ALL_SPELLS,
  DEFAULT_WAND_LOADOUT,
  DRAIN_HEAL_AMOUNT,
  FROST_SHIELD_CHIP_DAMAGE,
  PHOENIX_HEAL_AMOUNT,
  REFLECT_DAMAGE,
  SOLAR_SHIELD_CHIP_DAMAGE,
  SPELL_COOLDOWNS_MS,
  SPELL_DAMAGE,
  SPELL_HEAL_AMOUNT,
  SURGE_HEAL_AMOUNT,
  VOID_SHIELD_CHIP_DAMAGE,
  applySpell,
  chooseWandAiSpell,
  emptySpellCooldowns,
  initialWandState,
  parseSpellLoadout,
  parseWandEvent,
  parseWandState,
  spellForGlyph,
} from "./wandDuel";

describe("wand duel rules", () => {
  it("starts both players at full health with no shields", () => {
    const state = initialWandState();
    expect(state.health).toEqual({ w: 100, b: 100 });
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
    expect(SPELL_DAMAGE.bolt).toBeGreaterThan(0);
    expect(SPELL_DAMAGE.frost).toBeGreaterThan(SPELL_DAMAGE.bolt);
    expect(SPELL_DAMAGE.lightning).toBeGreaterThan(SPELL_DAMAGE.frost);
    expect(SPELL_DAMAGE.meteor).toBeGreaterThan(SPELL_DAMAGE.lightning);
    expect(SPELL_COOLDOWNS_MS.meteor).toBeGreaterThan(
      SPELL_COOLDOWNS_MS.bolt,
    );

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
    // Deduplicates invalid/duplicate entries cleanly
    const deduped = parseSpellLoadout({ circle: "meteor", spiral: "meteor" });
    expect(new Set(Object.values(deduped)).size).toBe(6);
    expect(parseSpellLoadout("not-json")).toEqual(DEFAULT_WAND_LOADOUT);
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

  it("makes a shield absorb one spell and break, while frost/void/solar pierce shields", () => {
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

    // Solar Beam & Void Nova deal 8 chip damage through shields
    const reshielded2 = applySpell(initialWandState(), "b", "shield", 5, 5);
    const solarHit = applySpell(reshielded2.state, "w", "solar", 6, 6);
    expect(solarHit.event?.damage).toBe(SOLAR_SHIELD_CHIP_DAMAGE);
    expect(solarHit.state.shield.b).toBe(false);

    const reshielded3 = applySpell(initialWandState(), "b", "shield", 7, 7);
    const voidHit = applySpell(reshielded3.state, "w", "void", 8, 8);
    expect(voidHit.event?.damage).toBe(VOID_SHIELD_CHIP_DAMAGE);
    expect(voidHit.state.shield.b).toBe(false);
  });

  it("supports Mirror Ward reflect, Shadow Drain lifesteal, Arcane Surge empower, Void strip, and Phoenix Flame", () => {
    // Mirror Ward blocks and reflects 10 dmg back
    const warded = applySpell(initialWandState(), "b", "reflect", 1, 1);
    expect(warded.state.shield.b).toBe(true);
    expect(warded.state.reflect.b).toBe(true);
    const bounced = applySpell(warded.state, "w", "meteor", 2, 2);
    expect(bounced.event?.blocked).toBe(true);
    expect(bounced.event?.damage).toBe(0);
    expect(bounced.event?.reflectedDamage).toBe(REFLECT_DAMAGE);
    expect(bounced.state.health.w).toBe(100 - REFLECT_DAMAGE);
    expect(bounced.state.reflect.b).toBe(false);

    // Shadow Drain deals 13 dmg and heals caster +7 HP
    const drained = applySpell(bounced.state, "w", "drain", 3, 3);
    expect(drained.state.health.b).toBe(100 - SPELL_DAMAGE.drain);
    expect(drained.state.health.w).toBe(
      100 - REFLECT_DAMAGE + DRAIN_HEAL_AMOUNT,
    );
    expect(drained.event?.healed).toBe(DRAIN_HEAL_AMOUNT);

    // Arcane Surge empowers next spell (+50% dmg) and heals +5 HP
    const surged = applySpell(drained.state, "w", "surge", 4, 4);
    expect(surged.state.empowered.w).toBe(true);
    expect(surged.event?.healed).toBe(
      Math.min(SURGE_HEAL_AMOUNT, 100 - drained.state.health.w),
    );
    const empoweredBolt = applySpell(surged.state, "w", "bolt", 5, 5);
    expect(empoweredBolt.event?.empoweredHit).toBe(true);
    expect(empoweredBolt.event?.damage).toBe(Math.round(SPELL_DAMAGE.bolt * 1.5));
    expect(empoweredBolt.state.empowered.w).toBe(false);

    // Void Nova strips opponent's active Surge
    const oppSurged = applySpell(initialWandState(), "b", "surge", 6, 6);
    expect(oppSurged.state.empowered.b).toBe(true);
    const stripped = applySpell(oppSurged.state, "w", "void", 7, 7);
    expect(stripped.event?.strippedEmpower).toBe(true);
    expect(stripped.state.empowered.b).toBe(false);

    // Phoenix Flame deals heavy dmg and restores +6 HP
    const hurtState = {
      ...initialWandState(),
      health: { w: 70, b: 100 },
    };
    const phoenix = applySpell(hurtState, "w", "phoenix", 8, 8);
    expect(phoenix.state.health.b).toBe(100 - SPELL_DAMAGE.phoenix);
    expect(phoenix.state.health.w).toBe(70 + PHOENIX_HEAL_AMOUNT);
    expect(phoenix.event?.healed).toBe(PHOENIX_HEAL_AMOUNT);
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
    const zeroCooldowns = emptySpellCooldowns();
    const now = 10_000;
    const baseFlags = {
      reflect: { w: false, b: false },
      empowered: { w: false, b: false },
    };

    // 1. Opponent shielded -> shatter with Frost Nova instead of wasting Meteor
    const oppShielded = {
      ...baseFlags,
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
          ...baseFlags,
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
      ...baseFlags,
      health: { w: 80, b: 36 },
      shield: { w: false, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(lowHp, "b", zeroCooldowns, now)).toBe("heal");

    // 4. Lethal available -> finishes off low-HP unshielded opponent
    const lethalState = {
      ...baseFlags,
      health: { w: 12, b: 40 },
      shield: { w: false, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(lethalState, "b", zeroCooldowns, now)).toBe(
      "bolt",
    );

    // 5. Chip lethal through active shield with Frost Nova
    const chipLethal = {
      ...baseFlags,
      health: { w: 5, b: 80 },
      shield: { w: true, b: false },
      winner: null,
    };
    expect(chooseWandAiSpell(chipLethal, "b", zeroCooldowns, now)).toBe(
      "frost",
    );

    // 6. Expanded AI loadout uses Void Nova against shields and Mirror Ward defensively
    expect(
      chooseWandAiSpell(oppShielded, "b", zeroCooldowns, now, {
        allowedSpells: ["reflect", "drain", "void", "solar", "surge", "phoenix"],
      }),
    ).toBe("void");
  });

  it("anticipates the player's cooldowns and avoids feeding a ready shield", () => {
    const now = 20_000;
    const ready = emptySpellCooldowns();
    const fullHealth = initialWandState();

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
        {
          ...ready,
          bolt: now - 100,
          frost: now - 100,
          heal: now - 100,
          shield: now - 100,
        },
        now,
        { playerLastCastAt: { shield: 0 } },
      ),
    ).toBeNull();
  });
});
