import { describe, expect, it } from "vitest";
import {
  createHandDepthTracker,
  estimateRawHandDepth,
} from "./handDepth";
import type { LandmarkPoint } from "./handGesture";

/**
 * Synthesizes a physically consistent pinhole projection of a 3D hand at
 * distance `zCam` (meters) with optional pitch tilt around the X axis.
 */
function syntheticHandAt(
  zCam: number,
  pitchRad = 0,
  aspectRatio = 4 / 3,
  focalLengthY = 1.04,
): { landmarks: LandmarkPoint[]; worldLandmarks: LandmarkPoint[] } {
  // Base upright open palm in meters (wrist at origin, fingers along -Y).
  const baseWorld: LandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: 0,
    y: 0,
    z: 0,
  }));
  baseWorld[0] = { x: 0, y: 0.05, z: 0 }; // wrist
  baseWorld[5] = { x: -0.036, y: -0.032, z: 0 }; // index MCP
  baseWorld[9] = { x: -0.008, y: -0.038, z: 0 }; // middle MCP
  baseWorld[13] = { x: 0.018, y: -0.034, z: 0 }; // ring MCP
  baseWorld[17] = { x: 0.04, y: -0.022, z: 0 }; // pinky MCP

  // Rotate around X axis by pitchRad (tilting fingers toward/away from lens)
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const worldLandmarks: LandmarkPoint[] = baseWorld.map((pt) => ({
    x: pt.x,
    y: pt.y * cosP - (pt.z ?? 0) * sinP,
    z: pt.y * sinP + (pt.z ?? 0) * cosP,
  }));

  // Project through pinhole camera onto normalized [0, 1] x [0, 1] image
  const landmarks: LandmarkPoint[] = worldLandmarks.map((w) => ({
    x: 0.5 + (focalLengthY * w.x) / (zCam * aspectRatio),
    y: 0.5 + (focalLengthY * w.y) / zCam,
    z: (w.z ?? 0) / zCam,
  }));

  return { landmarks, worldLandmarks };
}

describe("handDepth", () => {
  it("recovers accurate metric camera distance using pinhole world-landmark geometry", () => {
    const near = syntheticHandAt(0.35);
    const mid = syntheticHandAt(0.55);
    const far = syntheticHandAt(0.85);

    const estNear = estimateRawHandDepth(near.landmarks, {
      worldLandmarks: near.worldLandmarks,
      aspectRatio: 4 / 3,
    });
    const estMid = estimateRawHandDepth(mid.landmarks, {
      worldLandmarks: mid.worldLandmarks,
      aspectRatio: 4 / 3,
    });
    const estFar = estimateRawHandDepth(far.landmarks, {
      worldLandmarks: far.worldLandmarks,
      aspectRatio: 4 / 3,
    });

    expect(estNear.method).toBe("world-pinhole");
    expect(estNear.distanceMeters).toBeCloseTo(0.35, 2);
    expect(estMid.distanceMeters).toBeCloseTo(0.55, 2);
    expect(estFar.distanceMeters).toBeCloseTo(0.85, 2);
  });

  it("stays accurate even when the hand pitches 55 degrees toward the camera", () => {
    const flat = syntheticHandAt(0.55, 0, 16 / 9);
    const pitched = syntheticHandAt(0.55, (55 * Math.PI) / 180, 16 / 9);

    const estFlat = estimateRawHandDepth(flat.landmarks, {
      worldLandmarks: flat.worldLandmarks,
      aspectRatio: 16 / 9,
    });
    const estPitched = estimateRawHandDepth(pitched.landmarks, {
      worldLandmarks: pitched.worldLandmarks,
      aspectRatio: 16 / 9,
    });

    expect(Math.abs(estPitched.distanceMeters - estFlat.distanceMeters)).toBeLessThan(0.02);
  });

  it("falls back cleanly to 2D orthogonal palm chords when worldLandmarks are absent", () => {
    const near = syntheticHandAt(0.35);
    const far = syntheticHandAt(0.75);

    const estNear = estimateRawHandDepth(near.landmarks, { aspectRatio: 4 / 3 });
    const estFar = estimateRawHandDepth(far.landmarks, { aspectRatio: 4 / 3 });

    expect(estNear.method).toBe("palm-chord-2d");
    expect(estFar.method).toBe("palm-chord-2d");
    expect(estNear.distanceMeters).toBeLessThan(estFar.distanceMeters);
  });

  it("tracks normalized push/pull depth, positive push velocity, and rejects 1-frame spikes", () => {
    const tracker = createHandDepthTracker({
      reachSpanMeters: 0.16,
      baselineSamples: 4,
    });
    let t = 1000;

    // Establish neutral baseline at 0.55m
    let sample = tracker.update(undefined, t);
    for (let i = 0; i < 6; i += 1) {
      const h = syntheticHandAt(0.55);
      sample = tracker.update(h.landmarks, t, {
        worldLandmarks: h.worldLandmarks,
        aspectRatio: 4 / 3,
      });
      t += 33;
    }
    expect(sample.depth).toBeCloseTo(0.5, 1);

    // 1-frame glitch teleport to 1.4m should be rejected without corrupting depth
    const glitch = syntheticHandAt(1.4);
    const glitchSample = tracker.update(glitch.landmarks, t, {
      worldLandmarks: glitch.worldLandmarks,
      aspectRatio: 4 / 3,
    });
    t += 33;
    expect(glitchSample.depth).toBeGreaterThan(0.4);

    // Genuine forward push from 0.55m -> 0.39m should raise depth near 1.0 with positive velocity
    let pushed = glitchSample;
    for (let i = 1; i <= 6; i += 1) {
      const z = 0.55 - i * 0.028;
      const h = syntheticHandAt(z);
      pushed = tracker.update(h.landmarks, t, {
        worldLandmarks: h.worldLandmarks,
        aspectRatio: 4 / 3,
      });
      t += 33;
    }
    expect(pushed.depth).toBeGreaterThan(0.8);
    expect(pushed.depthVelocity).toBeGreaterThan(0.2);
  });
});
