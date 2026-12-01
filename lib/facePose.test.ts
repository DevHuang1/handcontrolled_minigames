import { describe, expect, it } from "vitest";
import { assessFacePose, FACE_POSE_LIMITS } from "./facePose";
import type { FacePoint } from "./faceExplain";

function landmarksWith(overrides: Record<number, FacePoint>): FacePoint[] {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  for (const [index, point] of Object.entries(overrides)) {
    points[Number(index)] = point;
  }
  return points;
}

const frontal = () =>
  landmarksWith({
    33: { x: 0.4, y: 0.44 },
    263: { x: 0.6, y: 0.44 },
    1: { x: 0.5, y: 0.52 },
  });

describe("assessFacePose", () => {
  it("accepts a frontal, centred face", () => {
    const pose = assessFacePose(frontal());
    expect(pose).not.toBeNull();
    expect(pose!.usable).toBe(true);
    expect(pose!.yaw).toBeCloseTo(0, 5);
    expect(pose!.roll).toBeCloseTo(0, 5);
    expect(pose!.interocular).toBeCloseTo(0.2, 5);
  });

  it("rejects a strong yaw", () => {
    const pose = assessFacePose(
      landmarksWith({
        33: { x: 0.4, y: 0.44 },
        263: { x: 0.6, y: 0.44 },
        1: { x: 0.62, y: 0.52 },
      }),
    );
    expect(pose!.yaw).toBeGreaterThan(FACE_POSE_LIMITS.maxYawRatio);
    expect(pose!.usable).toBe(false);
  });

  it("rejects a tilted head", () => {
    const pose = assessFacePose(
      landmarksWith({
        33: { x: 0.4, y: 0.42 },
        263: { x: 0.6, y: 0.55 },
        1: { x: 0.5, y: 0.53 },
      }),
    );
    expect(Math.abs(pose!.roll)).toBeGreaterThan(FACE_POSE_LIMITS.maxRollRadians);
    expect(pose!.usable).toBe(false);
  });

  it("rejects a face that is too far from the camera", () => {
    const pose = assessFacePose(
      landmarksWith({
        33: { x: 0.495, y: 0.44 },
        263: { x: 0.505, y: 0.44 },
        1: { x: 0.5, y: 0.52 },
      }),
    );
    expect(pose!.interocular).toBeLessThan(FACE_POSE_LIMITS.minInterocular);
    expect(pose!.usable).toBe(false);
  });

  it("returns null when required landmarks are missing", () => {
    expect(assessFacePose([])).toBeNull();
  });
});
