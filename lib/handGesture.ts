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
  /** Continuous extension score in [0, 1] blending reach, straightness, palm distance. */
  score: number;
};

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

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

  const score = Math.min(
    1,
    Math.max(
      0,
      0.45 * smoothstep(1.02, 1.3, ratio) +
        0.35 * smoothstep(0.05, 0.55, straightness) +
        0.2 * smoothstep(0.85, 1.3, palmRatio),
    ),
  );

  return { extended, curled, ratio, palmRatio, straightness, score };
}

export type FingerExtensionScores = {
  index: number;
  middle: number;
  ring: number;
  pinky: number;
};

function evaluateAllFingers(
  pts: ReadonlyArray<LandmarkPoint>,
  useZ: boolean,
  aspectX: number,
): { states: FingerState[]; palmSize: number } | null {
  const palmSize = dist3D(pts[0], pts[9], useZ, aspectX);
  if (palmSize < 1e-4) return null;
  const palmCenter = computePalmCenter3D(pts);
  const states = FINGERS.map((finger) =>
    evaluateFinger(pts, palmCenter, finger, palmSize, useZ, aspectX),
  );
  return { states, palmSize };
}

function resolveLandmarkSet(
  landmarks: ReadonlyArray<LandmarkPoint> | undefined,
  options?: ClassifyOptions,
): { pts: ReadonlyArray<LandmarkPoint>; useZ: boolean; aspectX: number } | null {
  const hasWorld =
    Boolean(options?.worldLandmarks) &&
    (options?.worldLandmarks?.length ?? 0) >= 21;
  const pts = hasWorld ? options!.worldLandmarks! : landmarks;
  if (!pts || pts.length < 21) return null;
  return {
    pts,
    useZ: hasWorld,
    aspectX: hasWorld ? 1 : (options?.aspectRatio ?? 1),
  };
}

/**
 * Continuous per-finger extension scores in [0, 1] (0 = fully curled,
 * 1 = fully extended). Borderline poses — a relaxed middle finger while
 * pointing, a half-open pinky on a palm — land in between instead of
 * collapsing to the binary extended/curled states.
 */
export function fingerExtensionScores(
  landmarks: ReadonlyArray<LandmarkPoint> | undefined,
  options?: ClassifyOptions,
): FingerExtensionScores {
  const resolved = resolveLandmarkSet(landmarks, options);
  if (!resolved) return { index: 0, middle: 0, ring: 0, pinky: 0 };
  const evaluated = evaluateAllFingers(
    resolved.pts,
    resolved.useZ,
    resolved.aspectX,
  );
  if (!evaluated) return { index: 0, middle: 0, ring: 0, pinky: 0 };
  const [index, middle, ring, pinky] = evaluated.states;
  return {
    index: index.score,
    middle: middle.score,
    ring: ring.score,
    pinky: pinky.score,
  };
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
  const resolved = resolveLandmarkSet(landmarks, options);
  if (!resolved) return { gesture: "none", score: 0 };
  const evaluated = evaluateAllFingers(
    resolved.pts,
    resolved.useZ,
    resolved.aspectX,
  );
  if (!evaluated) return { gesture: "none", score: 0 };
  const states = evaluated.states;
  const [index, middle, ring, pinky] = states;

  // Continuous-score rules first: they accept borderline poses the binary
  // states reject (relaxed supporting fingers while pointing, a half-open
  // pinky on a palm, a fist whose fingers wrap at slightly uneven angles)
  // and grade confidence by the margin instead of a flat 0.78/0.92.
  const scores = states.map((state) => state.score);
  const avgScore = scores.reduce((total, score) => total + score, 0) / 4;
  const maxOtherScore = Math.max(middle.score, ring.score, pinky.score);
  const avgOtherScore = (middle.score + ring.score + pinky.score) / 3;

  if (
    index.score >= 0.62 &&
    index.score >= maxOtherScore + 0.18 &&
    avgOtherScore <= 0.5
  ) {
    return {
      gesture: "point",
      score: Math.min(0.95, 0.6 + index.score * 0.35),
    };
  }
  if (
    avgScore >= 0.62 &&
    index.score >= 0.55 &&
    middle.score >= 0.55 &&
    scores.filter((score) => score >= 0.6).length >= 3
  ) {
    return { gesture: "palm", score: Math.min(0.95, Math.max(0.62, avgScore)) };
  }
  if (avgScore <= 0.32 && Math.max(...scores) <= 0.5) {
    return {
      gesture: "fist",
      score: Math.min(0.95, 0.62 + (0.32 - avgScore) * 1.1),
    };
  }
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
  /** Recency decay half-life-ish timescale; stale frames fade exponentially. */
  decayMs?: number;
  /** A single frame at/above this score enters immediately (from "none"). */
  fastScore?: number;
}) {
  const windowMs = opts?.windowMs ?? 210;
  const enterWeight = opts?.enterWeight ?? 1.15;
  const holdGraceMs = opts?.holdGraceMs ?? 180;
  const switchDominance = opts?.switchDominance ?? 1.2;
  const decayMs = Math.max(20, opts?.decayMs ?? 120);
  const fastScore = opts?.fastScore ?? 0.88;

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
          // Recency-weighted: a frame from 180ms ago counts for less than a
          // third of a fresh one, so stale flicker cannot accumulate.
          totals[entry.gesture] +=
            entry.score * Math.exp(-(now - entry.at) / decayMs);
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

      if (bestGesture !== "none") {
        const latest = history[history.length - 1];
        const fastEnter =
          current === "none" &&
          latest !== undefined &&
          latest.gesture === bestGesture &&
          latest.score >= fastScore;
        // Sustaining the current gesture needs far less evidence than
        // entering a new one (hysteresis without the sticky lag).
        const threshold =
          bestGesture === current ? enterWeight * 0.5 : enterWeight;
        if (bestWeight >= threshold || fastEnter) {
          if (
            current === "none" ||
            bestGesture === current ||
            fastEnter ||
            bestWeight >= totals[current] * switchDominance
          ) {
            current = bestGesture;
            lastMatchedAt = now;
            return current;
          }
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
