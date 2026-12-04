/**
 * Turn-based Wand Duel rules with Mana (host-authoritative).
 *
 * Both duelists start at 200 HP and 4 Mana (max 10 Mana). Each time a player's
 * turn starts they regenerate +3 Mana. On their turn, a player casts one spell
 * they can afford OR chooses Meditate (pass turn for +2 bonus Mana & +8 HP).
 *
 * Twelve balanced arcane spells across 6 drawable glyph slots:
 *   Classic 6:
 *     - shield    (circle)   -> Arcane Shield (2 Mana · blocks next spell)
 *     - bolt      (triangle) -> Fire Bolt (2 Mana · 22 DMG)
 *     - frost     (square)   -> Frost Nova (3 Mana · 28 DMG, 14 pierce)
 *     - lightning (zigzag)   -> Chain Lightning (4 Mana · 38 DMG, instant)
 *     - heal      (infinity) -> Arcane Heal (3 Mana · +32 HP)
 *     - meteor    (spiral)   -> Meteor Storm (6 Mana · 56 DMG)
 *   Expanded 6:
 *     - reflect   (circle)   -> Mirror Ward (3 Mana · blocks & reflects 18 DMG)
 *     - drain     (triangle) -> Shadow Drain (3 Mana · 24 DMG & +12 HP lifesteal)
 *     - void      (square)   -> Void Nova (4 Mana · 34 DMG, 16 pierce, strips Surge)
 *     - solar     (zigzag)   -> Solar Beam (5 Mana · 42 DMG, 18 pierce, instant)
 *     - surge     (infinity) -> Arcane Surge (2 Mana · +10 HP & next spell ×1.45 DMG)
 *     - phoenix   (spiral)   -> Phoenix Flame (6 Mana · 48 DMG & +14 HP)
 */

import type { GlyphKind, SpellKind } from "./glyphs";

export type WandColor = "w" | "b";

export type Spell = SpellKind;

export type SpellCategory = "offense" | "pierce" | "defense" | "sustain" | "buff";

export type SpellLoadout = Record<GlyphKind, Spell>;

export const GLYPH_SLOTS: readonly GlyphKind[] = [
  "circle",
  "triangle",
  "square",
  "zigzag",
  "infinity",
  "spiral",
];

export const ALL_SPELLS: readonly Spell[] = [
  "shield",
  "bolt",
  "frost",
  "lightning",
  "heal",
  "meteor",
  "reflect",
  "drain",
  "void",
  "solar",
  "surge",
  "phoenix",
];

export const DEFAULT_WAND_LOADOUT: SpellLoadout = {
  circle: "shield",
  triangle: "bolt",
  square: "frost",
  zigzag: "lightning",
  infinity: "heal",
  spiral: "meteor",
};

export type WandLoadoutPreset = {
  id: string;
  name: string;
  tagline: string;
  loadout: SpellLoadout;
};

export const WAND_LOADOUT_PRESETS: readonly WandLoadoutPreset[] = [
  {
    id: "classic",
    name: "Classic Archmage",
    tagline: "Smooth mana curve from 2-mana Fire Bolt up to 6-mana Meteor.",
    loadout: { ...DEFAULT_WAND_LOADOUT },
  },
  {
    id: "pyromancer",
    name: "Solar Pyromancer",
    tagline: "Surge-empowered Solar Beam, Phoenix Flame, and Meteor bursts.",
    loadout: {
      circle: "shield",
      triangle: "bolt",
      square: "solar",
      zigzag: "surge",
      infinity: "phoenix",
      spiral: "meteor",
    },
  },
  {
    id: "shadow",
    name: "Shadow Weaver",
    tagline: "Mirror rebounds, Shadow Drain lifesteal, and Void shield-breakers.",
    loadout: {
      circle: "reflect",
      triangle: "drain",
      square: "void",
      zigzag: "lightning",
      infinity: "heal",
      spiral: "phoenix",
    },
  },
  {
    id: "tactician",
    name: "Arcane Tactician",
    tagline: "Counter-play deck built around Mirror Ward, Surge, and Void pierce.",
    loadout: {
      circle: "reflect",
      triangle: "bolt",
      square: "void",
      zigzag: "solar",
      infinity: "surge",
      spiral: "meteor",
    },
  },
];

export const WAND_LOADOUT_STORAGE_KEY = "sentio:wand-loadout-v1";

export function isSpell(value: unknown): value is Spell {
  return (
    typeof value === "string" &&
    (ALL_SPELLS as readonly string[]).includes(value)
  );
}

export function emptySpellCooldowns(): Record<Spell, number> {
  return {
    shield: 0,
    bolt: 0,
    frost: 0,
    lightning: 0,
    heal: 0,
    meteor: 0,
    reflect: 0,
    drain: 0,
    void: 0,
    solar: 0,
    surge: 0,
    phoenix: 0,
  };
}

export function parseSpellLoadout(raw: unknown): SpellLoadout {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_WAND_LOADOUT };
    }
  }
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_WAND_LOADOUT };
  }
  const record = value as Record<string, unknown>;
  const result: SpellLoadout = { ...DEFAULT_WAND_LOADOUT };
  const used = new Set<Spell>();

  for (const glyph of GLYPH_SLOTS) {
    const candidate = record[glyph];
    if (isSpell(candidate) && !used.has(candidate)) {
      result[glyph] = candidate;
      used.add(candidate);
    } else {
      const fallback = !used.has(DEFAULT_WAND_LOADOUT[glyph])
        ? DEFAULT_WAND_LOADOUT[glyph]
        : ALL_SPELLS.find((s) => !used.has(s)) ?? DEFAULT_WAND_LOADOUT[glyph];
      result[glyph] = fallback;
      used.add(fallback);
    }
  }
  return result;
}

export function loadoutSpells(loadout: SpellLoadout): Spell[] {
  return GLYPH_SLOTS.map((glyph) => loadout[glyph]);
}

export type WandState = {
  health: Record<WandColor, number>;
  mana: Record<WandColor, number>;
  turn: WandColor;
  turnNumber: number;
  shield: Record<WandColor, boolean>;
  reflect: Record<WandColor, boolean>;
  empowered: Record<WandColor, boolean>;
  winner: WandColor | null;
};

export type WandEvent = {
  id: number;
  by: WandColor;
  spell: Spell | "meditate";
  target: WandColor | null;
  damage: number;
  manaSpent?: number;
  manaGained?: number;
  healed?: number;
  reflectedDamage?: number;
  empoweredHit?: boolean;
  strippedEmpower?: boolean;
  blocked: boolean;
  health: Record<WandColor, number>;
  mana: Record<WandColor, number>;
  turn: WandColor;
  turnNumber: number;
  shield: Record<WandColor, boolean>;
  reflect?: Record<WandColor, boolean>;
  empowered?: Record<WandColor, boolean>;
  winner: WandColor | null;
  at: number;
};

export const WAND_MAX_HEALTH = 200;
export const WAND_MAX_MANA = 10;
export const WAND_STARTING_MANA = 4;
export const WAND_MANA_PER_TURN = 3;
export const WAND_MEDITATE_MANA_BONUS = 2;
export const WAND_MEDITATE_HEAL = 8;

export const SPELL_MANA_COST: Record<Spell, number> = {
  shield: 2,
  bolt: 2,
  surge: 2,
  frost: 3,
  heal: 3,
  reflect: 3,
  drain: 3,
  lightning: 4,
  void: 4,
  solar: 5,
  phoenix: 6,
  meteor: 6,
};

/** Legacy cooldown export kept for compatibility; turn-based mode uses Mana. */
export const SPELL_COOLDOWNS_MS: Record<Spell, number> = {
  shield: 0,
  bolt: 0,
  frost: 0,
  lightning: 0,
  heal: 0,
  meteor: 0,
  reflect: 0,
  drain: 0,
  void: 0,
  solar: 0,
  surge: 0,
  phoenix: 0,
};

export const SPELL_DAMAGE: Record<Spell, number> = {
  shield: 0,
  bolt: 22,
  frost: 28,
  lightning: 38,
  heal: 0,
  meteor: 56,
  reflect: 0,
  drain: 24,
  void: 34,
  solar: 42,
  surge: 0,
  phoenix: 48,
};

export const SPELL_HEAL_AMOUNT = 32;
export const DRAIN_HEAL_AMOUNT = 12;
export const SURGE_HEAL_AMOUNT = 10;
export const PHOENIX_HEAL_AMOUNT = 14;
export const FROST_SHIELD_CHIP_DAMAGE = 14;
export const VOID_SHIELD_CHIP_DAMAGE = 16;
export const SOLAR_SHIELD_CHIP_DAMAGE = 18;
export const REFLECT_DAMAGE = 18;
export const EMPOWER_DAMAGE_MULTIPLIER = 1.45;

export const SPELL_SHIELD_CHIP_DAMAGE: Partial<Record<Spell, number>> = {
  frost: FROST_SHIELD_CHIP_DAMAGE,
  void: VOID_SHIELD_CHIP_DAMAGE,
  solar: SOLAR_SHIELD_CHIP_DAMAGE,
};

export type SpellMeta = {
  label: string;
  emoji: string;
  glyph: GlyphKind;
  color: string;
  category: SpellCategory;
  manaCost: number;
  blurb: string;
  statLine: string;
};

export const SPELL_META: Record<Spell, SpellMeta> = {
  shield: {
    label: "Arcane Shield",
    emoji: "🛡️",
    glyph: "circle",
    color: "#38bdf8",
    category: "defense",
    manaCost: SPELL_MANA_COST.shield,
    blurb: "Raise a crystalline dome that absorbs the next incoming spell.",
    statLine: "2 Mana · 1-hit barrier",
  },
  bolt: {
    label: "Fire Bolt",
    emoji: "🔥",
    glyph: "triangle",
    color: "#f59e0b",
    category: "offense",
    manaCost: SPELL_MANA_COST.bolt,
    blurb: "Efficient blazing fireball for reliable turn-by-turn pressure.",
    statLine: "2 Mana · 22 DMG",
  },
  frost: {
    label: "Frost Nova",
    emoji: "❄️",
    glyph: "square",
    color: "#67e8f9",
    category: "pierce",
    manaCost: SPELL_MANA_COST.frost,
    blurb: "Volley of ice shards that shatters shields for 14 pierce damage.",
    statLine: "3 Mana · 28 DMG (14 pierce)",
  },
  lightning: {
    label: "Chain Lightning",
    emoji: "🌩️",
    glyph: "zigzag",
    color: "#a78bfa",
    category: "offense",
    manaCost: SPELL_MANA_COST.lightning,
    blurb: "Instant multi-branch lightning arc striking across the sanctum.",
    statLine: "4 Mana · 38 DMG · instant",
  },
  heal: {
    label: "Arcane Heal",
    emoji: "✨",
    glyph: "infinity",
    color: "#34d399",
    category: "sustain",
    manaCost: SPELL_MANA_COST.heal,
    blurb: "Channel rising emerald runes to restore +32 HP.",
    statLine: "3 Mana · +32 HP",
  },
  meteor: {
    label: "Meteor Storm",
    emoji: "☄️",
    glyph: "spiral",
    color: "#fb7185",
    category: "offense",
    manaCost: SPELL_MANA_COST.meteor,
    blurb: "Summon a molten sky meteor for devastating 56 impact damage.",
    statLine: "6 Mana · 56 DMG",
  },
  reflect: {
    label: "Mirror Ward",
    emoji: "🪞",
    glyph: "circle",
    color: "#e879f9",
    category: "defense",
    manaCost: SPELL_MANA_COST.reflect,
    blurb: "Prismatic ward that blocks the next hit and reflects 18 damage back.",
    statLine: "3 Mana · Block + 18 reflect",
  },
  drain: {
    label: "Shadow Drain",
    emoji: "🦇",
    glyph: "triangle",
    color: "#c084fc",
    category: "sustain",
    manaCost: SPELL_MANA_COST.drain,
    blurb: "Dark soul orb that deals 24 damage and siphons +12 HP if unblocked.",
    statLine: "3 Mana · 24 DMG · +12 HP",
  },
  void: {
    label: "Void Nova",
    emoji: "🌌",
    glyph: "square",
    color: "#818cf8",
    category: "pierce",
    manaCost: SPELL_MANA_COST.void,
    blurb: "Gravity singularity dealing 34 DMG (16 pierce) & strips Surge.",
    statLine: "4 Mana · 34 DMG (16 pierce)",
  },
  solar: {
    label: "Solar Beam",
    emoji: "☀️",
    glyph: "zigzag",
    color: "#facc15",
    category: "pierce",
    manaCost: SPELL_MANA_COST.solar,
    blurb: "Instant golden sunbeam for 42 DMG that scorches shields for 18.",
    statLine: "5 Mana · 42 DMG (18 pierce)",
  },
  surge: {
    label: "Arcane Surge",
    emoji: "⚡",
    glyph: "infinity",
    color: "#2dd4bf",
    category: "buff",
    manaCost: SPELL_MANA_COST.surge,
    blurb: "Empower your wand (+45% next spell DMG) and recover +10 HP.",
    statLine: "2 Mana · Next ×1.45 · +10 HP",
  },
  phoenix: {
    label: "Phoenix Flame",
    emoji: "🦅",
    glyph: "spiral",
    color: "#fb923c",
    category: "offense",
    manaCost: SPELL_MANA_COST.phoenix,
    blurb: "Blazing winged fire wave dealing 48 DMG and restoring +14 HP.",
    statLine: "6 Mana · 48 DMG · +14 HP",
  },
};

export function initialWandState(): WandState {
  return {
    health: { w: WAND_MAX_HEALTH, b: WAND_MAX_HEALTH },
    mana: { w: WAND_STARTING_MANA, b: WAND_STARTING_MANA },
    turn: "w",
    turnNumber: 1,
    shield: { w: false, b: false },
    reflect: { w: false, b: false },
    empowered: { w: false, b: false },
    winner: null,
  };
}

export function opponentColor(color: WandColor): WandColor {
  return color === "w" ? "b" : "w";
}

export function spellForGlyph(
  glyph: GlyphKind,
  loadout?: SpellLoadout,
): Spell {
  if (loadout && isSpell(loadout[glyph])) {
    return loadout[glyph];
  }
  return DEFAULT_WAND_LOADOUT[glyph];
}

export type ApplySpellOptions = {
  /** Training-dummy mode: keep caster's turn and auto-refill mana. */
  freeCast?: boolean;
};

/**
 * Meditate / Pass Turn: banks +2 bonus Mana, restores +8 HP, and passes the
 * turn to the opponent (who receives +3 Mana at the start of their turn).
 */
export function passTurn(
  state: WandState,
  by: WandColor,
  at: number,
  id: number,
): { state: WandState; event: WandEvent | null } {
  if (state.winner || state.turn !== by) return { state, event: null };
  const nextTurn = opponentColor(by);
  const curHp = state.health[by];
  const nextHp = Math.min(WAND_MAX_HEALTH, curHp + WAND_MEDITATE_HEAL);
  const healed = nextHp - curHp;

  const curMana = state.mana[by];
  const casterNextMana = Math.min(WAND_MAX_MANA, curMana + WAND_MEDITATE_MANA_BONUS);
  const manaGained = casterNextMana - curMana;
  const oppNextMana = Math.min(
    WAND_MAX_MANA,
    state.mana[nextTurn] + WAND_MANA_PER_TURN,
  );

  const next: WandState = {
    ...state,
    health: { ...state.health, [by]: nextHp },
    mana: {
      ...state.mana,
      [by]: casterNextMana,
      [nextTurn]: oppNextMana,
    },
    turn: nextTurn,
    turnNumber: state.turnNumber + 1,
  };

  return {
    state: next,
    event: {
      id,
      by,
      spell: "meditate",
      target: by,
      damage: 0,
      manaGained,
      ...(healed > 0 ? { healed } : {}),
      blocked: false,
      health: { ...next.health },
      mana: { ...next.mana },
      turn: next.turn,
      turnNumber: next.turnNumber,
      shield: { ...next.shield },
      reflect: { ...next.reflect },
      empowered: { ...next.empowered },
      winner: next.winner,
      at,
    },
  };
}

export function applySpell(
  state: WandState,
  by: WandColor,
  spell: Spell,
  at: number,
  id: number,
  options: ApplySpellOptions = {},
): { state: WandState; event: WandEvent | null } {
  if (state.winner) return { state, event: null };
  const freeCast = options.freeCast === true;
  if (!freeCast && state.turn !== by) return { state, event: null };

  const cost = SPELL_MANA_COST[spell];
  const currentMana = state.mana?.[by] ?? WAND_STARTING_MANA;
  if (!freeCast && currentMana < cost) return { state, event: null };

  const curReflect = state.reflect ?? { w: false, b: false };
  const curEmpowered = state.empowered ?? { w: false, b: false };
  const target = opponentColor(by);

  const computeNextTurnMana = (winner: WandColor | null) => {
    if (freeCast) {
      return {
        mana: { ...state.mana, [by]: WAND_MAX_MANA },
        turn: state.turn,
        turnNumber: state.turnNumber,
      };
    }
    const spent = Math.max(0, currentMana - cost);
    if (winner) {
      return {
        mana: { ...state.mana, [by]: spent },
        turn: state.turn,
        turnNumber: state.turnNumber,
      };
    }
    const nextOppMana = Math.min(
      WAND_MAX_MANA,
      (state.mana?.[target] ?? WAND_STARTING_MANA) + WAND_MANA_PER_TURN,
    );
    return {
      mana: {
        ...state.mana,
        [by]: spent,
        [target]: nextOppMana,
      },
      turn: target,
      turnNumber: state.turnNumber + 1,
    };
  };

  if (spell === "shield" || spell === "reflect") {
    if (state.shield[by]) return { state, event: null };
    const turnMeta = computeNextTurnMana(null);
    const next: WandState = {
      ...state,
      ...turnMeta,
      shield: { ...state.shield, [by]: true },
      reflect: { ...curReflect, [by]: spell === "reflect" },
      empowered: { ...curEmpowered },
    };
    return {
      state: next,
      event: {
        id,
        by,
        spell,
        target: null,
        damage: 0,
        manaSpent: freeCast ? 0 : cost,
        blocked: false,
        health: { ...next.health },
        mana: { ...next.mana },
        turn: next.turn,
        turnNumber: next.turnNumber,
        shield: { ...next.shield },
        reflect: { ...next.reflect },
        empowered: { ...next.empowered },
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
    const turnMeta = computeNextTurnMana(null);
    const next: WandState = {
      ...state,
      ...turnMeta,
      health: { ...state.health, [by]: nextHp },
      reflect: { ...curReflect },
      empowered: { ...curEmpowered },
    };
    return {
      state: next,
      event: {
        id,
        by,
        spell,
        target: by,
        damage: 0,
        manaSpent: freeCast ? 0 : cost,
        healed,
        blocked: false,
        health: { ...next.health },
        mana: { ...next.mana },
        turn: next.turn,
        turnNumber: next.turnNumber,
        shield: { ...next.shield },
        reflect: { ...next.reflect },
        empowered: { ...next.empowered },
        winner: next.winner,
        at,
      },
    };
  }

  if (spell === "surge") {
    const currentHp = state.health[by];
    if (curEmpowered[by] && currentHp >= WAND_MAX_HEALTH) {
      return { state, event: null };
    }
    const nextHp = Math.min(WAND_MAX_HEALTH, currentHp + SURGE_HEAL_AMOUNT);
    const healed = nextHp - currentHp;
    const turnMeta = computeNextTurnMana(null);
    const next: WandState = {
      ...state,
      ...turnMeta,
      health: { ...state.health, [by]: nextHp },
      reflect: { ...curReflect },
      empowered: { ...curEmpowered, [by]: true },
    };
    return {
      state: next,
      event: {
        id,
        by,
        spell,
        target: by,
        damage: 0,
        manaSpent: freeCast ? 0 : cost,
        ...(healed > 0 ? { healed } : {}),
        blocked: false,
        health: { ...next.health },
        mana: { ...next.mana },
        turn: next.turn,
        turnNumber: next.turnNumber,
        shield: { ...next.shield },
        reflect: { ...next.reflect },
        empowered: { ...next.empowered },
        winner: next.winner,
        at,
      },
    };
  }

  const blocked = state.shield[target];
  const wasReflect = blocked && curReflect[target];
  const wasEmpowered = curEmpowered[by];

  const baseDamage = SPELL_DAMAGE[spell];
  const chipDamage = SPELL_SHIELD_CHIP_DAMAGE[spell] ?? 0;
  const rawDamage = blocked
    ? chipDamage
    : wasEmpowered
      ? Math.round(baseDamage * EMPOWER_DAMAGE_MULTIPLIER)
      : baseDamage;

  const reflectedDamage = wasReflect ? REFLECT_DAMAGE : 0;

  let selfHeal = 0;
  if (spell === "drain" && !blocked) {
    selfHeal = DRAIN_HEAL_AMOUNT;
  } else if (spell === "phoenix") {
    selfHeal = PHOENIX_HEAL_AMOUNT;
  }

  const targetHp = Math.max(0, state.health[target] - rawDamage);
  const casterHpAfterReflect = Math.max(0, state.health[by] - reflectedDamage);
  const casterHpFinal =
    casterHpAfterReflect > 0
      ? Math.min(WAND_MAX_HEALTH, casterHpAfterReflect + selfHeal)
      : 0;
  const actualHealed =
    casterHpAfterReflect > 0 ? casterHpFinal - casterHpAfterReflect : 0;

  const health: Record<WandColor, number> = {
    ...state.health,
    [target]: targetHp,
    [by]: casterHpFinal,
  };

  let winner: WandColor | null = state.winner;
  if (targetHp <= 0) {
    winner = by;
  } else if (casterHpFinal <= 0) {
    winner = target;
  }

  const strippedEmpower = spell === "void" && !blocked && curEmpowered[target];
  const nextEmpowered: Record<WandColor, boolean> = {
    ...curEmpowered,
    [by]: false,
    ...(strippedEmpower ? { [target]: false } : {}),
  };

  const turnMeta = computeNextTurnMana(winner);
  const next: WandState = {
    health,
    ...turnMeta,
    shield: {
      ...state.shield,
      [target]: blocked ? false : state.shield[target],
    },
    reflect: {
      ...curReflect,
      [target]: blocked ? false : curReflect[target],
    },
    empowered: nextEmpowered,
    winner,
  };

  return {
    state: next,
    event: {
      id,
      by,
      spell,
      target,
      damage: rawDamage,
      manaSpent: freeCast ? 0 : cost,
      ...(actualHealed > 0 ? { healed: actualHealed } : {}),
      ...(reflectedDamage > 0 ? { reflectedDamage } : {}),
      ...(wasEmpowered && !blocked ? { empoweredHit: true } : {}),
      ...(strippedEmpower ? { strippedEmpower: true } : {}),
      blocked,
      health: { ...next.health },
      mana: { ...next.mana },
      turn: next.turn,
      turnNumber: next.turnNumber,
      shield: { ...next.shield },
      reflect: { ...next.reflect },
      empowered: { ...next.empowered },
      winner: next.winner,
      at,
    },
  };
}

function parseBoolPair(raw: unknown): Record<WandColor, boolean> {
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.w === "boolean" && typeof rec.b === "boolean") {
      return { w: rec.w, b: rec.b };
    }
  }
  return { w: false, b: false };
}

function parseManaPair(raw: unknown): Record<WandColor, number> {
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (
      typeof rec.w === "number" &&
      typeof rec.b === "number" &&
      Number.isFinite(rec.w) &&
      Number.isFinite(rec.b)
    ) {
      return {
        w: Math.max(0, Math.min(WAND_MAX_MANA, Math.round(rec.w))),
        b: Math.max(0, Math.min(WAND_MAX_MANA, Math.round(rec.b))),
      };
    }
  }
  return { w: WAND_STARTING_MANA, b: WAND_STARTING_MANA };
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
  const turn: WandColor = value.turn === "b" ? "b" : "w";
  const turnNumber =
    typeof value.turnNumber === "number" && Number.isFinite(value.turnNumber)
      ? Math.max(1, Math.round(value.turnNumber))
      : 1;
  return {
    health: {
      w: Math.max(0, Math.min(WAND_MAX_HEALTH, Math.round(w))),
      b: Math.max(0, Math.min(WAND_MAX_HEALTH, Math.round(b))),
    },
    mana: parseManaPair(value.mana),
    turn,
    turnNumber,
    shield: { w: shield.w, b: shield.b },
    reflect: parseBoolPair(value.reflect),
    empowered: parseBoolPair(value.empowered),
    winner,
  };
}

export function parseWandEvent(raw: unknown): WandEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const validSpell = value.spell === "meditate" || isSpell(value.spell);
  if (
    typeof value.id !== "number" ||
    (value.by !== "w" && value.by !== "b") ||
    !validSpell ||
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
  const turn: WandColor = value.turn === "b" ? "b" : "w";
  const turnNumber =
    typeof value.turnNumber === "number" && Number.isFinite(value.turnNumber)
      ? Math.max(1, Math.round(value.turnNumber))
      : 1;
  return {
    id: value.id,
    by: value.by,
    spell: value.spell as Spell | "meditate",
    target: value.target,
    damage: value.damage,
    ...(typeof value.manaSpent === "number" ? { manaSpent: value.manaSpent } : {}),
    ...(typeof value.manaGained === "number" ? { manaGained: value.manaGained } : {}),
    ...(typeof value.healed === "number" ? { healed: value.healed } : {}),
    ...(typeof value.reflectedDamage === "number"
      ? { reflectedDamage: value.reflectedDamage }
      : {}),
    ...(value.empoweredHit === true ? { empoweredHit: true } : {}),
    ...(value.strippedEmpower === true ? { strippedEmpower: true } : {}),
    blocked: value.blocked,
    health: { w: health.w, b: health.b },
    mana: parseManaPair(value.mana),
    turn,
    turnNumber,
    shield: { w: shield.w, b: shield.b },
    ...(value.reflect ? { reflect: parseBoolPair(value.reflect) } : {}),
    ...(value.empowered ? { empowered: parseBoolPair(value.empowered) } : {}),
    winner,
    at: value.at,
  };
}

export type WandAiOptions = {
  allowedSpells?: readonly Spell[];
};

const ATTACK_SPELLS_BY_DMG: readonly Spell[] = [
  "meteor",
  "phoenix",
  "solar",
  "lightning",
  "void",
  "frost",
  "drain",
  "bolt",
];

const PIERCE_SPELLS: readonly Spell[] = ["solar", "void", "frost"];

/**
 * Picks a tactical turn-based action for the Wand Duel AI opponent while
 * managing Mana:
 *  - takes immediate lethal (or pierce lethal through shields);
 *  - counters active player shields with pierce spells or cheap Fire Bolt;
 *  - raises Shield/Mirror Ward when threatened by a high-mana or Surged opponent;
 *  - heals when low HP, sets up Surge combos when ahead on Mana;
 *  - returns `"meditate"` when no spell is affordable or saving Mana for a nuke.
 */
export function chooseWandAiSpell(
  state: WandState,
  aiColor: WandColor,
  options: WandAiOptions = {},
): Spell | "meditate" | null {
  if (state.winner || state.turn !== aiColor) return null;
  const allowedSet = new Set<Spell>(
    options.allowedSpells ?? [
      "shield",
      "bolt",
      "frost",
      "lightning",
      "heal",
      "meteor",
    ],
  );
  const myMana = state.mana[aiColor];
  const canCast = (spell: Spell) =>
    allowedSet.has(spell) && myMana >= SPELL_MANA_COST[spell];

  const opp = opponentColor(aiColor);
  const myHp = state.health[aiColor];
  const oppHp = state.health[opp];
  const oppMana = state.mana[opp];
  const myShield = state.shield[aiColor];
  const oppShield = state.shield[opp];
  const myEmpowered = state.empowered?.[aiColor] ?? false;
  const oppEmpowered = state.empowered?.[opp] ?? false;

  const effectiveDamage = (spell: Spell) =>
    myEmpowered
      ? Math.round(SPELL_DAMAGE[spell] * EMPOWER_DAMAGE_MULTIPLIER)
      : SPELL_DAMAGE[spell];

  // 1. Immediate lethal (cheapest lethal spell first)
  if (!oppShield) {
    for (const spell of [...ATTACK_SPELLS_BY_DMG].reverse()) {
      if (canCast(spell) && effectiveDamage(spell) >= oppHp) {
        return spell;
      }
    }
  } else {
    for (const spell of PIERCE_SPELLS) {
      const chip = SPELL_SHIELD_CHIP_DAMAGE[spell] ?? 0;
      if (chip >= oppHp && canCast(spell)) {
        return spell;
      }
    }
  }

  // 2. Counter opponent's active shield with pierce spells or cheap Bolt
  if (oppShield) {
    if (canCast("void") && oppEmpowered) return "void";
    if (canCast("frost")) return "frost";
    if (canCast("void")) return "void";
    if (canCast("bolt")) return "bolt";
    if (!myShield && myHp < WAND_MAX_HEALTH * 0.85) {
      if (canCast("reflect")) return "reflect";
      if (canCast("shield")) return "shield";
    }
    if (!myEmpowered && canCast("surge")) return "surge";
    if (canCast("solar")) return "solar";
    return "meditate";
  }

  // 3. Survival & defense against high-mana or Surged opponent
  if (myHp <= 85 && canCast("heal")) return "heal";
  if (!myShield && (oppEmpowered || oppMana >= 5) && myHp <= 145) {
    if (canCast("reflect")) return "reflect";
    if (canCast("shield")) return "shield";
  }

  // 4. Strip opponent Surge with Void Nova
  if (oppEmpowered && canCast("void")) return "void";

  // 5. Set up Arcane Surge when we'll have enough mana next turn for a heavy hit
  const manaNextTurn = Math.min(
    WAND_MAX_MANA,
    myMana - SPELL_MANA_COST.surge + WAND_MANA_PER_TURN,
  );
  if (
    !myEmpowered &&
    canCast("surge") &&
    oppHp > 45 &&
    manaNextTurn >= 4 &&
    (allowedSet.has("meteor") ||
      allowedSet.has("phoenix") ||
      allowedSet.has("solar") ||
      allowedSet.has("lightning"))
  ) {
    return "surge";
  }

  // 6. Highest-impact affordable attack (prefer lifesteal/phoenix when injured)
  if (myHp <= 150 && canCast("phoenix")) return "phoenix";
  if (myHp <= 150 && canCast("drain") && myMana <= 4) return "drain";

  for (const spell of ATTACK_SPELLS_BY_DMG) {
    if (canCast(spell)) return spell;
  }

  // 7. Utility or Meditate to build mana
  if (myHp <= 165 && canCast("heal")) return "heal";
  if (!myShield && canCast("reflect")) return "reflect";
  if (!myShield && canCast("shield")) return "shield";
  return "meditate";
}
