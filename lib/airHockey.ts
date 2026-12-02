/**
 * Shared types and constants for the 3D air hockey minigame.
 *
 * World space: White defends +Z, Black defends -Z. The host simulates the
 * puck; the guest sends its mallet position and interpolates snapshots.
 */

export type AirColor = "w" | "b";

export type AirScores = { w: number; b: number };

export type AirMallet = { x: number; z: number };

export type AirSnapshot = {
  puck: { x: number; z: number; vx: number; vz: number };
  mallets: { w: AirMallet; b: AirMallet };
  scores: AirScores;
  server: AirColor;
  winner: AirColor | null;
  rallyKey: number;
};

export const AIR_WIN_SCORE = 7;
export const AIR_TABLE_HALF_WIDTH = 1.2;
export const AIR_TABLE_HALF_LENGTH = 2.2;
export const AIR_GOAL_HALF_WIDTH = 0.52;
export const AIR_PUCK_RADIUS = 0.17;
export const AIR_MALLET_RADIUS = 0.3;
export const AIR_MALLET_MIN_Z = 0.42;
export const AIR_MALLET_MAX_Z = 1.92;

export function initialAirScores(): AirScores {
  return { w: 0, b: 0 };
}

export function airOpponent(color: AirColor): AirColor {
  return color === "w" ? "b" : "w";
}

export function airMatchWinner(scores: AirScores): AirColor | null {
  if (scores.w >= AIR_WIN_SCORE) return "w";
  if (scores.b >= AIR_WIN_SCORE) return "b";
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseMallet(raw: unknown): AirMallet | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!isNumber(value.x) || !isNumber(value.z)) return null;
  return { x: value.x, z: value.z };
}

export function parseAirSnapshot(raw: unknown): AirSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const puck = value.puck as Record<string, unknown> | undefined;
  const mallets = value.mallets as Record<string, unknown> | undefined;
  const scores = value.scores as Record<string, unknown> | undefined;
  if (
    !puck ||
    !isNumber(puck.x) ||
    !isNumber(puck.z) ||
    !isNumber(puck.vx) ||
    !isNumber(puck.vz) ||
    !mallets ||
    !scores
  ) {
    return null;
  }
  const w = parseMallet(mallets.w);
  const b = parseMallet(mallets.b);
  if (!w || !b) return null;
  if (!isNumber(scores.w) || !isNumber(scores.b)) return null;
  if (value.server !== "w" && value.server !== "b") return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    puck: { x: puck.x, z: puck.z, vx: puck.vx, vz: puck.vz },
    mallets: { w, b },
    scores: {
      w: Math.max(0, Math.floor(scores.w)),
      b: Math.max(0, Math.floor(scores.b)),
    },
    server: value.server,
    winner,
    rallyKey: isNumber(value.rallyKey) ? Math.floor(value.rallyKey) : 0,
  };
}
