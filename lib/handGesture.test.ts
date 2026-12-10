import { describe, expect, it } from "vitest";
import {
  classifyGeometryGesture,
  classifyHandGesture,
  createGestureSmoother,
  fingerExtensionScores,
  mapCameraToNdc,
  type LandmarkPoint,
} from "./handGesture";

function makeHand(opts: {
  extended: { index: boolean; middle: boolean; ring: boolean; pinky: boolean };
  angleRad?: number;
  pitchRad?: number;
}): LandmarkPoint[] {
  const angle = opts.angleRad ?? 0;
  const pitch = opts.pitchRad ?? 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const rot = (x: number, y: number, z = 0): LandmarkPoint => {
    // Rotate in XY plane first, then pitch around X axis (tilting toward camera)
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    const py = ry * cosP - z * sinP;
    const pz = ry * sinP + z * cosP;
    return {
      x: 0.5 + rx,
      y: 0.5 + py,
      z: pz,
    };
  };

  const pts: LandmarkPoint[] = new Array(21);
  pts[0] = rot(0, 0.14, 0);
  pts[1] = rot(-0.05, 0.11, 0);
  pts[2] = rot(-0.08, 0.07, 0);
  pts[3] = rot(-0.1, 0.03, 0);
  pts[4] = rot(-0.12, 0.0, 0);

  const fingerDefs = [
    { base: 5, x: -0.05, ext: opts.extended.index },
    { base: 9, x: -0.015, ext: opts.extended.middle },
    { base: 13, x: 0.02, ext: opts.extended.ring },
    { base: 17, x: 0.055, ext: opts.extended.pinky },
  ];

  for (const f of fingerDefs) {
    pts[f.base] = rot(f.x, 0.0, 0);
    if (f.ext) {
      pts[f.base + 1] = rot(f.x, -0.06, 0);
      pts[f.base + 2] = rot(f.x, -0.11, 0);
      pts[f.base + 3] = rot(f.x, -0.16, 0);
    } else {
      pts[f.base + 1] = rot(f.x, -0.04, 0.02);
      pts[f.base + 2] = rot(f.x, 0.01, 0.05);
      pts[f.base + 3] = rot(f.x, 0.05, 0.03);
    }
  }
  return pts;
}

describe("classifyGeometryGesture", () => {
  it("detects open palm, closed fist, and index point upright", () => {
    const palm = makeHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
    });
    const fist = makeHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
    });
    const point = makeHand({
      extended: { index: true, middle: false, ring: false, pinky: false },
    });

    expect(classifyGeometryGesture(palm).gesture).toBe("palm");
    expect(classifyGeometryGesture(fist).gesture).toBe("fist");
    expect(classifyGeometryGesture(point).gesture).toBe("point");
  });

  it("scores extended fingers near 1 and curled fingers near 0", () => {
    const palm = makeHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
    });
    const fist = makeHand({
      extended: { index: false, middle: false, ring: false, pinky: false },
    });
    const palmScores = fingerExtensionScores(palm);
    const fistScores = fingerExtensionScores(fist);
    for (const key of ["index", "middle", "ring", "pinky"] as const) {
      expect(palmScores[key]).toBeGreaterThan(0.8);
      expect(fistScores[key]).toBeLessThan(0.35);
    }
    expect(fingerExtensionScores(undefined)).toEqual({
      index: 0,
      middle: 0,
      ring: 0,
      pinky: 0,
    });
  });

  it("stays rotation-invariant when pointing sideways or downward", () => {
    for (const angleRad of [Math.PI / 2, Math.PI, -Math.PI / 2, 0.9]) {
      const sidewaysPoint = makeHand({
        extended: { index: true, middle: false, ring: false, pinky: false },
        angleRad,
      });
      expect(classifyGeometryGesture(sidewaysPoint).gesture).toBe("point");

      const rotatedFist = makeHand({
        extended: { index: false, middle: false, ring: false, pinky: false },
        angleRad,
      });
      expect(classifyGeometryGesture(rotatedFist).gesture).toBe("fist");
    }
  });

  it("stays accurate when tilted steeply toward the camera using 3D worldLandmarks", () => {
    const tiltedPoint = makeHand({
      extended: { index: true, middle: false, ring: false, pinky: false },
      pitchRad: 1.1, // ~63 degrees toward camera
    });
    const tiltedPalm = makeHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
      pitchRad: 1.1,
    });
    expect(
      classifyGeometryGesture(undefined, { worldLandmarks: tiltedPoint }).gesture,
    ).toBe("point");
    expect(
      classifyGeometryGesture(undefined, { worldLandmarks: tiltedPalm }).gesture,
    ).toBe("palm");
  });
});

describe("classifyHandGesture", () => {
  it("falls back to geometry when MediaPipe canned gesture returns None", () => {
    const sidewaysPoint = makeHand({
      extended: { index: true, middle: false, ring: false, pinky: false },
      angleRad: Math.PI / 2,
    });
    const result = classifyHandGesture(sidewaysPoint, [
      { categoryName: "None", score: 0.9 },
    ]);
    expect(result.gesture).toBe("point");
    expect(result.source).toBe("geometry");
  });

  it("fuses agreeing canned and geometric signals with high confidence", () => {
    const palm = makeHand({
      extended: { index: true, middle: true, ring: true, pinky: true },
    });
    const result = classifyHandGesture(palm, [
      { categoryName: "Open_Palm", score: 0.52 },
    ]);
    expect(result.gesture).toBe("palm");
    expect(result.source).toBe("fused");
    expect(result.score).toBeGreaterThanOrEqual(0.9);
  });
});

describe("mapCameraToNdc", () => {
  it("maps the ergonomic comfort zone to full [-1, 1] mirrored NDC", () => {
    expect(mapCameraToNdc(0.5, 0.5)).toEqual({ ndcX: 0, ndcY: 0 });
    expect(mapCameraToNdc(0.14, 0.14)).toEqual({ ndcX: 1, ndcY: 1 });
    expect(mapCameraToNdc(0.86, 0.86)).toEqual({ ndcX: -1, ndcY: -1 });
    expect(mapCameraToNdc(0.0, 1.0)).toEqual({ ndcX: 1, ndcY: -1 });
  });
});

describe("createGestureSmoother", () => {
  it("enters quickly and rides out single-frame flicker without dropping", () => {
    const smoother = createGestureSmoother();
    expect(smoother.update("point", 0.85, 0)).toBe("none");
    expect(smoother.update("point", 0.85, 33)).toBe("point");
    expect(smoother.update("none", 0, 66)).toBe("point");
    expect(smoother.update("point", 0.8, 99)).toBe("point");
    expect(smoother.update("none", 0, 350)).toBe("none");
  });

  it("enters immediately on a single confident frame", () => {
    const smoother = createGestureSmoother();
    expect(smoother.update("point", 0.95, 0)).toBe("point");
  });

  it("recency decay stops stale weak frames from accumulating into entry", () => {
    const smoother = createGestureSmoother();
    expect(smoother.update("point", 0.6, 0)).toBe("none");
    // 180ms later the first frame has faded to ~22% weight, so the pair
    // (which would have summed to 1.2 under uniform weighting) stays out.
    expect(smoother.update("point", 0.6, 180)).toBe("none");
    expect(smoother.update("point", 0.6, 213)).toBe("none");
    expect(smoother.update("point", 0.6, 246)).toBe("point");
  });
});
