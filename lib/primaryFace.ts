/**
 * Chooses which face drives emotion detection when more than one is visible.
 *
 * MediaPipe can return several faces, and the player is not necessarily the
 * one the model lists first. The selector scores candidates by continuity with
 * the last primary face, apparent size (closer usually means the person at the
 * board) and distance from the centre of the frame. A stickiness bonus keeps
 * the current player unless a challenger is clearly better, so a second person
 * walking past does not flip the emotion reading or reset its calibration.
 *
 * Pure and synchronous; unit-testable without React or a webcam.
 */

import type { FaceBox, FacePoint } from "./faceExplain";

export type FaceCandidate = {
  /** Full face mesh in normalized video coordinates. */
  landmarks: FacePoint[];
  box: FaceBox;
};

export type PrimaryFacePick = {
  /** Index into the candidates array, or -1 when no usable face remains. */
  index: number;
  /** True when the primary face changed or was lost, so calibration resets. */
  changed: boolean;
  faceCount: number;
};

/** Below this, the previous face is treated as gone rather than the same one. */
const MIN_CONTINUITY = 0.15;
/** Head start the current player gets over a challenger. */
const STICKINESS_BONUS = 0.15;
/** Distance from centre (normalized) at which the centring score hits zero. */
const CENTER_RADIUS = 0.5;
/** How far a face may move between frames and still count as the same person. */
const PROXIMITY_RADIUS = 0.2;
const CONTINUITY_WEIGHT = 0.5;
const AREA_WEIGHT = 0.3;
const CENTER_WEIGHT = 0.2;

function boxCenter(box: FaceBox): FacePoint {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function intersectionOverUnion(a: FaceBox, b: FaceBox): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection =
    Math.max(0, right - left) * Math.max(0, bottom - top);
  if (intersection === 0) return 0;
  const union =
    a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * IoU is brittle when the player moves quickly, so fall back to centroid
 * proximity. Together they follow a moving face without identity data.
 */
function continuity(previous: FaceBox, current: FaceBox): number {
  const overlap = intersectionOverUnion(previous, current);
  const before = boxCenter(previous);
  const after = boxCenter(current);
  const distance = Math.hypot(before.x - after.x, before.y - after.y);
  const proximity = Math.max(0, 1 - distance / PROXIMITY_RADIUS);
  return Math.max(overlap, proximity);
}

/** Tight bounding box around a set of normalized landmarks. */
export function boxFromLandmarks(landmarks: FacePoint[]): FaceBox {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const point of landmarks) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function createPrimaryFaceSelector() {
  let previousBox: FaceBox | null = null;

  return {
    /** Forget the tracked face, e.g. when a new camera stream starts. */
    reset() {
      previousBox = null;
    },

    select(faces: FaceCandidate[]): PrimaryFacePick {
      if (faces.length === 0) {
        previousBox = null;
        return { index: -1, changed: false, faceCount: 0 };
      }

      if (faces.length === 1) {
        const previous = previousBox;
        const current = faces[0].box;
        const changed =
          previous !== null && continuity(previous, current) < MIN_CONTINUITY;
        previousBox = current;
        return { index: 0, changed, faceCount: 1 };
      }

      const maxArea = Math.max(
        ...faces.map((face) => face.box.width * face.box.height),
        Number.EPSILON,
      );

      const scored = faces.map((face) => {
        const area = face.box.width * face.box.height;
        const center = boxCenter(face.box);
        const centerDistance = Math.hypot(center.x - 0.5, center.y - 0.5);
        const centerScore = Math.max(0, 1 - centerDistance / CENTER_RADIUS);
        const continuityScore = previousBox
          ? continuity(previousBox, face.box)
          : 0;
        return {
          continuity: continuityScore,
          score:
            AREA_WEIGHT * (area / maxArea) +
            CENTER_WEIGHT * centerScore +
            CONTINUITY_WEIGHT * continuityScore,
        };
      });

      let incumbent = -1;
      let bestContinuity = 0;
      for (let index = 0; index < scored.length; index += 1) {
        if (scored[index].continuity > bestContinuity) {
          bestContinuity = scored[index].continuity;
          incumbent = index;
        }
      }

      const hasIncumbent =
        previousBox !== null && bestContinuity >= MIN_CONTINUITY;

      let selected = 0;
      let bestScore = -Infinity;
      for (let index = 0; index < scored.length; index += 1) {
        const bonus =
          hasIncumbent && index === incumbent ? STICKINESS_BONUS : 0;
        const total = scored[index].score + bonus;
        if (total > bestScore) {
          bestScore = total;
          selected = index;
        }
      }

      // A switch means the new person should not inherit the old resting
      // baseline, hence `changed` drives a tracker reset.
      const changed = previousBox !== null && selected !== incumbent;
      previousBox = faces[selected].box;
      return { index: selected, changed, faceCount: faces.length };
    },
  };
}
