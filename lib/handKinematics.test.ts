import { describe, expect, it } from "vitest";
import {
  computeNaturalWristOrientation,
  evaluateNaturalHandMove,
  minimumJerk,
} from "./handKinematics";

describe("handKinematics", () => {
  it("minimumJerk starts at 0, ends at 1, and is monotonic", () => {
    expect(minimumJerk(0)).toBe(0);
    expect(minimumJerk(0.5)).toBeCloseTo(0.5, 5);
    expect(minimumJerk(1)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
      const v = minimumJerk(i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it("evaluates a smooth 5-phase natural hand reach with grasp, arc, and release", () => {
    const rest: [number, number, number] = [0.6, 1.75, -5.0];
    const from: [number, number, number] = [0.5, 0.15, -2.5];
    const to: [number, number, number] = [0.5, 0.15, -0.5];

    const start = evaluateNaturalHandMove(rest, from, to, 0);
    expect(start.carrying).toBe(false);
    expect(start.handPos[0]).toBeCloseTo(rest[0], 3);
    expect(start.handPos[1]).toBeCloseTo(rest[1], 3);

    // Mid-carry should be carrying the piece above the board
    const mid = evaluateNaturalHandMove(rest, from, to, 0.51);
    expect(mid.carrying).toBe(true);
    expect(mid.grip).toBeGreaterThan(0.85);
    expect(mid.piecePos[1]).toBeGreaterThan(0.6);

    // End of move releases piece on target and returns hand to rest
    const end = evaluateNaturalHandMove(rest, from, to, 1);
    expect(end.carrying).toBe(false);
    expect(end.piecePos[0]).toBeCloseTo(to[0], 3);
    expect(end.piecePos[2]).toBeCloseTo(to[2], 3);
    expect(end.handPos[0]).toBeCloseTo(rest[0], 3);
    expect(end.handPos[1]).toBeCloseTo(rest[1], 3);
  });

  it("aligns wrist yaw naturally with forearm reach and clamps extreme angles", () => {
    const robotRightReach = computeNaturalWristOrientation({
      shoulderLocal: [0.64, 2.26, 0],
      handLocal: [2.4, 1.4, 2.2],
      velocityLocal: [1.5, 0.4, 0],
      facingSign: 1,
    });
    expect(robotRightReach.yaw).toBeGreaterThan(Math.PI + 0.1);
    expect(robotRightReach.yaw).toBeLessThanOrEqual(Math.PI + 0.58);
    expect(Math.abs(robotRightReach.bankRoll)).toBeLessThanOrEqual(0.24);

    const humanLeftReach = computeNaturalWristOrientation({
      shoulderLocal: [0.45, 1.66, 0],
      handLocal: [-2.0, 1.2, -2.5],
      velocityLocal: [-1.2, -0.3, 0],
      facingSign: -1,
    });
    expect(humanLeftReach.yaw).toBeGreaterThan(0.1);
    expect(humanLeftReach.yaw).toBeLessThanOrEqual(0.58);
  });
});
