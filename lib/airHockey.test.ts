import { describe, expect, it } from "vitest";
import {
  AIR_WIN_SCORE,
  airMatchWinner,
  airOpponent,
  initialAirScores,
  parseAirSnapshot,
} from "./airHockey";

describe("airHockey helpers", () => {
  it("tracks sides and match wins", () => {
    expect(airOpponent("w")).toBe("b");
    expect(airOpponent("b")).toBe("w");
    expect(initialAirScores()).toEqual({ w: 0, b: 0 });
    expect(airMatchWinner({ w: AIR_WIN_SCORE - 1, b: 0 })).toBeNull();
    expect(airMatchWinner({ w: 0, b: AIR_WIN_SCORE })).toBe("b");
  });

  it("parses snapshots and rejects malformed payloads", () => {
    const snapshot = {
      puck: { x: 0.2, z: -0.4, vx: 1.1, vz: -0.8 },
      mallets: {
        w: { x: -0.3, z: 1.4 },
        b: { x: 0.3, z: -1.4 },
      },
      scores: { w: 2, b: 3 },
      server: "b" as const,
      winner: null,
      rallyKey: 5,
    };
    expect(parseAirSnapshot(snapshot)).toEqual(snapshot);
    expect(parseAirSnapshot(null)).toBeNull();
    expect(parseAirSnapshot({})).toBeNull();
    expect(
      parseAirSnapshot({ ...snapshot, mallets: { w: { x: 0 } } }),
    ).toBeNull();
    expect(parseAirSnapshot({ ...snapshot, server: "x" })).toBeNull();
  });
});
