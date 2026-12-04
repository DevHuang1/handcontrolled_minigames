/**
 * Wand Duel rules (host-authoritative).
 *
 * Twelve arcane spells across 6 drawable glyph slots:
 *   Classic 6:
 *     - shield    (circle)   -> Arcane Shield (absorbs next incoming spell)
 *     - bolt      (triangle) -> Fire Bolt (12 dmg, fast 1.2s CD)
 *     - frost     (square)   -> Frost Nova (15 dmg, shatters shields for 6 chip dmg)
 *     - lightning (zigzag)   -> Chain Lightning (20 dmg, instant)
 *     - heal      (infinity) -> Arcane Heal (+16 HP)
 *     - meteor    (spiral)   -> Meteor Storm (26 dmg, heavy)
 *   Expanded 6:
 *     - reflect   (circle)   -> Mirror Ward (blocks next spell & reflects 10 dmg)
 *     - drain     (triangle) -> Shadow Drain (13 dmg & siphons +7 HP when unblocked)
 *     - void      (square)   -> Void Nova (18 dmg, 8 chip dmg through shields, strips Surge)
 *     - solar     (zigzag)   -> Solar Beam (22 dmg, instant beam, 8 chip dmg through shields)
 *     - surge     (infinity) -> Arcane Surge (+5 HP & empowers next attack for +50% dmg)
 *     - phoenix   (spiral)   -> Phoenix Flame (24 dmg wave & restores +6 HP)
 *
 * Players choose 6 spells (one per drawable glyph) before entering a match.
 * The host owns health/shields/buffs; clients send recognized spell IDs and
 * render the resulting events.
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
    tagline: "Balanced elemental mastery across all 6 classic spells.",
    loadout: { ...DEFAULT_WAND_LOADOUT },
  },
  {
    id: "pyromancer",
    name: "Solar Pyromancer",
    tagline: "High-burst fire, empowered combos, and barrier-melting beams.",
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
    tagline: "Mirror rebounds, soul lifesteal, and void shield-breakers.",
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
    tagline: "Counter-play deck built around Mirror Ward, Surge, and Solar pierce.",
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
      // Fall back to default or first unused spell so all 6 slots remain unique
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
  shield: Record<WandColor, boolean>;
  reflect: Record<WandColor, boolean>;
  empowered: Record<WandColor, boolean>;
  winner: WandColor | null;
};

export type WandEvent = {
  id: number;
  by: WandColor;
  spell: Spell;
  target: WandColor | null;
  damage: number;
  healed?: number;
  reflectedDamage?: number;
  empoweredHit?: boolean;
  strippedEmpower?: boolean;
  blocked: boolean;
  health: Record<WandColor, number>;
  shield: Record<WandColor, boolean>;
  reflect?: Record<WandColor, boolean>;
  empowered?: Record<WandColor, boolean>;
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
  reflect: 7000,
  drain: 3800,
  void: 4200,
  solar: 4500,
  surge: 5500,
  phoenix: 6200,
};

export const SPELL_DAMAGE: Record<Spell, number> = {
  shield: 0,
  bolt: 12,
  frost: 15,
  lightning: 20,
  heal: 0,
  meteor: 26,
  reflect: 0,
  drain: 13,
  void: 18,
  solar: 22,
  surge: 0,
  phoenix: 24,
};

export const SPELL_HEAL_AMOUNT = 16;
export const DRAIN_HEAL_AMOUNT = 7;
export const SURGE_HEAL_AMOUNT = 5;
export const PHOENIX_HEAL_AMOUNT = 6;
export const FROST_SHIELD_CHIP_DAMAGE = 6;
export const VOID_SHIELD_CHIP_DAMAGE = 8;
export const SOLAR_SHIELD_CHIP_DAMAGE = 8;
export const REFLECT_DAMAGE = 10;
export const EMPOWER_DAMAGE_MULTIPLIER = 1.5;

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
    blurb: "Raise a crystalline dome that absorbs the next incoming spell.",
    statLine: "1-hit barrier · 6s CD",
  },
  bolt: {
    label: "Fire Bolt",
    emoji: "🔥",
    glyph: "triangle",
    color: "#f59e0b",
    category: "offense",
    blurb: "Hurl a rapid blazing fireball for relentless pressure.",
    statLine: "12 DMG · 1.2s CD",
  },
  frost: {
    label: "Frost Nova",
    emoji: "❄️",
    glyph: "square",
    color: "#67e8f9",
    category: "pierce",
    blurb: "Volley of ice shards that shatters barriers for 6 chip damage.",
    statLine: "15 DMG (6 pierce) · 3.2s CD",
  },
  lightning: {
    label: "Chain Lightning",
    emoji: "🌩️",
    glyph: "zigzag",
    color: "#a78bfa",
    category: "offense",
    blurb: "Instant multi-branch lightning arc striking across the arena.",
    statLine: "20 DMG · instant · 3.5s CD",
  },
  heal: {
    label: "Arcane Heal",
    emoji: "✨",
    glyph: "infinity",
    color: "#34d399",
    category: "sustain",
    blurb: "Channel rising emerald runes to restore +16 HP.",
    statLine: "+16 HP · 5.5s CD",
  },
  meteor: {
    label: "Meteor Storm",
    emoji: "☄️",
    glyph: "spiral",
    color: "#fb7185",
    category: "offense",
    blurb: "Summon a molten sky meteor for massive impact damage.",
    statLine: "26 DMG · 5s CD",
  },
  reflect: {
    label: "Mirror Ward",
    emoji: "🪞",
    glyph: "circle",
    color: "#e879f9",
    category: "defense",
    blurb: "Prismatic ward that blocks the next hit and reflects 10 damage back.",
    statLine: "Block + 10 reflect · 7s CD",
  },
  drain: {
    label: "Shadow Drain",
    emoji: "🦇",
    glyph: "triangle",
    color: "#c084fc",
    category: "sustain",
    blurb: "Dark soul orb that deals 13 damage and siphons +7 HP if unblocked.",
    statLine: "13 DMG · +7 HP · 3.8s CD",
  },
  void: {
    label: "Void Nova",
    emoji: "🌌",
    glyph: "square",
    color: "#818cf8",
    category: "pierce",
    blurb: "Gravity singularity dealing 18 DMG (8 through shields) & strips Surge.",
    statLine: "18 DMG (8 pierce) · 4.2s CD",
  },
  solar: {
    label: "Solar Beam",
    emoji: "☀️",
    glyph: "zigzag",
    color: "#facc15",
    category: "pierce",
    blurb: "Instant golden sunbeam for 22 DMG that scorches shields for 8 chip.",
    statLine: "22 DMG (8 pierce) · 4.5s CD",
  },
  surge: {
    label: "Arcane Surge",
    emoji: "⚡",
    glyph: "infinity",
    color: "#2dd4bf",
    category: "buff",
    blurb: "Empower your wand (+50% next spell DMG) and recover +5 HP.",
    statLine: "Next DMG ×1.5 · +5 HP · 5.5s CD",
  },
  phoenix: {
    label: "Phoenix Flame",
    emoji: "🦅",
    glyph: "spiral",
    color: "#fb923c",
    category: "offense",
    blurb: "Blazing winged fire wave dealing 24 DMG and restoring +6 HP.",
    statLine: "24 DMG · +6 HP · 6.2s CD",
  },
};

export function initialWandState(): WandState {
  return {
    health: { w: WAND_MAX_HEALTH, b: WAND_MAX_HEALTH },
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

export function applySpell(
  state: WandState,
  by: WandColor,
  spell: Spell,
  at: number,
  id: number,
): { state: WandState; event: WandEvent | null } {
  if (state.winner) return { state, event: null };

  const curReflect = state.reflect ?? { w: false, b: false };
  const curEmpowered = state.empowered ?? { w: false, b: false };

  if (spell === "shield" || spell === "reflect") {
    if (state.shield[by]) return { state, event: null };
    const next: WandState = {
      ...state,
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
        blocked: false,
        health: { ...next.health },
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
    const next: WandState = {
      ...state,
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
        healed,
        blocked: false,
        health: { ...next.health },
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
    const next: WandState = {
      ...state,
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
        ...(healed > 0 ? { healed } : {}),
        blocked: false,
        health: { ...next.health },
        shield: { ...next.shield },
        reflect: { ...next.reflect },
        empowered: { ...next.empowered },
        winner: next.winner,
        at,
      },
    };
  }

  const target = opponentColor(by);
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

  const next: WandState = {
    health,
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
      ...(actualHealed > 0 ? { healed: actualHealed } : {}),
      ...(reflectedDamage > 0 ? { reflectedDamage } : {}),
      ...(wasEmpowered && !blocked ? { empoweredHit: true } : {}),
      ...(strippedEmpower ? { strippedEmpower: true } : {}),
      blocked,
      health: { ...next.health },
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
    reflect: parseBoolPair(value.reflect),
    empowered: parseBoolPair(value.empowered),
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
    ...(typeof value.reflectedDamage === "number"
      ? { reflectedDamage: value.reflectedDamage }
      : {}),
    ...(value.empoweredHit === true ? { empoweredHit: true } : {}),
    ...(value.strippedEmpower === true ? { strippedEmpower: true } : {}),
    blocked: value.blocked,
    health: { w: health.w, b: health.b },
    shield: { w: shield.w, b: shield.b },
    ...(value.reflect ? { reflect: parseBoolPair(value.reflect) } : {}),
    ...(value.empowered ? { empowered: parseBoolPair(value.empowered) } : {}),
    winner,
    at: value.at,
  };
}

/**
 * Picks a tactical spell for the Wand Duel AI opponent while respecting every
 * spell's cooldown and optional 6-spell loadout:
 *  - finishes low-HP unshielded players immediately (accounting for Empowered);
 *  - uses shield-piercing spells (Void Nova, Solar Beam, Frost Nova) or cheap
 *    Fire Bolt to break active player shields instead of wasting Meteor;
 *  - raises Mirror Ward / Shield and casts Arcane Heal / Surge when hurt;
 *  - when player cooldowns are supplied, anticipates a ready burst, avoids
 *    feeding big spells into a ready shield, and baits with cheap spells;
 *  - otherwise casts the highest-impact off-cooldown damage spell.
 */
export type WandAiOptions = {
  playerLastCastAt?: Partial<Record<Spell, number>>;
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

const PIERCE_SPELLS: readonly Spell[] = ["void", "solar", "frost"];

export function chooseWandAiSpell(
  state: WandState,
  aiColor: WandColor,
  lastCastAt: Partial<Record<Spell, number>>,
  now: number,
  options: WandAiOptions = {},
): Spell | null {
  if (state.winner) return null;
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
  const isReady = (spell: Spell) =>
    allowedSet.has(spell) &&
    now >= (lastCastAt[spell] ?? 0) + SPELL_COOLDOWNS_MS[spell];

  const opp = opponentColor(aiColor);
  const myHp = state.health[aiColor];
  const oppHp = state.health[opp];
  const myShield = state.shield[aiColor];
  const oppShield = state.shield[opp];
  const myEmpowered = state.empowered?.[aiColor] ?? false;

  const effectiveDamage = (spell: Spell) =>
    myEmpowered
      ? Math.round(SPELL_DAMAGE[spell] * EMPOWER_DAMAGE_MULTIPLIER)
      : SPELL_DAMAGE[spell];

  const hasPlayerRead = options.playerLastCastAt !== undefined;
  const playerReady = (spell: Spell) => {
    const last = options.playerLastCastAt?.[spell];
    if (last === undefined) return true;
    return now >= last + SPELL_COOLDOWNS_MS[spell];
  };
  const playerDamageReady = (
    ["bolt", "frost", "lightning", "meteor"] as const
  ).filter(playerReady);
  const playerBurstPotential = playerDamageReady.reduce(
    (total, spell) => total + SPELL_DAMAGE[spell],
    0,
  );
  const playerCanBurst =
    hasPlayerRead && playerBurstPotential >= Math.max(18, myHp * 0.5);
  const playerShieldReady = playerReady("shield") || playerReady("reflect");

  // 1. Immediate lethal if opponent is unshielded, or chip lethal through shield.
  if (!oppShield) {
    for (const spell of [...ATTACK_SPELLS_BY_DMG].reverse()) {
      if (isReady(spell) && effectiveDamage(spell) >= oppHp) {
        return spell;
      }
    }
  } else {
    for (const spell of PIERCE_SPELLS) {
      const chip = SPELL_SHIELD_CHIP_DAMAGE[spell] ?? 0;
      if (chip >= oppHp && isReady(spell)) {
        return spell;
      }
    }
  }

  // 2. If opponent is shielded, shatter with pierce spells or pop cheaply with Bolt.
  if (oppShield) {
    for (const spell of PIERCE_SPELLS) {
      if (isReady(spell)) return spell;
    }
    if (!myShield && myHp <= 95) {
      if (isReady("reflect")) return "reflect";
      if (isReady("shield")) return "shield";
    }
    if (myHp <= 65 && isReady("heal")) return "heal";
    if (!myEmpowered && isReady("surge")) return "surge";
    if (isReady("bolt")) return "bolt";
    if (isReady("drain")) return "drain";
    return null;
  }

  // 3. Survival & defense before getting bursted by Meteor/Lightning combos.
  if (myHp <= 62 && isReady("heal")) return "heal";
  if (
    !myShield &&
    myHp <= 95 &&
    (!hasPlayerRead || playerCanBurst || playerDamageReady.length > 0)
  ) {
    if (isReady("reflect")) return "reflect";
    if (isReady("shield")) return "shield";
  }

  // 4. If the player's shield is ready, bait it with a cheap Bolt first.
  const hasHeavyReady =
    isReady("meteor") ||
    isReady("phoenix") ||
    isReady("lightning") ||
    isReady("solar");
  if (hasPlayerRead && playerShieldReady && oppHp > 35 && hasHeavyReady) {
    if (isReady("bolt")) return "bolt";
    if (
      !isReady("frost") &&
      !isReady("void") &&
      !isReady("solar")
    ) {
      if (myHp <= 84 && isReady("heal")) return "heal";
      if (!myEmpowered && isReady("surge")) return "surge";
      if (!myShield && isReady("reflect")) return "reflect";
      if (!myShield && isReady("shield")) return "shield";
      return null;
    }
  }

  // 4b. Empower before unleashing a heavy spell when safe.
  if (
    !myEmpowered &&
    isReady("surge") &&
    oppHp > 24 &&
    (isReady("meteor") || isReady("phoenix") || isReady("lightning") || isReady("solar"))
  ) {
    return "surge";
  }

  // 5. Highest-value offensive cast (favoring drain/phoenix when injured).
  if (myHp <= 75 && isReady("phoenix")) return "phoenix";
  if (myHp <= 75 && isReady("drain")) return "drain";
  for (const spell of ATTACK_SPELLS_BY_DMG) {
    if (isReady(spell)) return spell;
  }

  // 6. Top off health or raise barrier between cooldowns.
  if (myHp <= 84 && isReady("heal")) return "heal";
  if (!myEmpowered && isReady("surge")) return "surge";
  if (
    !myShield &&
    (!hasPlayerRead || playerCanBurst || playerDamageReady.length > 0)
  ) {
    if (isReady("reflect")) return "reflect";
    if (isReady("shield")) return "shield";
  }
  return null;
}
