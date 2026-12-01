/**
 * Avatar catalogue for the 3D arena.
 *
 * The player and opponent rigs are procedural (see lib/avatarModels3D.ts), so a
 * "model" here is a character preset: a palette plus a decoration layer
 * (helmet, robe, visor, flight rig, armour...) applied by
 * lib/avatarCharacters3D.ts. The animation contract stays identical: the
 * player's hand follows the tracked hand and the opponent keeps the
 * visor/antenna emote rig. This gives distinct silhouettes without shipping
 * multiple external GLB rigs or destabilising the gesture choreography.
 */

export type HumanAvatarStyle = "classic" | "knight" | "scholar" | "cyber";
export type RobotAvatarStyle = "sentio" | "titan" | "oracle" | "scout";

export type AvatarStyles = {
  player: HumanAvatarStyle;
  opponent: RobotAvatarStyle;
};

export type AvatarOption<T extends string> = {
  id: T;
  label: string;
  blurb: string;
  /** CSS-ready colours for the picker swatches. */
  swatches: string[];
};

export const DEFAULT_AVATAR_STYLES: AvatarStyles = {
  player: "classic",
  opponent: "sentio",
};

export const AVATAR_STORAGE_KEY = "sentio-avatar-styles-v1";

export const HUMAN_AVATAR_OPTIONS: AvatarOption<HumanAvatarStyle>[] = [
  {
    id: "classic",
    label: "Classic",
    blurb: "Blue tailored suit, warm skin, dark hair.",
    swatches: ["#1e3f9e", "#e2a882", "#221610"],
  },
  {
    id: "knight",
    label: "Knight",
    blurb: "Crimson cape, steel helmet, pauldrons and visor slit.",
    swatches: ["#6b7480", "#8f1d2c", "#d4af37"],
  },
  {
    id: "scholar",
    label: "Scholar",
    blurb: "Jade robe, wide-brim hat, beard and round glasses.",
    swatches: ["#0f5132", "#d9b26f", "#d4af37"],
  },
  {
    id: "cyber",
    label: "Cyber",
    blurb: "Midnight techwear, glowing visor, headset and backpack.",
    swatches: ["#111827", "#60a5fa", "#22d3ee"],
  },
];

export const ROBOT_AVATAR_OPTIONS: AvatarOption<RobotAvatarStyle>[] = [
  {
    id: "sentio",
    label: "Sentio",
    blurb: "White alloy shell with cyan visor and core.",
    swatches: ["#d9e2ec", "#22d3ee", "#67d8ef"],
  },
  {
    id: "titan",
    label: "Titan",
    blurb: "Ember heavy armour, horned helm, chest plate and thrusters.",
    swatches: ["#3b2a22", "#c98b5a", "#f59e0b"],
  },
  {
    id: "oracle",
    label: "Oracle",
    blurb: "Nova halo, floating rings, crest and translucent robe panels.",
    swatches: ["#2a2338", "#a78bfa", "#d946ef"],
  },
  {
    id: "scout",
    label: "Scout",
    blurb: "Chrome antenna array, winglets and a wide glowing visor bar.",
    swatches: ["#f1f5f9", "#eab308", "#ffffff"],
  },
];

const HUMAN_IDS = new Set<HumanAvatarStyle>(
  HUMAN_AVATAR_OPTIONS.map((option) => option.id),
);
const ROBOT_IDS = new Set<RobotAvatarStyle>(
  ROBOT_AVATAR_OPTIONS.map((option) => option.id),
);

export function isHumanAvatarStyle(value: unknown): value is HumanAvatarStyle {
  return typeof value === "string" && HUMAN_IDS.has(value as HumanAvatarStyle);
}

export function isRobotAvatarStyle(value: unknown): value is RobotAvatarStyle {
  return typeof value === "string" && ROBOT_IDS.has(value as RobotAvatarStyle);
}

/** Parse persisted/incoming styles without ever throwing. */
export function parseAvatarStyles(raw: unknown): AvatarStyles {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_AVATAR_STYLES };
    }
  }
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_AVATAR_STYLES };
  }
  const record = value as Record<string, unknown>;
  return {
    player: isHumanAvatarStyle(record.player)
      ? record.player
      : DEFAULT_AVATAR_STYLES.player,
    opponent: isRobotAvatarStyle(record.opponent)
      ? record.opponent
      : DEFAULT_AVATAR_STYLES.opponent,
  };
}

export type HumanAvatarPalette = {
  skin: number;
  skinFace: number;
  skinShade: number;
  skinSheen: number;
  skinFaceSheen: number;
  skinShadeSheen: number;
  jacket: number;
  jacketLapel: number;
  jacketSeam: number;
  jacketSheen: number;
  lapelSheen: number;
  shirt: number;
  pocket: number;
  pants: number;
  pantsSheen: number;
  leather: number;
  sole: number;
  hair: number;
  hairSheen: number;
  hairHighlight: number;
  hairHighlightSheen: number;
  iris: number;
  lip: number;
};

export type RobotAvatarPalette = {
  shell: number;
  shellAccent: number;
  trim: number;
  carbon: number;
  joint: number;
  visorGlass: number;
  hand: number;
  handEmissive: number;
  glow: number;
  glowEmissive: number;
  softGlow: number;
  softGlowEmissive: number;
  visorGlow: number;
  visorGlowEmissive: number;
};

export const HUMAN_AVATAR_PALETTES: Record<
  HumanAvatarStyle,
  HumanAvatarPalette
> = {
  classic: {
    skin: 0xe2a882,
    skinFace: 0xeab48e,
    skinShade: 0xc98c68,
    skinSheen: 0xf6ccb0,
    skinFaceSheen: 0xfad5bc,
    skinShadeSheen: 0xe8b596,
    jacket: 0x1e3f9e,
    jacketLapel: 0x193380,
    jacketSeam: 0x132660,
    jacketSheen: 0x60a5fa,
    lapelSheen: 0x3b82f6,
    shirt: 0xeef2f7,
    pocket: 0xf8fafc,
    pants: 0x182030,
    pantsSheen: 0x334155,
    leather: 0x13161e,
    sole: 0xdbe4ef,
    hair: 0x221610,
    hairSheen: 0x6b442a,
    hairHighlight: 0x3b2417,
    hairHighlightSheen: 0x7c4f31,
    iris: 0x3b2316,
    lip: 0xa65858,
  },
  knight: {
    skin: 0xb97a5a,
    skinFace: 0xc98a68,
    skinShade: 0x9a6248,
    skinSheen: 0xd9a082,
    skinFaceSheen: 0xe0aa8c,
    skinShadeSheen: 0xb87a5c,
    jacket: 0x8f1d2c,
    jacketLapel: 0x6f1421,
    jacketSeam: 0x4c0d17,
    jacketSheen: 0xf87171,
    lapelSheen: 0xef4444,
    shirt: 0xf5f5f4,
    pocket: 0xfef2f2,
    pants: 0x1c1416,
    pantsSheen: 0x4c1d24,
    leather: 0x120c0e,
    sole: 0xe7dcd8,
    hair: 0x120d0a,
    hairSheen: 0x4a2f20,
    hairHighlight: 0x241811,
    hairHighlightSheen: 0x6b442a,
    iris: 0x5b3a24,
    lip: 0x8f3f45,
  },
  scholar: {
    skin: 0xf0c8a8,
    skinFace: 0xf6d4b8,
    skinShade: 0xd6a888,
    skinSheen: 0xffe0c8,
    skinFaceSheen: 0xffe8d4,
    skinShadeSheen: 0xe8c0a0,
    jacket: 0x0f5132,
    jacketLapel: 0x0b3d26,
    jacketSeam: 0x072a1a,
    jacketSheen: 0x34d399,
    lapelSheen: 0x10b981,
    shirt: 0xf8fafc,
    pocket: 0xf0fdf4,
    pants: 0x14231b,
    pantsSheen: 0x2f5e45,
    leather: 0x0f1512,
    sole: 0xdbe4dc,
    hair: 0xd9b26f,
    hairSheen: 0xf3d29a,
    hairHighlight: 0xb98d45,
    hairHighlightSheen: 0xd9b26f,
    iris: 0x2f6f4f,
    lip: 0xb06a63,
  },
  cyber: {
    skin: 0x8d5a44,
    skinFace: 0x9d6a52,
    skinShade: 0x744632,
    skinSheen: 0xb07a60,
    skinFaceSheen: 0xc08a72,
    skinShadeSheen: 0x94604a,
    jacket: 0x111827,
    jacketLapel: 0x0b1220,
    jacketSeam: 0x060a12,
    jacketSheen: 0x60a5fa,
    lapelSheen: 0x3b82f6,
    shirt: 0xe2e8f0,
    pocket: 0xf8fafc,
    pants: 0x0b0f17,
    pantsSheen: 0x334155,
    leather: 0x080a0e,
    sole: 0xcbd5e1,
    hair: 0x0b0b0d,
    hairSheen: 0x2b2b30,
    hairHighlight: 0x1a1a1e,
    hairHighlightSheen: 0x3f3f46,
    iris: 0x2b1a12,
    lip: 0x7a3f3f,
  },
};

export const ROBOT_AVATAR_PALETTES: Record<
  RobotAvatarStyle,
  RobotAvatarPalette
> = {
  sentio: {
    shell: 0xd9e2ec,
    shellAccent: 0xc2cedb,
    trim: 0x9aa8b8,
    carbon: 0x1a2536,
    joint: 0x0b111c,
    visorGlass: 0x050a12,
    hand: 0x67d8ef,
    handEmissive: 0x0e7490,
    glow: 0xb8f6ff,
    glowEmissive: 0x22d3ee,
    softGlow: 0x67e8f9,
    softGlowEmissive: 0x06b6d4,
    visorGlow: 0xcffafe,
    visorGlowEmissive: 0x22d3ee,
  },
  titan: {
    shell: 0x3b2a22,
    shellAccent: 0x5a3b2a,
    trim: 0xc98b5a,
    carbon: 0x1a1210,
    joint: 0x120b09,
    visorGlass: 0x0a0503,
    hand: 0xf59e0b,
    handEmissive: 0x92400e,
    glow: 0xfde68a,
    glowEmissive: 0xf59e0b,
    softGlow: 0xfb923c,
    softGlowEmissive: 0xea580c,
    visorGlow: 0xfed7aa,
    visorGlowEmissive: 0xfb923c,
  },
  oracle: {
    shell: 0x2a2338,
    shellAccent: 0x3b2f52,
    trim: 0xa78bfa,
    carbon: 0x16121f,
    joint: 0x0d0a14,
    visorGlass: 0x06040b,
    hand: 0xf0abfc,
    handEmissive: 0xa21caf,
    glow: 0xe9d5ff,
    glowEmissive: 0xc026d3,
    softGlow: 0xe879f9,
    softGlowEmissive: 0xa21caf,
    visorGlow: 0xfae8ff,
    visorGlowEmissive: 0xd946ef,
  },
  scout: {
    shell: 0xf1f5f9,
    shellAccent: 0xd6dee9,
    trim: 0xeab308,
    carbon: 0x1f2937,
    joint: 0x111827,
    visorGlass: 0x020617,
    hand: 0xfef3c7,
    handEmissive: 0xeab308,
    glow: 0xffffff,
    glowEmissive: 0xfde047,
    softGlow: 0xfef9c3,
    softGlowEmissive: 0xfacc15,
    visorGlow: 0xffffff,
    visorGlowEmissive: 0xeab308,
  },
};
