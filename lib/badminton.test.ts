import { describe, expect, it } from "vitest";
import {
  BAD_RACKET_Z,
  BAD_WIN_SCORE,
  badMatchWinner,
  badOpponent,
  badmintonAiTarget,
  initialBadScores,
  parseBadSnapshot,
} from "./badminton";

describe("badminton helpers", () => {
  it("tracks sides and match wins", () => {
    expect(badOpponent("w")).toBe("b");
    expect(badOpponent("b")).toBe("w");
    expect(initialBadScores()).toEqual({ w: 0, b: 0 });
    expect(badMatchWinner({ w: BAD_WIN_SCORE, b: 2 })).toBe("w");
    expect(badMatchWinner({ w: 1, b: BAD_WIN_SCORE - 1 })).toBeNull();
  });

  it("parses snapshots and rejects malformed payloads", () => {
    const snapshot = {
      shuttle: { x: 0.2, y: 2.1, z: -1.2, vx: 0.3, vy: 1.1, vz: 3.2 },
      rackets: {
        w: { x: -0.2, y: 1.6 },
        b: { x: 0.2, y: 1.4 },
      },
      scores: { w: 1, b: 2 },
      server: "w" as const,
      winner: null,
      rallyKey: 3,
    };
    expect(parseBadSnapshot(snapshot)).toEqual(snapshot);
    expect(parseBadSnapshot(null)).toBeNull();
    expect(parseBadSnapshot({ ...snapshot, shuttle: { x: 0 } })).toBeNull();
    expect(parseBadSnapshot({ ...snapshot, server: "x" })).toBeNull();
  });

  it("predicts a reachable shuttle and rejects net/floor balls", () => {
    const incoming = {
      x: 0.3,
      y: 2.4,
      z: 1.6,
      vx: 0.4,
      vy: 3.6,
      vz: -4.5,
    };
    const target = badmintonAiTarget(incoming, -BAD_RACKET_Z);
    expect(target).not.toBeNull();
    expect(target!.x).toBeGreaterThan(0.3);
    expect(target!.y).toBeGreaterThan(0.8);
    expect(target!.y).toBeLessThan(2.5);

    const netBall = {
      x: 0,
      y: 0.6,
      z: 1.2,
      vx: 0,
      vy: -0.5,
      vz: -4,
    };
    expect(badmintonAiTarget(netBall, -BAD_RACKET_Z)).toBeNull();

    const outbound = { ...incoming, vz: 4.2 };
    expect(badmintonAiTarget(outbound, -BAD_RACKET_Z)).toBeNull();
  });
});
