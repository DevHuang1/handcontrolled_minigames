import { describe, expect, it } from "vitest";
import {
  BAD_WIN_SCORE,
  badMatchWinner,
  badOpponent,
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
});
