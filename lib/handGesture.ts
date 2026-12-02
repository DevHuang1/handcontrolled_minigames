/**
 * Hybrid hand gesture classification, ergonomic camera-to-NDC mapping, and
 * flicker-resistant gesture smoothing shared by the 3D chess arena and all
 * hand-controlled minigames.
 *
 * Uses MediaPipe's metric 3D `worldLandmarks` when available (immune to camera
 * aspect ratio and perspective foreshortening when the hand tilts toward or
 * away from the webcam) and falls back to aspect-corrected 2D `landmarks`,
 * fused with MediaPipe's canned gesture classifier.
 *
 * Pure and synchronous; unit-testable without React, MediaPipe, or a webcam.
 */

export type HandGesture = "none" | "fist" | "palm" | "point";

export type LandmarkPoint = { x: number; y: number; z?: number };

export type CannedGestureCategory = {
  categoryName?: string;
  score?: number;
};

export type ClassifiedGesture = {
  gesture: HandGesture;
  score: number;
  source: "fused" | "canned" | "geometry" | "none";
};

export type ClassifyOptions = {
  /** Metric 3D world landmarks (meters) from MediaPipe GestureRecognizer. */
  worldLandmarks?: ReadonlyArray<LandmarkPoint>;
  /** Video aspect ratio (videoWidth / videoHeight) for 2D fallback scaling. */
  aspectRatio?: number;
};

/** MediaPipe Hands 21-landmark skeleton edges for debug/preview rendering. */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

const CANNED_MIN_SCORE = 0.35;
const CANNED_STRONG_SCORE = 0.65;

type FingerIndices = {
  mcp: number;
  pip: number;
  dip: number;
  tip: number;
};

const FINGERS: readonly FingerIndices[] = [
  { mcp: 5, pip: 6, dip: 7, tip: 8 }, // index
  { mcp: 9, pip: 10, dip: 11, tip: 12 }, // middle
  { mcp: 13, pip: 14, dip: 15, tip: 16 }, // ring
  { mcp: 17, pip: 18, dip: 19, tip: 20 }, // pinky
];

const PALM_CORE_INDICES = [0, 5, 9, 13, 17] as const;

function dist3D(
  a: LandmarkPoint,
  b: LandmarkPoint,
  useZ: boolean,
  aspectX: number,
): number {
  const dx = (a.x - b.x) * aspectX;
  const dy = a.y - b.y;
  const dz = useZ ? (a.z ?? 0) - (b.z ?? 0) : 0;
  return Math.hypot(dx, dy, dz);
}

/**
 * Cosine of the 3D bend angle at `mid` between vectors (prev -> mid) and
 * (mid -> next). +1 = completely straight, 0 = 90° bend, -1 = folded back.
 */
function jointStraightness(
  prev: LandmarkPoint,
  mid: LandmarkPoint,
  next: LandmarkPoint,
  useZ: boolean,
  aspectX: number,
): number {
  const ax = (mid.x - prev.x) * aspectX;
  const ay = mid.y - prev.y;
  const az = useZ ? (mid.z ?? 0) - (prev.z ?? 0) : 0;
  const bx = (next.x - mid.x) * aspectX;
  const by = next.y - mid.y;
  const bz = useZ ? (next.z ?? 0) - (mid.z ?? 0) : 0;
  const lenA = Math.hypot(ax, ay, az);
  const lenB = Math.hypot(bx, by, bz);
  if (lenA < 1e-5 || lenB < 1e-5) return 0;
  return (ax * bx + ay * by + az * bz) / (lenA * lenB);
}

type FingerState = {
  extended: boolean;
  curled: boolean;
  ratio: number;
  palmRatio: number;
  straightness: number;
};

function computePalmCenter3D(
  landmarks: ReadonlyArray<LandmarkPoint>,
): LandmarkPoint {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const idx of PALM_CORE_INDICES) {
    x += landmarks[idx].x;
    y += landmarks[idx].y;
    z += landmarks[idx].z ?? 0;
  }
  const n = PALM_CORE_INDICES.length;
  return { x: x / n, y: y / n, z: z / n };
}

function evaluateFinger(
  landmarks: ReadonlyArray<LandmarkPoint>,
  palmCenter: LandmarkPoint,
  finger: FingerIndices,
  palmSize: number,
  useZ: boolean,
  aspectX: number,
): FingerState {
  const wrist = landmarks[0];
  const mcp = landmarks[finger.mcp];
  const pip = landmarks[finger.pip];
  const dip = landmarks[finger.dip];
  const tip = landmarks[finger.tip];

  const wristToTip = dist3D(wrist, tip, useZ, aspectX);
  const wristToPip = Math.max(dist3D(wrist, pip, useZ, aspectX), 1e-5);
  const mcpToTip = dist3D(mcp, tip, useZ, aspectX);
  const palmToTip = dist3D(palmCenter, tip, useZ, aspectX);
  const ratio = wristToTip / wristToPip;
  const palmRatio = palmToTip / palmSize;

  // Average straightness across MCP-PIP-DIP and PIP-DIP-TIP joints.
  const pipStraight = jointStraightness(mcp, pip, dip, useZ, aspectX);
  const dipStraight = jointStraightness(pip, dip, tip, useZ, aspectX);
  const straightness = (pipStraight + dipStraight) * 0.5;

  const extended =
    (ratio > 1.12 && straightness > 0.25 && mcpToTip > palmSize * 0.44) ||
    (ratio > 1.24 && straightness > 0.05 && palmRatio > 1.15);

  const curled =
    ratio < 1.05 ||
    (ratio < 1.13 && straightness < 0.08) ||
    mcpToTip < palmSize * 0.44 ||
    (palmRatio < 1.02 && straightness < 0.22);

  return { extended, curled, ratio, palmRatio, straightness };
}

/**
 * Rotation-, tilt-, and scale-invariant gesture classification from 21 hand
 * landmarks. Prefers metric 3D `worldLandmarks` when supplied so tilting the
 * hand toward/away from the webcam never causes foreshortening errors.
 */
export function classifyGeometryGesture(
  landmarks: ReadonlyArray<LandmarkPoint> | undefined,
  options?: ClassifyOptions,
): { gesture: HandGesture; score: number } {
  const hasWorld =
    Boolean(options?.worldLandmarks) &&
    (options?.worldLandmarks?.length ?? 0) >= 21;
  const pts = hasWorld ? options!.worldLandmarks! : landmarks;
  if (!pts || pts.length < 21) {
    return { gesture: "none", score: 0 };
  }

  const useZ = hasWorld;
  const aspectX = hasWorld ? 1 : (options?.aspectRatio ?? 1);
  const palmSize = dist3D(pts[0], pts[9], useZ, aspectX);
  if (palmSize < 1e-4) return { gesture: "none", score: 0 };

  const palmCenter = computePalmCenter3D(pts);
  const states = FINGERS.map((finger) =>
    evaluateFinger(pts, palmCenter, finger, palmSize, useZ, aspectX),
  );
  const [index, middle, ring, pinky] = states;
  const extendedCount = states.filter((s) => s.extended).length;
  const curledCount = states.filter((s) => s.curled).length;

  // Point: index clearly extended while middle, ring, and pinky stay curled
  // (or index reaches substantially further than the other three fingers).
  const maxOtherRatio = Math.max(middle.ratio, ring.ratio, pinky.ratio);
  const othersCurled =
    (middle.curled ? 1 : 0) + (ring.curled ? 1 : 0) + (pinky.curled ? 1 : 0);
  if (
    index.extended &&
    !middle.extended &&
    !ring.extended &&
    !pinky.extended &&
    (othersCurled >= 2 || index.ratio > maxOtherRatio + 0.16)
  ) {
    const score = othersCurled === 3 ? 0.92 : 0.78;
    return { gesture: "point", score };
  }

  // Fist: no fingers extended and at least 3 of 4 clearly curled (or all tips
  // tucked tightly near the palm center).
  const avgPalmRatio =
    (index.palmRatio + middle.palmRatio + ring.palmRatio + pinky.palmRatio) / 4;
  if (extendedCount === 0 && (curledCount >= 3 || avgPalmRatio < 1.08)) {
    const score = curledCount === 4 ? 0.92 : 0.78;
    return { gesture: "fist", score };
  }

  // Open palm: at least 3 fingers clearly extended (including index + middle),
  // and at most 1 curled.
  if (
    extendedCount >= 3 &&
    index.extended &&
    middle.extended &&
    curledCount <= 1
  ) {
    const score = extendedCount === 4 ? 0.92 : 0.78;
    return { gesture: "palm", score };
  }

  return { gesture: "none", score: 0 };
}

export function classifyCannedGesture(
  categories: ReadonlyArray<CannedGestureCategory> | undefined,
): { gesture: HandGesture; score: number } {
  if (!categories || categories.length === 0) {
    return { gesture: "none", score: 0 };
  }
  let best: { gesture: HandGesture; score: number } = {
    gesture: "none",
    score: 0,
  };
  for (const cat of categories) {
    const score = cat.score ?? 0;
    if (score < CANNED_MIN_SCORE || score <= best.score) continue;
    if (cat.categoryName === "Closed_Fist") {
      best = { gesture: "fist", score };
    } else if (cat.categoryName === "Open_Palm") {
      best = { gesture: "palm", score };
    } else if (cat.categoryName === "Pointing_Up") {
      best = { gesture: "point", score };
    }
  }
  return best;
}

/**
 * Hybrid fusion of MediaPipe's canned gesture classifier and 21-landmark
 * 3D/aspect-corrected geometric finger state.
 */
export function classifyHandGesture(
  landmarks: ReadonlyArray<LandmarkPoint> | undefined,
  cannedCategories: ReadonlyArray<CannedGestureCategory> | undefined,
  options?: ClassifyOptions,
): ClassifiedGesture {
  const canned = classifyCannedGesture(cannedCategories);
  const geo = classifyGeometryGesture(landmarks, options);

  if (canned.gesture !== "none" && canned.gesture === geo.gesture) {
    return {
      gesture: canned.gesture,
      score: Math.min(1, Math.max(canned.score, geo.score, 0.92)),
      source: "fused",
    };
  }

  if (geo.gesture !== "none" && canned.gesture === "none") {
    return { gesture: geo.gesture, score: geo.score, source: "geometry" };
  }

  if (canned.gesture !== "none" && geo.gesture === "none") {
    if (canned.score >= CANNED_MIN_SCORE) {
      return { gesture: canned.gesture, score: canned.score, source: "canned" };
    }
    return { gesture: "none", score: 0, source: "none" };
  }

  if (geo.gesture !== "none" && canned.gesture !== "none") {
    if (canned.score >= CANNED_STRONG_SCORE && canned.score > geo.score) {
      return { gesture: canned.gesture, score: canned.score, source: "canned" };
    }
    return { gesture: geo.gesture, score: geo.score, source: "geometry" };
  }

  return { gesture: "none", score: 0, source: "none" };
}

/**
 * Maps a normalized camera coordinate (x, y in [0, 1]) into mirrored screen
 * NDC ([-1, 1] x [-1, 1]) using an ergonomic active comfort zone.
 */
export function mapCameraToNdc(
  rawX: number,
  rawY: number,
  marginX = 0.14,
  marginY = 0.14,
): { ndcX: number; ndcY: number } {
  const spanX = Math.max(0.1, 1 - marginX * 2);
  const spanY = Math.max(0.1, 1 - marginY * 2);
  const normX = Math.max(0, Math.min(1, (rawX - marginX) / spanX));
  const normY = Math.max(0, Math.min(1, (rawY - marginY) / spanY));
  return {
    ndcX: 1 - normX * 2,
    ndcY: 1 - normY * 2,
  };
}

/**
 * Flicker-resistant rolling gesture smoother with hysteresis and switch dominance.
 */
export function createGestureSmoother(opts?: {
  windowMs?: number;
  enterWeight?: number;
  holdGraceMs?: number;
  switchDominance?: number;
}) {
  const windowMs = opts?.windowMs ?? 210;
  const enterWeight = opts?.enterWeight ?? 1.15;
  const holdGraceMs = opts?.holdGraceMs ?? 180;
  const switchDominance = opts?.switchDominance ?? 1.2;

  let current: HandGesture = "none";
  let lastMatchedAt = 0;
  const history: { gesture: HandGesture; score: number; at: number }[] = [];

  return {
    reset() {
      current = "none";
      lastMatchedAt = 0;
      history.length = 0;
    },

    update(gesture: HandGesture, score: number, now: number): HandGesture {
      if (gesture !== "none" && score > 0) {
        history.push({ gesture, score, at: now });
      }
      while (history.length > 0 && now - history[0].at > windowMs) {
        history.shift();
      }

      const totals: Record<Exclude<HandGesture, "none">, number> = {
        fist: 0,
        palm: 0,
        point: 0,
      };
      for (const entry of history) {
        if (entry.gesture !== "none") {
          totals[entry.gesture] += entry.score;
        }
      }

      let bestGesture: HandGesture = "none";
      let bestWeight = 0;
      for (const key of ["fist", "palm", "point"] as const) {
        if (totals[key] > bestWeight) {
          bestWeight = totals[key];
          bestGesture = key;
        }
      }

      if (bestGesture !== "none" && bestWeight >= enterWeight) {
        if (
          current === "none" ||
          bestGesture === current ||
          bestWeight >= totals[current] * switchDominance
        ) {
          current = bestGesture;
          lastMatchedAt = now;
          return current;
        }
      }

      if (
        current !== "none" &&
        (gesture === current || now - lastMatchedAt <= holdGraceMs)
      ) {
        if (gesture === current) lastMatchedAt = now;
        return current;
      }

      current = "none";
      return current;
    },
  };
}
