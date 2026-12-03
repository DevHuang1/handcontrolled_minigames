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
export const PONG_PADDLE_HALF_WIDTH = 0.5;
export const PONG_BALL_RADIUS = 0.06;
export const PONG_TABLE_Y = 0.75;

export type PongBallState = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Where the AI paddle should meet an incoming ball. The table bounce changes
 * vertical velocity but not the horizontal line, so projecting x at the paddle
 * plane is accurate even before the ball reaches the net.
 */
export function pongAiTargetX(
  ball: PongBallState,
  planeZ: number,
  paddleHalfWidth = 1.05,
): number {
  if (ball.vz >= -0.01) {
    return clamp(ball.x * 0.3, -paddleHalfWidth * 0.8, paddleHalfWidth * 0.8);
  }
  const travel = (planeZ - ball.z) / ball.vz;
  if (travel < 0 || travel > 3.2) {
    return clamp(ball.x * 0.35, -paddleHalfWidth * 0.8, paddleHalfWidth * 0.8);
  }
  const predictedX = ball.x + ball.vx * travel;
  if (Math.abs(predictedX) > PONG_TABLE_HALF_WIDTH + 0.35) {
    // Let an out ball go and reset toward the middle instead of chasing it.
    return clamp(ball.x * 0.2, -paddleHalfWidth * 0.6, paddleHalfWidth * 0.6);
  }
  return clamp(predictedX, -paddleHalfWidth, paddleHalfWidth);
}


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
