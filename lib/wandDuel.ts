/**
 * Wand Duel rules (host-authoritative).
 *
 * Six drawable arcane glyphs:
 *   - circle   -> Shield (one-hit barrier)
 *   - triangle -> Fire Bolt (12 dmg)
 *   - square   -> Frost Nova (15 dmg, shatters shields for 6 chip dmg)
 *   - zigzag   -> Lightning (20 dmg)
 *   - infinity -> Arcane Heal (+16 HP)
 *   - spiral   -> Meteor Storm (26 dmg)
 *
 * The host owns health/shields; clients only send recognized spell IDs and
 * render the resulting events.
 */

import type { GlyphKind, SpellKind } from "./glyphs";

export type WandColor = "w" | "b";

export type Spell = SpellKind;

export const ALL_SPELLS: readonly Spell[] = [
  "shield",
  "bolt",
  "frost",
  "lightning",
  "heal",
  "meteor",
];

export function isSpell(value: unknown): value is Spell {
  return (
    typeof value === "string" &&
    (ALL_SPELLS as readonly string[]).includes(value)
  );
}

export type WandState = {
  health: Record<WandColor, number>;
  shield: Record<WandColor, boolean>;
  winner: WandColor | null;
};

export type WandEvent = {
  id: number;
  by: WandColor;
  spell: Spell;
  target: WandColor | null;
  damage: number;
  healed?: number;
  blocked: boolean;
  health: Record<WandColor, number>;
  shield: Record<WandColor, boolean>;
  winner: WandColor | null;
  at: number;
};

export const WAND_MAX_HEALTH = 100;

export const SPELL_COOLDOWNS_MS: Record<Spell, number> = {
  shield: 6000,
  bolt: 1200,
  frost: 3200,
  lightning: 3500,
  heal: 5500,
  meteor: 5000,
};

export const SPELL_DAMAGE: Record<Spell, number> = {
  shield: 0,
  bolt: 12,
  frost: 15,
  lightning: 20,
  heal: 0,
  meteor: 26,
};

export const SPELL_HEAL_AMOUNT = 16;
export const FROST_SHIELD_CHIP_DAMAGE = 6;

export const SPELL_META: Record<
  Spell,
  { label: string; emoji: string; glyph: GlyphKind; color: string }
> = {
  shield: { label: "Shield", emoji: "🛡️", glyph: "circle", color: "#38bdf8" },
  bolt: { label: "Fire Bolt", emoji: "🔥", glyph: "triangle", color: "#f59e0b" },
  frost: { label: "Frost Nova", emoji: "❄️", glyph: "square", color: "#67e8f9" },
  lightning: {
    label: "Lightning",
    emoji: "🌩️",
    glyph: "zigzag",
    color: "#a78bfa",
  },
  heal: {
    label: "Arcane Heal",
    emoji: "✨",
    glyph: "infinity",
    color: "#34d399",
  },
  meteor: {
    label: "Meteor",
    emoji: "☄️",
    glyph: "spiral",
    color: "#fb7185",
  },
};

export function initialWandState(): WandState {
  return {
    health: { w: WAND_MAX_HEALTH, b: WAND_MAX_HEALTH },
    shield: { w: false, b: false },
    winner: null,
  };
}

export function opponentColor(color: WandColor): WandColor {
  return color === "w" ? "b" : "w";
}

export function spellForGlyph(glyph: GlyphKind): Spell {
  switch (glyph) {
    case "circle":
      return "shield";
    case "triangle":
      return "bolt";
    case "square":
      return "frost";
    case "zigzag":
      return "lightning";
    case "infinity":
      return "heal";
    case "spiral":
      return "meteor";
  }
}

export function applySpell(
  state: WandState,
  by: WandColor,
  spell: Spell,
  at: number,
  id: number,
): { state: WandState; event: WandEvent | null } {
  if (state.winner) return { state, event: null };

  if (spell === "shield") {
    if (state.shield[by]) return { state, event: null };
    const next: WandState = {
      ...state,
      shield: { ...state.shield, [by]: true },
    };
    return {
      state: next,
      event: {
        id,
        by,
        spell,
        target: null,
        damage: 0,
        blocked: false,
        health: { ...next.health },
        shield: { ...next.shield },
        winner: next.winner,
        at,
      },
    };
  }

  if (spell === "heal") {
    const currentHp = state.health[by];
    if (currentHp >= WAND_MAX_HEALTH) return { state, event: null };
    const nextHp = Math.min(WAND_MAX_HEALTH, currentHp + SPELL_HEAL_AMOUNT);
    const healed = nextHp - currentHp;
    const next: WandState = {
      ...state,
      health: { ...state.health, [by]: nextHp },
    };
    return {
      state: next,
      event: {
        id,
        by,
        spell,
        target: by,
        damage: 0,
        healed,
        blocked: false,
        health: { ...next.health },
        shield: { ...next.shield },
        winner: next.winner,
        at,
      },
    };
  }

  const target = opponentColor(by);
  const blocked = state.shield[target];
  // Frost Nova shatters shields while still dealing chip damage.
  const damage = blocked
    ? spell === "frost"
      ? FROST_SHIELD_CHIP_DAMAGE
      : 0
    : SPELL_DAMAGE[spell];
  const health = {
    ...state.health,
    [target]: Math.max(0, state.health[target] - damage),
  };
  const winner = health[target] <= 0 ? by : state.winner;
  const next: WandState = {
    health,
    shield: {
      ...state.shield,
      [target]: blocked ? false : state.shield[target],
    },
    winner,
  };
  return {
    state: next,
    event: {
      id,
      by,
      spell,
      target,
      damage,
      blocked,
      health: { ...next.health },
      shield: { ...next.shield },
      winner: next.winner,
      at,
    },
  };
}

export function parseWandState(raw: unknown): WandState | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const health = value.health as Record<string, unknown> | undefined;
  const shield = value.shield as Record<string, unknown> | undefined;
  if (!health || !shield) return null;
  const w = health.w;
  const b = health.b;
  if (
    typeof w !== "number" ||
    typeof b !== "number" ||
    !Number.isFinite(w) ||
    !Number.isFinite(b) ||
    typeof shield.w !== "boolean" ||
    typeof shield.b !== "boolean"
  ) {
    return null;
  }
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    health: {
      w: Math.max(0, Math.min(WAND_MAX_HEALTH, Math.round(w))),
      b: Math.max(0, Math.min(WAND_MAX_HEALTH, Math.round(b))),
    },
    shield: { w: shield.w, b: shield.b },
    winner,
  };
}

export function parseWandEvent(raw: unknown): WandEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.id !== "number" ||
    (value.by !== "w" && value.by !== "b") ||
    !isSpell(value.spell) ||
    (value.target !== null && value.target !== "w" && value.target !== "b") ||
    typeof value.damage !== "number" ||
    typeof value.blocked !== "boolean" ||
    typeof value.at !== "number"
  ) {
    return null;
  }
  const health = value.health as Record<string, unknown> | undefined;
  const shield = value.shield as Record<string, unknown> | undefined;
  if (
    !health ||
    typeof health.w !== "number" ||
    typeof health.b !== "number" ||
    !shield ||
    typeof shield.w !== "boolean" ||
    typeof shield.b !== "boolean"
  ) {
    return null;
  }
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    id: value.id,
    by: value.by,
    spell: value.spell,
    target: value.target,
    damage: value.damage,
    ...(typeof value.healed === "number" ? { healed: value.healed } : {}),
    blocked: value.blocked,
    health: { w: health.w, b: health.b },
    shield: { w: shield.w, b: shield.b },
    winner,
    at: value.at,
  };
}
