/**
 * Shared types, rules and AI helpers for the 3D ping pong minigame.
 *
 * Physics runs on the host; the guest receives snapshots and interpolates the
 * ball/paddles. Coordinates are world-space: White plays toward -Z, Black
 * toward +Z, with the near White baseline at +Z.
 */

export type PongColor = "w" | "b";

export type PongScores = { w: number; b: number };

export type PongSnapshot = {
  /** Optional for relays created before authoritative spin was added. */
  ball: { x: number; y: number; z: number; spin?: number };
  paddles: { w: number; b: number };
  scores: PongScores;
  server: PongColor;
  winner: PongColor | null;
  rallyKey: number;
};

export const PONG_WIN_SCORE = 7;
export const PONG_TABLE_HALF_WIDTH = 2.25;
export const PONG_TABLE_HALF_LENGTH = 2.35;
export const PONG_PADDLE_Z = 2.42;
export const PONG_PADDLE_HALF_WIDTH = 0.56;
export const PONG_PADDLE_MAX_X = PONG_TABLE_HALF_WIDTH - 0.15;
export const PONG_OUT_X = PONG_TABLE_HALF_WIDTH + 0.65;
export const PONG_BALL_RADIUS = 0.06;
export const PONG_TABLE_Y = 0.75;
export const PONG_GRAVITY = 9.8;
export const PONG_NET_HEIGHT = 0.34;
export const PONG_TABLE_SURFACE_Y = PONG_TABLE_Y + PONG_BALL_RADIUS + 0.01;
export const PONG_TABLE_BOUNCE = 0.82;
export const PONG_PADDLE_MIN_Y = 0.62;
export const PONG_PADDLE_MAX_Y = 1.68;
export const PONG_MAX_VX = 5.2;
export const PONG_MAX_VZ = 9.2;

export type PongBallState = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Signed sidespin; positive values curve toward +X. */
  spin?: number;
};

export type PongPointReason =
  | "net"
  | "own-side"
  | "out"
  | "missed";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes a tactical ballistic return velocity for the AI paddle:
 *  - projects the opponent's lateral movement to wrong-foot them or hit into
 *    the widest open sideline;
 *  - varies between fast deep drives/smashes and shorter deceptive angles;
 *  - mathematically guarantees net clearance and an in-bounds bounce.
 */
export function computePongAiReturn(
  ball: PongBallState,
  paddleX: number,
  opponentX: number,
  aiColor: PongColor = "b",
  opponentVelX = 0,
  rallyShotCount = 0,
): { vx: number; vy: number; vz: number } {
  const targetSign = aiColor === "b" ? 1 : -1;
  const maxSafeX = PONG_TABLE_HALF_WIDTH - 0.24;

  // Project where the player is moving to exploit open space / wrong-foot them.
  const projectedOppX = clamp(
    opponentX + clamp(opponentVelX, -4, 4) * 0.22,
    -PONG_PADDLE_MAX_X,
    PONG_PADDLE_MAX_X,
  );
  const cornerInset = 0.12 + (rallyShotCount % 3) * 0.07;
  const sprinting = Math.abs(opponentVelX) > 1.15;
  const centered = Math.abs(projectedOppX) < 0.5 && !sprinting;

  let targetX: number;
  if (sprinting) {
    // Player is sprinting laterally -> hit behind their momentum.
    targetX =
      opponentVelX > 0
        ? clamp(-maxSafeX + cornerInset, -maxSafeX, -0.7)
        : clamp(maxSafeX - cornerInset, 0.7, maxSafeX);
  } else if (centered && rallyShotCount % 4 === 3) {
    // Jam the player's hitting shoulder instead of always going to a corner.
    targetX = clamp(
      projectedOppX + (ball.x >= 0 ? 0.34 : -0.34),
      -maxSafeX,
      maxSafeX,
    );
  } else {
    const leftGap = projectedOppX - -maxSafeX;
    const rightGap = maxSafeX - projectedOppX;
    if (Math.abs(leftGap - rightGap) > 0.22) {
      targetX =
        leftGap > rightGap
          ? clamp(-maxSafeX + cornerInset, -maxSafeX, -0.65)
          : clamp(maxSafeX - cornerInset, 0.65, maxSafeX);
    } else {
      const lane = 0.18 + (rallyShotCount % 3) * 0.06;
      targetX = ball.x >= 0 ? -(maxSafeX - lane) : maxSafeX - lane;
    }
  }

  // Pick shot style: high ball -> hard smash, wide angle -> sharp crosscourt,
  // plus deep drives and change-of-pace drops to break the player's rhythm.
  const highBall = ball.y >= 1.16;
  const wideCrosscourt = Math.abs(targetX - ball.x) > 1.8;
  const shortDrop = !highBall && rallyShotCount % 4 === 2;
  const midCourt = !highBall && !shortDrop && rallyShotCount % 5 === 3;

  const targetZ =
    targetSign *
    (shortDrop
      ? 1.18 + (rallyShotCount % 2) * 0.12
      : highBall
        ? PONG_TABLE_HALF_LENGTH - 0.34
        : wideCrosscourt
          ? 1.5 + (rallyShotCount % 2) * 0.1
          : midCourt
            ? 1.6
            : 1.9 + (rallyShotCount % 3) * 0.07);

  const zDist = Math.abs(targetZ - ball.z);
  const desiredVz = clamp(
    shortDrop
      ? 5.4
      : highBall
        ? Math.max(7.6, Math.abs(ball.vz) * 1.12 + 0.9)
        : Math.abs(ball.vz) * 1.08 + 0.85,
    5.4,
    PONG_MAX_VZ,
  );
  let flightTime = Math.max(0.24, zDist / desiredVz);

  // Enforce enough arc to clear the net cleanly at z = 0 without bouncing on
  // the AI's own side of the table.
  const netClearY =
    PONG_TABLE_Y + PONG_NET_HEIGHT + (highBall ? 0.08 : 0.11);
  const zToNet = Math.abs(ball.z);
  const netFrac = clamp(zToNet / Math.max(0.1, zDist), 0.1, 0.9);
  const linearAtNet =
    ball.y + netFrac * (PONG_TABLE_SURFACE_Y - ball.y);
  const neededArc = netClearY - linearAtNet;
  if (neededArc > 0) {
    const denom = 0.5 * PONG_GRAVITY * netFrac * (1 - netFrac);
    const minFlightTime = Math.sqrt(neededArc / Math.max(0.05, denom));
    if (flightTime < minFlightTime) {
      flightTime = minFlightTime;
    }
  }

  const vz = clamp(targetSign * (zDist / flightTime), -PONG_MAX_VZ, PONG_MAX_VZ);
  const actualTime = zDist / Math.max(0.1, Math.abs(vz));
  const vy =
    (PONG_TABLE_SURFACE_Y - ball.y) / actualTime +
    0.5 * PONG_GRAVITY * actualTime;
  const fullDistToPlane = Math.abs(targetSign * PONG_PADDLE_Z - ball.z);
  const timeToPlane = fullDistToPlane / Math.max(0.1, Math.abs(vz));
  const maxPlaneX = PONG_TABLE_HALF_WIDTH + 0.25;
  const rawVx = (targetX - ball.x) / actualTime;
  // Keep even sharp crosscourt angles crossing near the opponent's baseline
  // within reachable court geometry instead of flying off the side before zPlane.
  const clampedAngleVx =
    rawVx >= 0
      ? Math.min(rawVx, Math.max(1.2, (maxPlaneX - ball.x) / Math.max(0.25, timeToPlane)))
      : Math.max(rawVx, Math.min(-1.2, (-maxPlaneX - ball.x) / Math.max(0.25, timeToPlane)));
  const vx = clamp(clampedAngleVx, -PONG_MAX_VX, PONG_MAX_VX);

  return { vx, vy, vz };
}

export type PongAiIntercept = {
  x: number;
  /** Seconds until the ball reaches the paddle plane. */
  eta: number;
};

/**
 * Predicts where and when a valid incoming ball will meet the AI paddle
 * plane. Returns null if the ball is moving away, will hit the net, will
 * bounce on the hitter's own side, or will sail out of bounds without
 * bouncing in — so the AI never chases or rescues an opponent fault.
 */
export function predictPongAiIntercept(
  ball: PongBallState,
  planeZ: number,
  aiColor: PongColor = "b",
  alreadyBouncedOnReceiver = false,
  paddleHalfWidth = PONG_PADDLE_MAX_X,
): PongAiIntercept | null {
  const towardAi = aiColor === "b" ? ball.vz < -0.01 : ball.vz > 0.01;
  if (!towardAi) return null;

  let { x, y, z, vx, vy, vz } = ball;
  let bouncedIn = alreadyBouncedOnReceiver;
  const dt = 1 / 120;
  const aiHalfSign = aiColor === "b" ? -1 : 1;

  // Six seconds covers slow defensive lobs as well as fast drives. The old
  // three-second window made the AI give up on high, floaty returns.
  for (let step = 0; step < 720; step += 1) {
    const prevZ = z;
    vy -= PONG_GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    // Net fault check
    const crossedNet = (prevZ > 0 && z <= 0) || (prevZ < 0 && z >= 0);
    if (
      crossedNet &&
      y < PONG_TABLE_Y + PONG_NET_HEIGHT &&
      Math.abs(x) <= PONG_TABLE_HALF_WIDTH + 0.08
    ) {
      return null;
    }

    // Table bounce check
    if (
      y <= PONG_TABLE_SURFACE_Y &&
      vy < 0 &&
      Math.abs(x) <= PONG_TABLE_HALF_WIDTH &&
      Math.abs(z) <= PONG_TABLE_HALF_LENGTH
    ) {
      if (z * aiHalfSign <= 0) {
        return null;
      }
      bouncedIn = true;
      y = PONG_TABLE_SURFACE_Y;
      vy = -vy * PONG_TABLE_BOUNCE;
      vx *= 0.995;
      vz *= 0.995;
    }

    if ((Math.abs(x) > PONG_OUT_X || y < 0.02) && !bouncedIn) {
      return null;
    }

    const reachedPlane = aiColor === "b" ? z <= planeZ : z >= planeZ;
    if (reachedPlane) {
      if (!bouncedIn) {
        return null;
      }
      if (y < PONG_PADDLE_MIN_Y || y > PONG_PADDLE_MAX_Y) {
        return null;
      }
      return {
        x: clamp(x, -paddleHalfWidth, paddleHalfWidth),
        eta: (step + 1) * dt,
      };
    }
  }

  return null;
}

export function predictPongAiTargetX(
  ball: PongBallState,
  planeZ: number,
  aiColor: PongColor = "b",
  alreadyBouncedOnReceiver = false,
  paddleHalfWidth = PONG_PADDLE_MAX_X,
): number | null {
  return (
    predictPongAiIntercept(
      ball,
      planeZ,
      aiColor,
      alreadyBouncedOnReceiver,
      paddleHalfWidth,
    )?.x ?? null
  );
}

/**
 * Where the AI paddle should meet an incoming ball. The table bounce changes
 * vertical velocity but not the horizontal line, so projecting x at the paddle
 * plane is accurate even before the ball reaches the net.
 */
export function pongAiTargetX(
  ball: PongBallState,
  planeZ: number,
  paddleHalfWidth = PONG_PADDLE_MAX_X,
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

export type PongRallyContext = {
  ball: PongBallState;
  lastHitter: PongColor;
  bouncedOnReceiver: boolean;
  aiShotCount?: number;
};

export type PongStepParams = {
  dt: number;
  paddles: { w: number; b: number };
  paddlePlanes: { w: number; b: number };
  paddleVelX: { w: number; b: number };
  pushBoost: { w: number; b: number };
  aiColor: PongColor | null;
};

export type PongStepOutcome = {
  pointWinner: PongColor | null;
  reason?: PongPointReason;
  hitBy?: PongColor;
  bouncedTable?: boolean;
};

/**
 * Advances one physics substep of a live Ping Pong rally and enforces table
 * tennis rules:
 *  - hitting into the net loses the point immediately;
 *  - bouncing on the hitter's own side loses the point immediately;
 *  - flying past the baseline/wide without bouncing on the receiver's half
 *    loses the point for the hitter;
 *  - bouncing in on the receiver's half and exiting unreturned wins the point
 *    for the hitter.
 */
export function stepPongRally(
  ctx: PongRallyContext,
  params: PongStepParams,
): PongStepOutcome {
  const { ball } = ctx;
  const { dt, paddles, paddlePlanes, paddleVelX, pushBoost, aiColor } =
    params;

  // Bounded sidespin creates a readable curve instead of a purely ballistic
  // shot. The optional field keeps old snapshots and test fixtures valid.
  const spin = clamp(ball.spin ?? 0, -2.8, 2.8);
  ball.spin = spin * Math.max(0, 1 - dt * 0.7);
  ball.vx = clamp(ball.vx + spin * dt * 0.45, -PONG_MAX_VX, PONG_MAX_VX);
  ball.vy -= PONG_GRAVITY * dt;
  const previousZ = ball.z;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  // Net collision: failing to clear the net loses the point for the hitter.
  const crossedNet =
    (previousZ > 0 && ball.z <= 0) || (previousZ < 0 && ball.z >= 0);
  if (
    crossedNet &&
    Math.abs(previousZ - ball.z) < 1.2 &&
    ball.y < PONG_TABLE_Y + PONG_NET_HEIGHT &&
    Math.abs(ball.x) <= PONG_TABLE_HALF_WIDTH + 0.08
  ) {
    return {
      pointWinner: opponentOf(ctx.lastHitter),
      reason: "net",
    };
  }

  // Table bounce check
  let bouncedTable = false;
  if (
    ball.y <= PONG_TABLE_SURFACE_Y &&
    ball.vy < 0 &&
    Math.abs(ball.x) <= PONG_TABLE_HALF_WIDTH &&
    Math.abs(ball.z) <= PONG_TABLE_HALF_LENGTH
  ) {
    const bouncedOnOwnHalf =
      (ctx.lastHitter === "w" && ball.z > 0) ||
      (ctx.lastHitter === "b" && ball.z < 0);
    if (bouncedOnOwnHalf) {
      return {
        pointWinner: opponentOf(ctx.lastHitter),
        reason: "own-side",
        bouncedTable: true,
      };
    }
    ctx.bouncedOnReceiver = true;
    bouncedTable = true;
    ball.y = PONG_TABLE_SURFACE_Y;
    ball.vy = -ball.vy * PONG_TABLE_BOUNCE;
    ball.vx *= 0.995;
    ball.vz *= 0.995;
  }

  // Paddle hits (only the receiving player can strike the ball)
  let hitBy: PongColor | undefined;
  for (const color of ["w", "b"] as const) {
    if (ctx.lastHitter === color) continue;
    const zPlane = paddlePlanes[color];
    const movingToward = color === "w" ? ball.vz > 0 : ball.vz < 0;
    const paddleX = paddles[color];
    if (
      movingToward &&
      Math.abs(ball.z - zPlane) <= 0.28 &&
      Math.abs(ball.x - paddleX) <= PONG_PADDLE_HALF_WIDTH + 0.18 &&
      ball.y >= PONG_PADDLE_MIN_Y - 0.06 &&
      ball.y <= PONG_PADDLE_MAX_Y + 0.08
    ) {
      ball.z = zPlane - Math.sign(ball.vz) * 0.1;
      if (aiColor === color) {
        const oppColor = opponentOf(color);
        const shotIdx = ctx.aiShotCount ?? 0;
        ctx.aiShotCount = shotIdx + 1;
        const aiShot = computePongAiReturn(
          ball,
          paddleX,
          paddles[oppColor],
          color,
          paddleVelX[oppColor],
          shotIdx,
        );
        ball.vx = aiShot.vx;
        ball.vy = aiShot.vy;
        ball.vz = aiShot.vz;
        ball.spin = clamp(
          (paddleVelX[color] - paddleVelX[oppColor]) * 0.22,
          -2.4,
          2.4,
        );
      } else {
        const boost = clamp(pushBoost[color], 0, 1.5);
        const targetSign = color === "w" ? -1 : 1;
        const isSmash = boost > 0.95;
        const speedZ = clamp(
          Math.abs(ball.vz) * 1.04 + 0.45 + boost * 1.25,
          5.2,
          isSmash ? PONG_MAX_VZ + 1.0 : PONG_MAX_VZ,
        );
        ball.vz = targetSign * speedZ;

        // Land cleanly on the opponent's half: deeper on smashes, sharper on angle shots
        const targetZ =
          targetSign *
          clamp(1.38 + boost * 0.56, 1.38, PONG_TABLE_HALF_LENGTH - 0.18);
        const zDist = Math.abs(targetZ - ball.z);
        let flightTime = Math.max(0.22, zDist / Math.max(1, speedZ));

        // Guarantee net clearance so clean human drives & smashes don't clip the tape
        const netClearY =
          PONG_TABLE_Y + PONG_NET_HEIGHT + (isSmash ? 0.075 : 0.12);
        const zToNet = Math.abs(ball.z);
        const netFrac = clamp(zToNet / Math.max(0.1, zDist), 0.1, 0.9);
        const linearAtNet =
          ball.y + netFrac * (PONG_TABLE_SURFACE_Y - ball.y);
        const neededArc = netClearY - linearAtNet;
        if (neededArc > 0) {
          const denom = 0.5 * PONG_GRAVITY * netFrac * (1 - netFrac);
          const minFlightTime = Math.sqrt(neededArc / Math.max(0.05, denom));
          if (flightTime < minFlightTime) {
            flightTime = minFlightTime;
            ball.vz = targetSign * clamp(zDist / flightTime, 4.6, PONG_MAX_VZ + 1.0);
          }
        }

        const actualTime = zDist / Math.max(1, Math.abs(ball.vz));
        const arcVy =
          (PONG_TABLE_SURFACE_Y - ball.y) / actualTime +
          0.5 * PONG_GRAVITY * actualTime;
        ball.vy = clamp(arcVy, 0.85, 4.2);

        // Aimed crosscourt angle from paddle offset + controlled swipe velocity
        // (keeps fast lateral chases from launching the ball wildly out of bounds)
        const clampedSwipe = clamp(paddleVelX[color], -4.5, 4.5);
        const rawVx =
          ball.vx * 0.25 +
          (ball.x - paddleX) * 2.1 +
          clampedSwipe * 0.68;
        const maxInBoundsVx =
          (PONG_TABLE_HALF_WIDTH - 0.16 - ball.x) / Math.max(0.24, actualTime);
        const minInBoundsVx =
          (-PONG_TABLE_HALF_WIDTH + 0.16 - ball.x) / Math.max(0.24, actualTime);
        ball.vx = clamp(
          clamp(rawVx, minInBoundsVx, maxInBoundsVx),
          -PONG_MAX_VX,
          PONG_MAX_VX,
        );
        ball.spin = clamp(ball.spin * 0.25 + clampedSwipe * 0.42, -2.6, 2.6);
      }
      ctx.lastHitter = color;
      ctx.bouncedOnReceiver = false;
      hitBy = color;
      break;
    }
  }

  // Baseline / out-of-bounds checks
  if (ball.z > paddlePlanes.w + 0.24) {
    if (ctx.lastHitter === "b") {
      return ctx.bouncedOnReceiver
        ? { pointWinner: "b", reason: "missed", hitBy }
        : { pointWinner: "w", reason: "out", hitBy };
    }
    return { pointWinner: "b", reason: "out", hitBy };
  }
  if (ball.z < paddlePlanes.b - 0.24) {
    if (ctx.lastHitter === "w") {
      return ctx.bouncedOnReceiver
        ? { pointWinner: "w", reason: "missed", hitBy }
        : { pointWinner: "b", reason: "out", hitBy };
    }
    return { pointWinner: "w", reason: "out", hitBy };
  }
  if (Math.abs(ball.x) > PONG_OUT_X || ball.y < 0.02) {
    return ctx.bouncedOnReceiver
      ? { pointWinner: ctx.lastHitter, reason: "missed", hitBy }
      : { pointWinner: opponentOf(ctx.lastHitter), reason: "out", hitBy };
  }

  return { pointWinner: null, hitBy, bouncedTable: bouncedTable || undefined };
}

/**
 * Projects where an incoming ball will bounce on the specified half of the
 * table (`targetHalfSign`: +1 for White's side, -1 for Black's side) so the
 * arena can render a live bounce target reticle.
 */
export function predictPongBounce(
  ball: PongBallState,
  targetHalfSign: 1 | -1,
): { x: number; z: number; eta: number } | null {
  if (ball.vz * targetHalfSign <= 0.05) return null;
  let { x, y, z, vy } = ball;
  const { vx, vz } = ball;
  const dt = 1 / 90;
  for (let step = 0; step < 320; step += 1) {
    const prevZ = z;
    vy -= PONG_GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    const crossedNet = (prevZ > 0 && z <= 0) || (prevZ < 0 && z >= 0);
    if (
      crossedNet &&
      y < PONG_TABLE_Y + PONG_NET_HEIGHT &&
      Math.abs(x) <= PONG_TABLE_HALF_WIDTH + 0.08
    ) {
      return null;
    }
    if (
      y <= PONG_TABLE_SURFACE_Y &&
      vy < 0 &&
      Math.abs(x) <= PONG_TABLE_HALF_WIDTH &&
      Math.abs(z) <= PONG_TABLE_HALF_LENGTH
    ) {
      if (z * targetHalfSign > 0) {
        return { x, z, eta: (step + 1) * dt };
      }
      return null;
    }
    if (Math.abs(x) > PONG_OUT_X || y < 0.02) return null;
  }
  return null;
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
    ball: {
      x: ball.x as number,
      y: ball.y as number,
      z: ball.z as number,
      ...(typeof ball.spin === "number" && Number.isFinite(ball.spin)
        ? { spin: clamp(ball.spin, -2.8, 2.8) }
        : {}),
    },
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
