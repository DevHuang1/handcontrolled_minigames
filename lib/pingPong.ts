/**
 * Shared types for the 3D ping pong minigame.
 *
 * Physics runs on the host; the guest receives snapshots and interpolates the
 * ball/paddles. Coordinates are world-space: White plays toward -Z, Black
 * toward +Z, with the near White baseline at +Z.
 */

export type PongColor = "w" | "b";

export type PongScores = { w: number; b: number };

export type PongSnapshot = {
  ball: { x: number; y: number; z: number };
  paddles: { w: number; b: number };
  scores: PongScores;
  server: PongColor;
  winner: PongColor | null;
  rallyKey: number;
};

export const PONG_WIN_SCORE = 7;
export const PONG_TABLE_HALF_WIDTH = 1.2;
export const PONG_TABLE_HALF_LENGTH = 2.1;
export const PONG_PADDLE_Z = 2.15;
export const PONG_PADDLE_HALF_WIDTH = 0.38;
export const PONG_BALL_RADIUS = 0.06;
export const PONG_TABLE_Y = 0.75;

export function initialPongScores(): PongScores {
  return { w: 0, b: 0 };
}

export function opponentOf(color: PongColor): PongColor {
  return color === "w" ? "b" : "w";
}

export function matchWinner(scores: PongScores): PongColor | null {
  if (scores.w >= PONG_WIN_SCORE) return "w";
  if (scores.b >= PONG_WIN_SCORE) return "b";
  return null;
}

export function parsePongSnapshot(raw: unknown): PongSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const ball = value.ball as Record<string, unknown> | undefined;
  const paddles = value.paddles as Record<string, unknown> | undefined;
  const scores = value.scores as Record<string, unknown> | undefined;
  if (!ball || !paddles || !scores) return null;
  for (const [key, record] of [
    ["ball", ball],
    ["paddles", paddles],
    ["scores", scores],
  ] as const) {
    for (const field of key === "ball" ? ["x", "y", "z"] : ["w", "b"]) {
      if (typeof record[field] !== "number" || !Number.isFinite(record[field])) {
        return null;
      }
    }
  }
  if (value.server !== "w" && value.server !== "b") return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  const rallyKey =
    typeof value.rallyKey === "number" && Number.isFinite(value.rallyKey)
      ? Math.floor(value.rallyKey)
      : 0;
  return {
    ball: { x: ball.x as number, y: ball.y as number, z: ball.z as number },
    paddles: { w: paddles.w as number, b: paddles.b as number },
    scores: {
      w: Math.max(0, Math.floor(scores.w as number)),
      b: Math.max(0, Math.floor(scores.b as number)),
    },
    server: value.server,
    winner,
    rallyKey,
  };
}
