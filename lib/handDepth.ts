/**
 * Tilt-compensated monocular 3D hand depth estimation and filtering.
 *
 * Why naive 2D `wrist -> middle_mcp` palm-span fails:
 * Tilting the hand toward or away from the webcam foreshortens that single 2D
 * segment by cos(pitch), tricking naive depth trackers into thinking the hand
 * moved far away.
 *
 * Solution:
 * MediaPipe GestureRecognizer provides BOTH normalized 2D image `landmarks` and
 * metric 3D `worldLandmarks` (in meters, rotation/tilt-resolved). For every rigid
 * palm chord (a, b) among {wrist(0), index_mcp(5), middle_mcp(9), ring_mcp(13),
 * pinky_mcp(17)}, pinhole camera geometry gives:
 *
 *     L_2d(a, b) = f_y * L_xy_world(a, b) / Z_cam
 *     => Z_cam(a, b) = f_y * L_xy_world(a, b) / L_2d(a, b)
 *
 * Weighting each chord by its face-on factor (L_xy_world / L_3d_world)^2 and
 * taking the weighted median across all rigid palm chords makes the distance
 * estimate invariant to pitch, yaw, roll, aspect ratio, and single-landmark
 * glitches. When `worldLandmarks` is unavailable, a 2D orthogonal palm-length +
 * knuckle-width + palm-area fallback is used instead.
 */

import type { LandmarkPoint } from "./handGesture";
import { OneEuroFilter } from "./oneEuroFilter";

export type RawHandDepth = {
  /** Estimated distance from camera in meters (smaller = closer to camera). */
  distanceMeters: number;
  /** Apparent normalized palm scale (larger = closer to camera). */
  apparentScale: number;
  /** Estimation confidence in [0, 1]. */
  confidence: number;
  method: "world-pinhole" | "palm-chord-2d" | "none";
};

export type HandDepthSample = {
  /** Normalized depth in [0, 1]: 0 = far/pulled back, 0.5 = neutral, 1 = close/pushed forward. */
  depth: number;
  /** Signed forward-push velocity in normalized units/sec (+ = pushing toward camera). */
  depthVelocity: number;
  /** Filtered metric distance from camera in meters. */
  distanceMeters: number;
  /** Current neutral resting distance baseline in meters. */
  baselineMeters: number;
  /** Estimation confidence in [0, 1]. */
  confidence: number;
};

export type EstimateDepthOptions = {
  worldLandmarks?: ReadonlyArray<LandmarkPoint>;
  /** Video aspect ratio (videoWidth / videoHeight). Defaults to 4/3. */
  aspectRatio?: number;
  /**
   * Normalized vertical pinhole focal length f_y = 1 / (2 * tan(VFOV / 2)).
   * Standard laptop/desktop webcams have ~50°–55° vertical FOV => f_y ≈ 1.04.
   */
  focalLengthY?: number;
};

// Rigid structural chords across the palm metacarpals (almost zero flex even
// when curling fingers into a fist or opening into a palm).
const PALM_CHORDS: ReadonlyArray<readonly [number, number]> = [
  [0, 5],
  [0, 9],
  [0, 13],
  [0, 17],
  [5, 17],
  [5, 13],
  [9, 17],
];

// Typical adult palm structural scale (wrist-to-middle-MCP ≈ 0.088 m) used only
// for the 2D fallback when worldLandmarks are absent.
const NOMINAL_PALM_METERS = 0.088;
const DEFAULT_FOCAL_LENGTH_Y = 1.04;
const MIN_DISTANCE_M = 0.16;
const MAX_DISTANCE_M = 1.6;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function weightedMedian(
  samples: ReadonlyArray<{ value: number; weight: number }>,
): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a.value - b.value);
  let totalWeight = 0;
  for (const s of sorted) totalWeight += s.weight;
  if (totalWeight <= 0) return sorted[Math.floor(sorted.length / 2)].value;
  const half = totalWeight * 0.5;
  let acc = 0;
  for (const s of sorted) {
    acc += s.weight;
    if (acc >= half) return s.value;
  }
  return sorted[sorted.length - 1].value;
}

/**
 * Estimates camera-to-hand distance (meters) from 21 normalized 2D landmarks
 * and optional metric 3D `worldLandmarks`.
 */
export function estimateRawHandDepth(
  landmarks: ReadonlyArray<LandmarkPoint> | undefined,
  options?: EstimateDepthOptions,
): RawHandDepth {
  if (!landmarks || landmarks.length < 21) {
    return {
      distanceMeters: 0.55,
      apparentScale: 0,
      confidence: 0,
      method: "none",
    };
  }

  const aspectX =
    options?.aspectRatio && options.aspectRatio > 0.2 && options.aspectRatio < 5
      ? options.aspectRatio
      : 4 / 3;
  const focalY = options?.focalLengthY ?? DEFAULT_FOCAL_LENGTH_Y;

  const world = options?.worldLandmarks;
  const hasWorld = Boolean(world && world.length >= 21);

  if (hasWorld && world) {
    const estimates: { value: number; weight: number }[] = [];
    let scaleSum = 0;
    let scaleCount = 0;

    for (const [a, b] of PALM_CHORDS) {
      const pA = landmarks[a];
      const pB = landmarks[b];
      const wA = world[a];
      const wB = world[b];

      const dx2 = (pA.x - pB.x) * aspectX;
      const dy2 = pA.y - pB.y;
      const len2D = Math.hypot(dx2, dy2);

      const wx = wA.x - wB.x;
      const wy = wA.y - wB.y;
      const wz = (wA.z ?? 0) - (wB.z ?? 0);
      const lenXY = Math.hypot(wx, wy);
      const len3D = Math.hypot(wx, wy, wz);

      if (len2D < 0.008 || len3D < 0.012 || lenXY < 0.008) continue;

      // Face-on factor in [0, 1]: 1 when chord is parallel to camera plane,
      // near 0 when pointing straight into the lens.
      const faceOn = clamp(lenXY / len3D, 0, 1);
      if (faceOn < 0.28) continue;

      const zMeters = (focalY * lenXY) / len2D;
      if (!Number.isFinite(zMeters) || zMeters < 0.08 || zMeters > 3.0) {
        continue;
      }

      const weight = faceOn * faceOn * len3D;
      estimates.push({ value: zMeters, weight });
      scaleSum += len2D;
      scaleCount += 1;
    }

    if (estimates.length >= 2) {
      const dist = clamp(
        weightedMedian(estimates),
        MIN_DISTANCE_M,
        MAX_DISTANCE_M,
      );
      const avgScale = scaleCount > 0 ? scaleSum / scaleCount : 0;
      const confidence = clamp(estimates.length / PALM_CHORDS.length, 0.35, 1);
      return {
        distanceMeters: dist,
        apparentScale: avgScale,
        confidence,
        method: "world-pinhole",
      };
    }
  }

  // 2D fallback: combine orthogonal palm length (0->9), knuckle width (5->17),
  // and palm triangle area (0, 5, 17) so pitch/yaw tilt doesn't collapse scale.
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  const lenVertical = Math.hypot(
    (wrist.x - middleMcp.x) * aspectX,
    wrist.y - middleMcp.y,
  );
  const lenWidth = Math.hypot(
    (indexMcp.x - pinkyMcp.x) * aspectX,
    indexMcp.y - pinkyMcp.y,
  );

  // Palm triangle area (0, 5, 17) via 2D cross product
  const v1x = (indexMcp.x - wrist.x) * aspectX;
  const v1y = indexMcp.y - wrist.y;
  const v2x = (pinkyMcp.x - wrist.x) * aspectX;
  const v2y = pinkyMcp.y - wrist.y;
  const palmArea = 0.5 * Math.abs(v1x * v2y - v1y * v2x);
  const areaScale = Math.sqrt(Math.max(0, palmArea) * 2.1);

  // Use the stronger of vertical/width chords blended with area scale so a
  // pitched hand (short vertical, full width) still reads accurately.
  const orthoScale = Math.max(lenVertical, lenWidth * 1.12);
  const apparentScale = orthoScale * 0.72 + areaScale * 0.28;

  if (apparentScale < 0.015) {
    return {
      distanceMeters: 0.55,
      apparentScale: 0,
      confidence: 0,
      method: "none",
    };
  }

  const dist = clamp(
    (focalY * NOMINAL_PALM_METERS) / apparentScale,
    MIN_DISTANCE_M,
    MAX_DISTANCE_M,
  );
  return {
    distanceMeters: dist,
    apparentScale,
    confidence: 0.65,
    method: "palm-chord-2d",
  };
}

export type HandDepthTrackerOptions = {
  /** Half-range around the neutral baseline (meters) that maps to depth [0, 1]. */
  reachSpanMeters?: number;
  /** Number of initial frames averaged to lock the user's comfortable resting distance. */
  baselineSamples?: number;
};

/**
 * Stateful, One-Euro-filtered hand depth tracker with automatic neutral
 * baseline calibration, spike rejection, and forward-push velocity.
 */
export function createHandDepthTracker(opts?: HandDepthTrackerOptions) {
  const reachSpanMeters = opts?.reachSpanMeters ?? 0.16;
  const baselineTargetSamples = opts?.baselineSamples ?? 8;

  const distFilter = new OneEuroFilter({
    minCutoff: 1.2,
    beta: 5.5,
    dCutoff: 1.5,
  });

  let baselineMeters = 0.55;
  let baselineCount = 0;
  let baselineSum = 0;
  let lastAcceptedDist = 0;
  let hasDist = false;
  let rejectCount = 0;
  let lastDepth = 0.5;
  let lastAt = 0;
  let depthVelocity = 0;

  return {
    reset() {
      distFilter.reset();
      baselineMeters = 0.55;
      baselineCount = 0;
      baselineSum = 0;
      lastAcceptedDist = 0;
      hasDist = false;
      rejectCount = 0;
      lastDepth = 0.5;
      lastAt = 0;
      depthVelocity = 0;
    },

    recenter() {
      if (hasDist) {
        baselineMeters = clamp(lastAcceptedDist, 0.28, 0.95);
        baselineCount = baselineTargetSamples;
        baselineSum = baselineMeters * baselineTargetSamples;
      } else {
        baselineCount = 0;
        baselineSum = 0;
      }
    },

    update(
      landmarks: ReadonlyArray<LandmarkPoint> | undefined,
      now: number,
      options?: EstimateDepthOptions,
    ): HandDepthSample {
      const raw = estimateRawHandDepth(landmarks, options);
      if (raw.method === "none" || raw.confidence <= 0) {
        return {
          depth: lastDepth,
          depthVelocity: 0,
          distanceMeters: hasDist ? lastAcceptedDist : baselineMeters,
          baselineMeters,
          confidence: 0,
        };
      }

      // Reject 1–2 frame implausible depth teleports (> 55% instant jump)
      // while accepting genuine rapid thrusts if they persist.
      if (hasDist) {
        const ratio = raw.distanceMeters / Math.max(0.05, lastAcceptedDist);
        if ((ratio < 0.58 || ratio > 1.72) && rejectCount < 2) {
          rejectCount += 1;
          return {
            depth: lastDepth,
            depthVelocity,
            distanceMeters: lastAcceptedDist,
            baselineMeters,
            confidence: raw.confidence * 0.5,
          };
        }
      }
      rejectCount = 0;

      const filteredDist = clamp(
        distFilter.filter(raw.distanceMeters, now),
        MIN_DISTANCE_M,
        MAX_DISTANCE_M,
      );
      lastAcceptedDist = filteredDist;
      hasDist = true;

      // Lock the user's natural neutral distance over the first few frames.
      if (baselineCount < baselineTargetSamples) {
        baselineSum += filteredDist;
        baselineCount += 1;
        baselineMeters = clamp(baselineSum / baselineCount, 0.28, 0.95);
      } else {
        // Gentle slow drift compensation only when hand is hovering near neutral.
        const delta = filteredDist - baselineMeters;
        if (Math.abs(delta) < reachSpanMeters * 0.35) {
          baselineMeters = clamp(baselineMeters + delta * 0.004, 0.28, 0.95);
        }
      }

      // Closer to camera (smaller distanceMeters) => higher depth (toward 1).
      const normalized = clamp(
        0.5 + (baselineMeters - filteredDist) / (reachSpanMeters * 2),
        0,
        1,
      );

      if (lastAt > 0 && now > lastAt) {
        const dt = Math.max(0.008, (now - lastAt) / 1000);
        const instantVel = (normalized - lastDepth) / dt;
        depthVelocity += (clamp(instantVel, -8, 8) - depthVelocity) * 0.45;
      } else {
        depthVelocity = 0;
      }

      lastDepth = normalized;
      lastAt = now;

      return {
        depth: normalized,
        depthVelocity,
        distanceMeters: filteredDist,
        baselineMeters,
        confidence: raw.confidence,
      };
    },
  };
}
