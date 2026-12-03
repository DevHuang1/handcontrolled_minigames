import { describe, expect, it } from "vitest";
import {
  PONG_TABLE_HALF_WIDTH,
  PONG_WIN_SCORE,
  initialPongScores,
  matchWinner,
  opponentOf,
  parsePongSnapshot,
  pongAiTargetX,
} from "./pingPong";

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
    const target = pongAiTargetX(incoming, -2.15);
    expect(target).toBeGreaterThan(0.5);
    expect(target).toBeLessThanOrEqual(1.05);

    const outgoing = { ...incoming, vz: 2.4 };
    expect(Math.abs(pongAiTargetX(outgoing, -2.15))).toBeLessThan(0.5);

    const wide = {
      x: 1.6,
      y: 1.1,
      z: 1.4,
      vx: 2.2,
      vy: 0,
      vz: -2.4,
    };
    expect(Math.abs(pongAiTargetX(wide, -2.15))).toBeLessThan(
      PONG_TABLE_HALF_WIDTH,
    );
  });
});
