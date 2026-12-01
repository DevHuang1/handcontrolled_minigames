/**
 * Landmark-geometry features that supplement MediaPipe's 52 blendshapes.
 *
 * The blendshape model already sees the full 478-point face mesh, but its
 * coefficients can be noisy when the face is small, partially turned, or when
 * a person's expression differs from the training set. These four geometric
 * measurements are deliberately simple, scale-normalized ratios that are
 * stable under lighting changes and cheap to compute:
 *
 *   - eye openness       (eyelid gap / eye width)
 *   - brow-eye distance  (brow-to-upper-lid distance / interocular)
 *   - inner-brow furrow  (closer inner brows = more furrowed)
 *   - mouth-corner drop  (corners below the lip centre = frown)
 *
 * Values are 0..1 and tension-oriented: larger generally means more visible
 * signal. The live tracker subtracts the user's resting baseline, so the
 * classifier only reacts to *changes* from that person's neutral face.
 */

export type LandmarkPoint = { x: number; y: number };

export type FaceGeometryFeatures = {
  geoEyeOpen: number;
  geoBrowRaise: number;
  geoBrowFurrow: number;
  geoMouthDrop: number;
};

export const FACE_GEOMETRY_KEYS = [
  "geoEyeOpen",
  "geoBrowRaise",
  "geoBrowFurrow",
  "geoMouthDrop",
] as const satisfies readonly (keyof FaceGeometryFeatures)[];

export function emptyFaceGeometry(): FaceGeometryFeatures {
  return {
    geoEyeOpen: 0,
    geoBrowRaise: 0,
    geoBrowFurrow: 0,
    geoMouthDrop: 0,
  };
}

// MediaPipe FaceLandmarker canonical indices.
const LEFT_EYE_OUTER = 33;
const LEFT_EYE_INNER = 133;
const LEFT_EYE_UPPER = 159;
const LEFT_EYE_LOWER = 145;
const RIGHT_EYE_INNER = 362;
const RIGHT_EYE_OUTER = 263;
const RIGHT_EYE_UPPER = 386;
const RIGHT_EYE_LOWER = 374;
const LEFT_BROW_MID = 105;
const RIGHT_BROW_MID = 334;
const LEFT_INNER_BROW = 55;
const RIGHT_INNER_BROW = 285;
const MOUTH_LEFT = 61;
const MOUTH_RIGHT = 291;
const UPPER_LIP = 13;
const LOWER_LIP = 14;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function distance(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Compute the four geometry features. Returns zeros when the mesh is missing
 * or too sparse (e.g. the 68-point face-api fallback).
 */
export function faceGeometryFeatures(
  landmarks: LandmarkPoint[] | null | undefined,
): FaceGeometryFeatures {
  if (!landmarks || landmarks.length < 400) return emptyFaceGeometry();

  const leftOuter = landmarks[LEFT_EYE_OUTER];
  const leftInner = landmarks[LEFT_EYE_INNER];
  const leftUpper = landmarks[LEFT_EYE_UPPER];
  const leftLower = landmarks[LEFT_EYE_LOWER];
  const rightInner = landmarks[RIGHT_EYE_INNER];
  const rightOuter = landmarks[RIGHT_EYE_OUTER];
  const rightUpper = landmarks[RIGHT_EYE_UPPER];
  const rightLower = landmarks[RIGHT_EYE_LOWER];
  const leftBrow = landmarks[LEFT_BROW_MID];
  const rightBrow = landmarks[RIGHT_BROW_MID];
  const leftInnerBrow = landmarks[LEFT_INNER_BROW];
  const rightInnerBrow = landmarks[RIGHT_INNER_BROW];
  const mouthLeft = landmarks[MOUTH_LEFT];
  const mouthRight = landmarks[MOUTH_RIGHT];
  const upperLip = landmarks[UPPER_LIP];
  const lowerLip = landmarks[LOWER_LIP];

  if (
    !leftOuter ||
    !leftInner ||
    !leftUpper ||
    !leftLower ||
    !rightInner ||
    !rightOuter ||
    !rightUpper ||
    !rightLower ||
    !leftBrow ||
    !rightBrow ||
    !leftInnerBrow ||
    !rightInnerBrow ||
    !mouthLeft ||
    !mouthRight ||
    !upperLip ||
    !lowerLip
  ) {
    return emptyFaceGeometry();
  }

  const interocular = distance(leftOuter, rightOuter);
  if (!Number.isFinite(interocular) || interocular < 1e-5) {
    return emptyFaceGeometry();
  }

  const eyeRatio = (eye: {
    outer: LandmarkPoint;
    inner: LandmarkPoint;
    upper: LandmarkPoint;
    lower: LandmarkPoint;
  }) => {
    const width = distance(eye.outer, eye.inner);
    const height = Math.abs(eye.upper.y - eye.lower.y);
    return width > 1e-5 ? height / width : 0;
  };

  const openness =
    (eyeRatio({
      outer: leftOuter,
      inner: leftInner,
      upper: leftUpper,
      lower: leftLower,
    }) +
      eyeRatio({
        outer: rightOuter,
        inner: rightInner,
        upper: rightUpper,
        lower: rightLower,
      })) /
    2;

  const browEye =
    ((distance(leftBrow, leftUpper) + distance(rightBrow, rightUpper)) / 2) /
    interocular;

  const innerBrowGap =
    distance(leftInnerBrow, rightInnerBrow) / Math.max(interocular, 1e-5);

  const lipCenterY = (upperLip.y + lowerLip.y) / 2;
  const cornerY = (mouthLeft.y + mouthRight.y) / 2;
  const cornerDrop = (cornerY - lipCenterY) / interocular;

  return {
    // Typical webcam eyelid ratio is ~0.2–0.4; scale to a useful 0..1 range.
    geoEyeOpen: clamp01(openness / 0.5),
    geoBrowRaise: clamp01(browEye / 0.9),
    // Inner brow distance is usually near one interocular unit. Invert so
    // "more furrowed" is the larger, tension-positive value.
    geoBrowFurrow: clamp01(1 - innerBrowGap),
    // Neutral corners sit near the lip centre; a frown pushes them below it.
    geoMouthDrop: clamp01(0.5 + cornerDrop),
  };
}
