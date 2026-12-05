import { describe, expect, it } from "vitest";
import {
  PONG_NET_HEIGHT,
  PONG_PADDLE_MAX_X,
  PONG_PADDLE_Z,
  PONG_TABLE_HALF_LENGTH,
  PONG_TABLE_HALF_WIDTH,
  PONG_TABLE_Y,
  PONG_WIN_SCORE,
  computePongAiReturn,
  initialPongScores,
  matchWinner,
  opponentOf,
  parsePongSnapshot,
  pongAiTargetX,
  predictPongAiIntercept,
  predictPongAiTargetX,
  stepPongRally,
  type PongRallyContext,
} from "./pingPong";

function simulateStep(
  ctx: PongRallyContext,
  options: {
    wPaddle?: number;
    bPaddle?: number;
    aiColor?: "w" | "b" | null;
    maxSteps?: number;
  } = {},
) {
  const maxSteps = options.maxSteps ?? 400;
  let crossedNet = false;
  let netY = 0;
  let bouncedOnTarget = false;
  let bounceX = 0;
  let bounceZ = 0;
  for (let i = 0; i < maxSteps; i += 1) {
    const prevZ = ctx.ball.z;
    const prevBounced = ctx.bouncedOnReceiver;
    const outcome = stepPongRally(ctx, {
      dt: 1 / 120,
      paddles: { w: options.wPaddle ?? 0, b: options.bPaddle ?? 0 },
      paddlePlanes: { w: PONG_PADDLE_Z, b: -PONG_PADDLE_Z },
      paddleVelX: { w: 0, b: 0 },
      pushBoost: { w: 0, b: 0 },
      aiColor: options.aiColor ?? null,
    });
    if ((prevZ > 0 && ctx.ball.z <= 0) || (prevZ < 0 && ctx.ball.z >= 0)) {
      crossedNet = true;
      netY = ctx.ball.y;
    }
    if (!prevBounced && ctx.bouncedOnReceiver) {
      bouncedOnTarget = true;
      bounceX = ctx.ball.x;
      bounceZ = ctx.ball.z;
    }
    if (outcome.pointWinner) {
      return {
        outcome,
        crossedNet,
        netY,
        bouncedOnTarget,
        bounceX,
        bounceZ,
      };
    }
  }
  return {
    outcome: { pointWinner: null },
    crossedNet,
    netY,
    bouncedOnTarget,
    bounceX,
    bounceZ,
  };
}

describe("pingPong helpers", () => {
  it("tracks sides and the match winner", () => {
    expect(opponentOf("w")).toBe("b");
    expect(opponentOf("b")).toBe("w");
    expect(initialPongScores()).toEqual({ w: 0, b: 0 });
    expect(matchWinner({ w: PONG_WIN_SCORE - 1, b: 0 })).toBeNull();
    expect(matchWinner({ w: PONG_WIN_SCORE, b: 3 })).toBe("w");
    expect(matchWinner({ w: 2, b: PONG_WIN_SCORE })).toBe("b");
  });

  it("round-trips snapshots and rejects malformed ones", () => {
    const snapshot = {
      ball: { x: 0.1, y: 1.2, z: -1.4 },
      paddles: { w: -0.3, b: 0.4 },
      scores: { w: 3, b: 2 },
      server: "w" as const,
      winner: null,
      rallyKey: 7,
    };
    expect(parsePongSnapshot(snapshot)).toEqual(snapshot);
    expect(parsePongSnapshot(null)).toBeNull();
    expect(parsePongSnapshot({})).toBeNull();
    expect(
      parsePongSnapshot({ ...snapshot, ball: { x: "nope", y: 1, z: 2 } }),
    ).toBeNull();
    expect(parsePongSnapshot({ ...snapshot, server: "x" })).toBeNull();
  });

  it("predicts the incoming ball and ignores balls going out", () => {
    const incoming = {
      x: 0.2,
      y: 1.1,
      z: 1.4,
      vx: 0.7,
      vy: 0.2,
      vz: -2.4,
    };
    const target = pongAiTargetX(incoming, -PONG_PADDLE_Z);
    expect(target).toBeGreaterThan(0.5);
    expect(target).toBeLessThanOrEqual(PONG_PADDLE_MAX_X);

    const outgoing = { ...incoming, vz: 2.4 };
    expect(Math.abs(pongAiTargetX(outgoing, -PONG_PADDLE_Z))).toBeLessThan(0.5);

    const wide = {
      x: PONG_TABLE_HALF_WIDTH + 0.5,
      y: 1.1,
      z: 1.4,
      vx: 2.5,
      vy: 0,
      vz: -2.4,
    };
    expect(Math.abs(pongAiTargetX(wide, -PONG_PADDLE_Z))).toBeLessThan(
      PONG_TABLE_HALF_WIDTH,
    );
  });

  it("makes the hitter lose immediately on net hits and own-side bounces", () => {
    // AI hits directly into the net -> White wins immediately
    const netHitCtx: PongRallyContext = {
      ball: { x: 0, y: 0.9, z: -0.3, vx: 0, vy: 0.2, vz: 4.5 },
      lastHitter: "b",
      bouncedOnReceiver: false,
    };
    const netResult = simulateStep(netHitCtx, { wPaddle: 1.0, bPaddle: 1.0 });
    expect(netResult.outcome.pointWinner).toBe("w");
    expect(netResult.outcome.reason).toBe("net");

    // White bounces on its own half -> Black wins immediately
    const ownBounceCtx: PongRallyContext = {
      ball: { x: 0, y: 0.92, z: 1.2, vx: 0, vy: -2.5, vz: -4.5 },
      lastHitter: "w",
      bouncedOnReceiver: false,
    };
    const ownResult = simulateStep(ownBounceCtx, { wPaddle: 1.0, bPaddle: 1.0 });
    expect(ownResult.outcome.pointWinner).toBe("b");
    expect(ownResult.outcome.reason).toBe("own-side");
  });

  it("awards out-long shots to the defender and in-bounds winners to the hitter", () => {
    // White blasts completely over Black's table without bouncing -> Black wins
    const longCtx: PongRallyContext = {
      ball: { x: 0, y: 1.4, z: 1.8, vx: 0, vy: 2.4, vz: -8.0 },
      lastHitter: "w",
      bouncedOnReceiver: false,
    };
    const longResult = simulateStep(longCtx, { wPaddle: 1.0, bPaddle: 1.0 });
    expect(longResult.bouncedOnTarget).toBe(false);
    expect(longResult.outcome.pointWinner).toBe("b");
    expect(longResult.outcome.reason).toBe("out");

    // White hits an angled winner that bounces in on Black's half and passes
    // unreturned -> White wins
    const winnerCtx: PongRallyContext = {
      ball: { x: 0.4, y: 1.25, z: 1.5, vx: 0.4, vy: 1.6, vz: -4.8 },
      lastHitter: "w",
      bouncedOnReceiver: false,
    };
    const winResult = simulateStep(winnerCtx, { wPaddle: 0, bPaddle: -1.0 });
    expect(winResult.bouncedOnTarget).toBe(true);
    expect(winResult.outcome.pointWinner).toBe("w");
    expect(winResult.outcome.reason).toBe("missed");
  });

  it("computes AI returns that always clear the net, land in bounds, and wrong-foot moving opponents", () => {
    const heights = [0.65, 0.85, 1.15, 1.55];
    const speeds = [-4.6, -6.4, -8.4];
    const opponentPositions = [-1.4, 0, 1.4];

    for (const y of heights) {
      for (const vz of speeds) {
        for (const oppX of opponentPositions) {
          const paddleX = 0.25;
          const ball = { x: paddleX, y, z: -(PONG_PADDLE_Z - 0.1), vx: 0.5, vy: -1.2, vz };
          const ret = computePongAiReturn(ball, paddleX, oppX, "b");
          expect(ret.vz).toBeGreaterThan(0);
          // Aim away from opponent when opponent shifts left or right
          if (oppX > 0.5) expect(ret.vx).toBeLessThan(0);
          if (oppX < -0.5) expect(ret.vx).toBeGreaterThan(0);

          const ctx: PongRallyContext = {
            ball: { ...ball, ...ret },
            lastHitter: "b",
            bouncedOnReceiver: false,
          };
          const sim = simulateStep(ctx, { wPaddle: 99, bPaddle: 99 });
          expect(sim.crossedNet).toBe(true);
          expect(sim.netY).toBeGreaterThanOrEqual(PONG_TABLE_Y + PONG_NET_HEIGHT);
          expect(sim.bouncedOnTarget).toBe(true);
          expect(Math.abs(sim.bounceX)).toBeLessThanOrEqual(PONG_TABLE_HALF_WIDTH);
          expect(sim.bounceZ).toBeGreaterThan(0);
          expect(sim.bounceZ).toBeLessThanOrEqual(PONG_TABLE_HALF_LENGTH);
        }
      }
    }

    // Wrong-footing: opponent sprinting right (+2.5) gets hit behind to left (-vx)
    const sprintRight = computePongAiReturn(
      { x: 0, y: 1.2, z: -(PONG_PADDLE_Z - 0.1), vx: 0, vy: 0, vz: -5.5 },
      0,
      0.1,
      "b",
      2.6,
    );
    expect(sprintRight.vx).toBeLessThan(-1.5);
  });

  it("ignores net faults and out-long balls in AI prediction while tracking valid shots", () => {
    // Valid serve-like trajectory from White
    const valid = {
      x: 0.1,
      y: 1.15,
      z: 1.5,
      vx: 0.3,
      vy: 2.15,
      vz: -4.35,
    };
    const predicted = predictPongAiTargetX(valid, -PONG_PADDLE_Z, "b");
    expect(predicted).not.toBeNull();
    expect(predicted!).toBeGreaterThan(0.25);

    // Ball heading into the net
    const intoNet = {
      x: 0,
      y: 0.9,
      z: 0.8,
      vx: 0,
      vy: -0.5,
      vz: -4.5,
    };
    expect(predictPongAiTargetX(intoNet, -PONG_PADDLE_Z, "b")).toBeNull();

    // Ball sailing completely long without bouncing on AI's side
    const sailingLong = {
      x: 0,
      y: 1.4,
      z: 1.5,
      vx: 0,
      vy: 2.6,
      vz: -8.0,
    };
    expect(predictPongAiTargetX(sailingLong, -PONG_PADDLE_Z, "b")).toBeNull();
  });

  it("returns intercept timing so the paddle can scale its movement to the shot", () => {
    const fast = predictPongAiIntercept(
      { x: 0.8, y: 1.1, z: 1.2, vx: 0.5, vy: 1.0, vz: -6.2 },
      -PONG_PADDLE_Z,
      "b",
    );
    expect(fast).not.toBeNull();
    expect(fast!.eta).toBeGreaterThan(0);
    expect(fast!.eta).toBeLessThan(1.2);
    expect(fast!.x).toBeGreaterThan(0.8);

    const slow = predictPongAiIntercept(
      { x: -0.6, y: 1.16, z: 1.5, vx: 0.1, vy: 2.2, vz: -4.1 },
      -PONG_PADDLE_Z,
      "b",
    );
    expect(slow).not.toBeNull();
    expect(slow!.eta).toBeGreaterThan(fast!.eta);
  });

  it("varies return depth instead of hitting the same length every rally", () => {
    const depths: number[] = [];
    for (let shot = 0; shot < 8; shot += 1) {
      const ball = {
        x: 0.2,
        y: 1.02,
        z: -(PONG_PADDLE_Z - 0.1),
        vx: 0.3,
        vy: -0.8,
        vz: -5.2,
      };
      const ret = computePongAiReturn(ball, 0.2, 0, "b", 0, shot);
      const ctx: PongRallyContext = {
        ball: { ...ball, ...ret },
        lastHitter: "b",
        bouncedOnReceiver: false,
      };
      const sim = simulateStep(ctx, { wPaddle: 99, bPaddle: 99 });
      expect(sim.bouncedOnTarget).toBe(true);
      depths.push(sim.bounceZ);
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(0.35);
  });

  it("sustains clean rallies when an AI plays against another AI", () => {
    const ctx: PongRallyContext = {
      ball: { x: 0, y: 1.15, z: 1.5, vx: 0.2, vy: 2.15, vz: -4.35 },
      lastHitter: "w",
      bouncedOnReceiver: false,
    };
    let wX = 0;
    let bX = 0;
    let hits = 0;
    for (let step = 0; step < 120 * 12; step += 1) {
      const dt = 1 / 120;
      const wTarget =
        predictPongAiTargetX(
          ctx.ball,
          PONG_PADDLE_Z,
          "w",
          ctx.bouncedOnReceiver,
        ) ?? 0;
      wX += Math.max(-10 * dt, Math.min(10 * dt, wTarget - wX));
      const bTarget =
        predictPongAiTargetX(
          ctx.ball,
          -PONG_PADDLE_Z,
          "b",
          ctx.bouncedOnReceiver,
        ) ?? 0;
      bX += Math.max(-10 * dt, Math.min(10 * dt, bTarget - bX));
      const outcome = stepPongRally(ctx, {
        dt,
        paddles: { w: wX, b: bX },
        paddlePlanes: { w: PONG_PADDLE_Z, b: -PONG_PADDLE_Z },
        paddleVelX: { w: 0, b: 0 },
        pushBoost: { w: 0, b: 0 },
        aiColor: ctx.ball.vz > 0 ? "w" : "b",
      });
      if (outcome.hitBy) hits += 1;
      expect(outcome.pointWinner).toBeNull();
    }
    expect(hits).toBeGreaterThanOrEqual(8);
  });

  it("applies bounded sidespin as lateral acceleration and damps it", () => {
    const ctx: PongRallyContext = {
      ball: {
        x: 0,
        y: 1.15,
        z: 1.5,
        vx: 0,
        vy: 2.15,
        vz: -4.35,
        spin: 2.6,
      },
      lastHitter: "w",
      bouncedOnReceiver: false,
    };
    const before = ctx.ball.vx;
    stepPongRally(ctx, {
      dt: 1 / 120,
      paddles: { w: 0, b: 0 },
      paddlePlanes: { w: PONG_PADDLE_Z, b: -PONG_PADDLE_Z },
      paddleVelX: { w: 0, b: 0 },
      pushBoost: { w: 0, b: 0 },
      aiColor: null,
    });
    expect(ctx.ball.vx).toBeGreaterThan(before);
    expect(ctx.ball.spin).toBeLessThan(2.6);
    expect(ctx.ball.spin).toBeGreaterThan(0);
  });
});
