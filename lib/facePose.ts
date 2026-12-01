/**
 * Lightweight head-pose estimates from MediaPipe Face Landmarker points.
 *
 * Blendshape scores are only trustworthy when the face is roughly frontal:
 * a strong yaw squashes the far-side mouth/eyebrow channels, and a roll makes
 * the left/right averages mix different parts of the expression. The previous
 * heuristic compared the nose to the bounding-box centre, which varies with
 * face shape and box padding. Using the eye line and interocular distance is
 * scale-independent and much less sensitive to the detector's box.
 *
 * Pure and unit-testable; no MediaPipe types leak into this module.
 */

import type { FacePoint } from "./faceExplain";

/** MediaPipe Face Mesh landmark indices used by the estimate. */
const LEFT_EYE_OUTER = 33;
const RIGHT_EYE_OUTER = 263;
const NOSE_TIP = 1;

/** Frames outside these limits are treated as "no usable face reading". */
export const FACE_POSE_LIMITS = {
  /** Nose offset from the eye midpoint, in interocular distances. */
  maxYawRatio: 0.4,
  /** Head tilt around the camera axis. */
  maxRollRadians: 0.35,
  /** Below this the face is too small / too far for stable blendshapes. */
  minInterocular: 0.03,
} as const;

export type FacePose = {
  /** Signed nose offset from the eye midpoint (interocular units). */
  yaw: number;
  /** Signed eye-line angle in radians. */
  roll: number;
  /** Eye-corner distance in normalized frame units. */
  interocular: number;
  /** False when yaw/roll/size make blendshapes unreliable. */
  usable: boolean;
};

/**
 * Estimate yaw and roll from a full landmark array. Returns null when the
 * required points are missing, so callers can fall back safely.
 */
export function assessFacePose(landmarks: FacePoint[]): FacePose | null {
  const leftEye = landmarks[LEFT_EYE_OUTER];
  const rightEye = landmarks[RIGHT_EYE_OUTER];
  const nose = landmarks[NOSE_TIP];
  if (!leftEye || !rightEye || !nose) return null;

  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  const interocular = Math.hypot(dx, dy);
  if (!Number.isFinite(interocular) || interocular <= 1e-6) return null;

  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const yaw = (nose.x - eyeMidX) / interocular;
  const roll = Math.atan2(dy, dx);

  const usable =
    Math.abs(yaw) <= FACE_POSE_LIMITS.maxYawRatio &&
    Math.abs(roll) <= FACE_POSE_LIMITS.maxRollRadians &&
    interocular >= FACE_POSE_LIMITS.minInterocular;

  return { yaw, roll, interocular, usable };
}
