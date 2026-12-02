/**
 * Wand Duel rules (host-authoritative).
 *
 * A circle raises a one-hit shield, a triangle hurls a bolt, and a zigzag
 * calls lightning. The host owns health/shields; clients only send recognized
 * spell IDs and render the resulting events.
 */

import type { GlyphKind } from "./glyphs";

export type WandColor = "w" | "b";

export type Spell = "shield" | "bolt" | "lightning";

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
  lightning: 3500,
};

export const SPELL_DAMAGE: Record<Spell, number> = {
  shield: 0,
  bolt: 12,
  lightning: 20,
};

export const SPELL_META: Record<
  Spell,
  { label: string; emoji: string; glyph: GlyphKind }
> = {
  shield: { label: "Shield", emoji: "🛡️", glyph: "circle" },
  bolt: { label: "Bolt", emoji: "🔥", glyph: "triangle" },
  lightning: { label: "Lightning", emoji: "🌩️", glyph: "zigzag" },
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
  return glyph === "circle"
    ? "shield"
    : glyph === "triangle"
      ? "bolt"
      : "lightning";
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

  const target = opponentColor(by);
  const blocked = state.shield[target];
  const damage = blocked ? 0 : SPELL_DAMAGE[spell];
  const health = {
    ...state.health,
    [target]: Math.max(0, state.health[target] - damage),
  };
  const winner = health[target] <= 0 ? by : state.winner;
  const next: WandState = {
    health,
    shield: { ...state.shield, [target]: blocked ? false : state.shield[target] },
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
    (value.spell !== "shield" &&
      value.spell !== "bolt" &&
      value.spell !== "lightning") ||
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
    blocked: value.blocked,
    health: { w: health.w, b: health.b },
    shield: { w: shield.w, b: shield.b },
    winner,
    at: value.at,
  };
}
