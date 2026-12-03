import { describe, expect, it } from "vitest";
import {
  BAD_COURT_HALF_LENGTH,
  BAD_COURT_HALF_WIDTH,
  BAD_DRAG,
  BAD_GRAVITY,
  BAD_NET_HEIGHT,
  BAD_RACKET_Z,
  BAD_SHUTTLE_FLOOR,
  BAD_WIN_SCORE,
  badMatchWinner,
  badOpponent,
  badmintonAiIntercept,
  badmintonAiTarget,
  computeBadmintonAiReturn,
  initialBadScores,
  parseBadSnapshot,
  type BadShuttleState,
} from "./badminton";

function flyShuttle(start: BadShuttleState) {
  const s = { ...start };
  const dt = 1 / 120;
  let crossedNet = false;
  let netY = 0;
  for (let step = 0; step < 600; step += 1) {
    const prevZ = s.z;
    s.vy -= BAD_GRAVITY * dt;
    const speed = Math.hypot(s.vx, s.vy, s.vz);
    const drag = 1 / (1 + BAD_DRAG * speed * dt);
    s.vx *= drag;
    s.vy *= drag;
    s.vz *= drag;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    if ((prevZ > 0 && s.z <= 0) || (prevZ < 0 && s.z >= 0)) {
      crossedNet = true;
      netY = s.y;
    }
    if (s.y <= BAD_SHUTTLE_FLOOR) {
      return { crossedNet, netY, landX: s.x, landZ: s.z };
    }
  }
  return { crossedNet, netY, landX: s.x, landZ: s.z };
}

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

  it("leaves out-of-bounds shuttles alone in badmintonAiIntercept", () => {
    // High fast smash flying long out the back baseline
    const wayLong = {
      x: 0,
      y: 2.4,
      z: 1.5,
      vx: 0,
      vy: 3.8,
      vz: -7.5,
    };
    expect(badmintonAiIntercept(wayLong, -BAD_RACKET_Z)).toBeNull();

    // Valid clear landing in bounds
    const inCourt = {
      x: 0.2,
      y: 2.1,
      z: 2.0,
      vx: 0.1,
      vy: 4.1,
      vz: -4.2,
    };
    const intercept = badmintonAiIntercept(inCourt, -BAD_RACKET_Z);
    expect(intercept).not.toBeNull();
    expect(intercept!.y).toBeGreaterThan(BAD_SHUTTLE_FLOOR);
    expect(intercept!.eta).toBeGreaterThan(0);
  });

  it("varies return depth between drops, drives, and deep clears", () => {
    const depths: number[] = [];
    for (let shot = 0; shot < 8; shot += 1) {
      const shuttle: BadShuttleState = {
        x: 0.2,
        y: 1.5,
        z: -BAD_RACKET_Z + 0.12,
        vx: 0.1,
        vy: -1.2,
        vz: -4.6,
      };
      const ret = computeBadmintonAiReturn(
        shuttle,
        { x: 0.2, y: 1.5 },
        0,
        "b",
        0,
        shot,
      );
      const flight = flyShuttle({ ...shuttle, ...ret });
      expect(flight.crossedNet).toBe(true);
      depths.push(flight.landZ);
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(0.4);
  });

  it("computes AI returns that always clear the net, land inside the wide court, and wrong-foot moving players", () => {
    const heights = [0.75, 1.15, 1.55, 2.25];
    const xs = [-1.6, 0, 1.6];
    const oppXs = [-1.5, 0, 1.5];

    for (const y of heights) {
      for (const x of xs) {
        for (const oppX of oppXs) {
          const shuttle: BadShuttleState = {
            x,
            y,
            z: -BAD_RACKET_Z + 0.12,
            vx: 0.2,
            vy: -1.5,
            vz: -4.8,
          };
          const ret = computeBadmintonAiReturn(shuttle, { x, y }, oppX, "b");
          expect(ret.vz).toBeGreaterThan(0);
          if (oppX > 0.5) expect(ret.vx).toBeLessThan(0);
          if (oppX < -0.5) expect(ret.vx).toBeGreaterThan(0);

          const flight = flyShuttle({ ...shuttle, ...ret });
          expect(flight.crossedNet).toBe(true);
          expect(flight.netY).toBeGreaterThanOrEqual(BAD_NET_HEIGHT);
          expect(Math.abs(flight.landX)).toBeLessThanOrEqual(
            BAD_COURT_HALF_WIDTH,
          );
          expect(flight.landZ).toBeGreaterThan(0.2);
          expect(flight.landZ).toBeLessThanOrEqual(BAD_COURT_HALF_LENGTH);
        }
      }
    }

    // Wrong-footing: opponent sprinting left (-2.5) gets pushed right (+vx)
    const wrongFoot = computeBadmintonAiReturn(
      { x: 0, y: 1.6, z: -BAD_RACKET_Z + 0.12, vx: 0, vy: 0, vz: -4.5 },
      { x: 0, y: 1.6 },
      -0.2,
      "b",
      -2.6,
    );
    expect(wrongFoot.vx).toBeGreaterThan(1.5);
  });
});
