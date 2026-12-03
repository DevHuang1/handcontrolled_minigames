import { describe, expect, it } from "vitest";
import {
  AIR_MALLET_MAX_Z,
  AIR_MALLET_MIN_Z,
  AIR_MALLET_RADIUS,
  AIR_PUCK_RADIUS,
  AIR_TABLE_HALF_LENGTH,
  AIR_TABLE_HALF_WIDTH,
  AIR_WIN_SCORE,
  airHockeyAiTarget,
  airMatchWinner,
  airOpponent,
  initialAirScores,
  parseAirSnapshot,
  type AirPuckState,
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

  it("tracks bank-bounce shots before the puck crosses center", () => {
    // Shot from White's half heading toward Black's left side rail (-1.97) and
    // bouncing back toward center of Black's goal.
    const puck: AirPuckState = { x: -1.5, z: 0.6, vx: -2.8, vz: -4.0 };
    const target = airHockeyAiTarget(
      puck,
      { x: 0, z: -1.72 },
      { x: 0, z: 1.5 },
      "b",
    );
    expect(target.speed).toBeGreaterThan(5.0);
    expect(target.z).toBeLessThanOrEqual(-AIR_MALLET_MIN_Z);
    expect(target.z).toBeGreaterThanOrEqual(-AIR_MALLET_MAX_Z);
    // Wall bounce flips vx positive so crossing at z=-1.72 is back toward center (> -1.15).
    expect(target.x).toBeGreaterThan(-1.15);
  });

  it("loops around behind pucks that slipped behind the AI mallet instead of scoring an own goal", () => {
    const puck: AirPuckState = { x: 0.1, z: -1.65, vx: 0, vz: 0 };
    const ai = { x: 0.1, z: -1.1 };
    let minZReachedByPuck = puck.z;
    const dt = 1 / 60;

    for (let step = 0; step < 120; step += 1) {
      const target = airHockeyAiTarget(puck, ai, { x: 0, z: 1.5 }, "b");
      const prevAi = { ...ai };
      ai.x += Math.max(
        -target.speed * dt,
        Math.min(target.speed * dt, target.x - ai.x),
      );
      ai.z += Math.max(
        -target.speed * dt,
        Math.min(target.speed * dt, target.z - ai.z),
      );
      const velX = (ai.x - prevAi.x) / dt;
      const velZ = (ai.z - prevAi.z) / dt;

      // Step puck
      puck.x += puck.vx * dt;
      puck.z += puck.vz * dt;
      puck.vx *= 0.986;
      puck.vz *= 0.986;

      // Side bounce
      const sideLimit = AIR_TABLE_HALF_WIDTH - AIR_PUCK_RADIUS;
      if (Math.abs(puck.x) > sideLimit) {
        puck.x = Math.sign(puck.x) * sideLimit;
        puck.vx = -puck.vx * 0.88;
      }

      // Mallet collision
      const dx = puck.x - ai.x;
      const dz = puck.z - ai.z;
      const dist = Math.hypot(dx, dz);
      const minDist = AIR_MALLET_RADIUS + AIR_PUCK_RADIUS + 0.06;
      if (dist < minDist && dist > 1e-4) {
        const nx = dx / dist;
        const nz = dz / dist;
        puck.x += nx * (minDist - dist);
        puck.z += nz * (minDist - dist);
        const speed = Math.min(5, 2.2 + Math.hypot(velX, velZ) * 0.35);
        puck.vx = nx * speed + velX * 0.4;
        puck.vz = nz * speed + velZ * 0.4;
      }
      if (puck.z < minZReachedByPuck) minZReachedByPuck = puck.z;
    }

    // Must never knock the puck into Black's own goal (-AIR_TABLE_HALF_LENGTH)
    expect(minZReachedByPuck).toBeGreaterThan(-AIR_TABLE_HALF_LENGTH + 0.18);
    // And must actually strike the puck forward toward White's side
    expect(puck.z).toBeGreaterThan(0);
  });

  it("presses toward the center line when the puck is far away", () => {
    const target = airHockeyAiTarget(
      { x: 0.4, z: 1.5, vx: 0, vz: 0 },
      { x: 0, z: -1.4 },
      { x: 0, z: 1.5 },
      "b",
    );
    // Pressing means leaving the crease and cutting the angle near center.
    expect(target.z).toBeGreaterThan(-1.4);
    expect(target.speed).toBeGreaterThanOrEqual(5.8);
  });

  it("intercepts a slow incoming puck instead of watching it roll in", () => {
    const target = airHockeyAiTarget(
      { x: 0.8, z: -0.6, vx: 0, vz: -1.0 },
      { x: 0, z: -1.6 },
      { x: 0, z: 1.5 },
      "b",
    );
    expect(target.z).toBeLessThan(-1.0);
    expect(target.x).toBeGreaterThan(0.3);
    expect(target.speed).toBeGreaterThanOrEqual(7);
  });

  it("aims behind the player's lateral sprint", () => {
    const puck: AirPuckState = { x: 0, z: -0.9, vx: 0, vz: 0 };
    const ai = { x: 0.1, z: -1.5 };
    const opponent = { x: 0, z: 1.5 };
    const sprintRight = airHockeyAiTarget(puck, ai, opponent, "b", {
      x: 2.5,
      z: 0,
    });
    const sprintLeft = airHockeyAiTarget(puck, ai, opponent, "b", {
      x: -2.5,
      z: 0,
    });
    // Right sprint: already aligned, so the strike goes behind the sprint.
    expect(sprintRight.x).toBeLessThan(0);
    // Left sprint: first move is the wind-up on the left, then the strike
    // travels to the vacated right side.
    const followUp = airHockeyAiTarget(
      puck,
      { x: sprintLeft.x, z: sprintLeft.z },
      opponent,
      "b",
      { x: -2.5, z: 0 },
    );
    expect(followUp.x).toBeGreaterThan(0);
  });

  it("chooses side-wall bank shots when the opponent blocks the center goal lane", () => {
    const puck: AirPuckState = { x: 0, z: -0.9, vx: 0, vz: 0 };
    // Unaligned: AI starts offset on left (-1.0) while opponent camps center
    // blocking direct shots -> AI lines up for a wide bank shot!
    const bankApproach = airHockeyAiTarget(
      puck,
      { x: -1.0, z: -1.5 },
      { x: 0, z: 1.6 },
      "b",
    );
    expect(Math.abs(bankApproach.x)).toBeGreaterThan(0.2);

    // Opponent shifted far right (+1.1) -> AI aims straight at the open left corner
    const openLeftStrike = airHockeyAiTarget(
      puck,
      { x: 0.08, z: -1.4 },
      { x: 1.1, z: 1.5 },
      "b",
    );
    expect(openLeftStrike.x).toBeLessThan(0);
    expect(openLeftStrike.z).toBeGreaterThan(-0.9);
  });
});
