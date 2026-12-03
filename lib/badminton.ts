/**
 * Shared types for the 3D badminton minigame.
 *
 * World space: White defends +Z, Black defends -Z. Rackets live on the planes
 * at ±2.2 and move in X/Y; the shuttle flies in full 3D with gravity, drag and
 * a net crossing check. The host owns the simulation and snapshots.
 */

export type BadColor = "w" | "b";

export type BadScores = { w: number; b: number };

export type BadRacket = { x: number; y: number };

export type BadSnapshot = {
  shuttle: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
  rackets: { w: BadRacket; b: BadRacket };
  scores: BadScores;
  server: BadColor;
  winner: BadColor | null;
  rallyKey: number;
};

export const BAD_WIN_SCORE = 7;
export const BAD_COURT_HALF_WIDTH = 1.4;
export const BAD_COURT_HALF_LENGTH = 3.0;
export const BAD_NET_HEIGHT = 1.35;
export const BAD_RACKET_Z = 2.2;
export const BAD_RACKET_HALF = 0.6;
export const BAD_SHUTTLE_FLOOR = 0.12;

export type BadShuttleState = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
};

/**
 * Simulates the shuttle's gravity and drag forward to the AI racket plane.
 * Returns null when it will hit the floor or net first, so the AI can reset
 * instead of chasing an unreachable shuttle.
 */
export function badmintonAiTarget(
  shuttle: BadShuttleState,
  planeZ: number,
): { x: number; y: number } | null {
  if (shuttle.vz >= -0.01) return null;
  let { x, y, z, vx, vy, vz } = shuttle;
  const dt = 1 / 120;
  for (let step = 0; step < 360; step += 1) {
    const previousZ = z;
    vy -= 7.2 * dt;
    const speed = Math.hypot(vx, vy, vz);
    const drag = 1 / (1 + 0.085 * speed * dt);
    vx *= drag;
    vy *= drag;
    vz *= drag;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (previousZ > 0 && z <= 0 && y < BAD_NET_HEIGHT) return null;
    if (y <= BAD_SHUTTLE_FLOOR) return null;
    if (vz < 0 && z <= planeZ) {
      return { x, y };
    }
  }
  return null;
}


export function initialBadScores(): BadScores {
  return { w: 0, b: 0 };
}

export function badOpponent(color: BadColor): BadColor {
  return color === "w" ? "b" : "w";
}

export function badMatchWinner(scores: BadScores): BadColor | null {
  if (scores.w >= BAD_WIN_SCORE) return "w";
  if (scores.b >= BAD_WIN_SCORE) return "b";
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseRacket(raw: unknown): BadRacket | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!isNumber(value.x) || !isNumber(value.y)) return null;
  return { x: value.x, y: value.y };
}

export function parseBadSnapshot(raw: unknown): BadSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const shuttle = value.shuttle as Record<string, unknown> | undefined;
  const rackets = value.rackets as Record<string, unknown> | undefined;
  const scores = value.scores as Record<string, unknown> | undefined;
  if (
    !shuttle ||
    !["x", "y", "z", "vx", "vy", "vz"].every((key) => isNumber(shuttle[key])) ||
    !rackets ||
    !scores ||
    !isNumber(scores.w) ||
    !isNumber(scores.b)
  ) {
    return null;
  }
  const w = parseRacket(rackets.w);
  const b = parseRacket(rackets.b);
  if (!w || !b) return null;
  if (value.server !== "w" && value.server !== "b") return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    shuttle: {
      x: shuttle.x as number,
      y: shuttle.y as number,
      z: shuttle.z as number,
      vx: shuttle.vx as number,
      vy: shuttle.vy as number,
      vz: shuttle.vz as number,
    },
    rackets: { w, b },
    scores: {
      w: Math.max(0, Math.floor(scores.w)),
      b: Math.max(0, Math.floor(scores.b)),
    },
    server: value.server,
    winner,
    rallyKey: isNumber(value.rallyKey) ? Math.floor(value.rallyKey) : 0,
  };
}
