/**
 * Chooses which hand drives the 3D cursor when both hands are visible.
 *
 * MediaPipe can return several hands, and the one it lists first is not
 * necessarily the hand that was controlling the cursor a moment ago. Switching
 * mid-gesture moves the cursor, cancels dwell and can grab or drop the wrong
 * piece. The selector scores hands by continuity with the last primary hand,
 * apparent size (closer usually means the player's hand) and distance from the
 * centre of the frame. A stickiness bonus keeps the current hand unless the
 * other one is clearly a better candidate.
 *
 * Pure and synchronous; unit-testable without React or a webcam.
 */

import type { FacePoint } from "./faceExplain";

export type HandCandidate = {
  /** Palm centre in normalized video coordinates. */
  center: FacePoint;
  /** Wrist-to-middle-MCP distance; a stable proxy for hand size/distance. */
  span: number;
};

export type PrimaryHandPick = {
  /** Index into the candidates array, or -1 when no hand remains. */
  index: number;
  /** True when the primary hand changed or was lost, so filters reset. */
  changed: boolean;
  handCount: number;
};

/** Wrist plus the four finger MCPs: a stable palm centre across gestures. */
const PALM_INDICES = [0, 5, 9, 13, 17] as const;
const MIN_CONTINUITY = 0.15;
/**
 * Head start the current hand gets over a challenger. Larger than the face
 * value because palm span varies much more between near and far hands, so a
 * hand that simply looks bigger should not take over.
 */
const STICKINESS_BONUS = 0.25;
const CENTER_RADIUS = 0.6;
const PROXIMITY_RADIUS = 0.22;
const CONTINUITY_WEIGHT = 0.5;
const SIZE_WEIGHT = 0.3;
const CENTER_WEIGHT = 0.2;

export function palmCenter(
  landmarks: ReadonlyArray<{ x: number; y: number }>,
): FacePoint {
  let x = 0;
  let y = 0;
  for (const index of PALM_INDICES) {
    x += landmarks[index].x;
    y += landmarks[index].y;
  }
  return { x: x / PALM_INDICES.length, y: y / PALM_INDICES.length };
}

export function palmSpan(
  landmarks: ReadonlyArray<{ x: number; y: number }>,
): number {
  return Math.hypot(
    landmarks[0].x - landmarks[9].x,
    landmarks[0].y - landmarks[9].y,
  );
}

function proximity(previous: FacePoint, current: FacePoint): number {
  const distance = Math.hypot(previous.x - current.x, previous.y - current.y);
  return Math.max(0, 1 - distance / PROXIMITY_RADIUS);
}

export function createPrimaryHandSelector() {
  let previousCenter: FacePoint | null = null;

  return {
    /** Forget the tracked hand, e.g. when a new camera stream starts. */
    reset() {
      previousCenter = null;
    },

    select(hands: HandCandidate[]): PrimaryHandPick {
      if (hands.length === 0) {
        previousCenter = null;
        return { index: -1, changed: false, handCount: 0 };
      }

      if (hands.length === 1) {
        const previous = previousCenter;
        const changed =
          previous !== null &&
          proximity(previous, hands[0].center) < MIN_CONTINUITY;
        previousCenter = hands[0].center;
        return { index: 0, changed, handCount: 1 };
      }

      const maxSpan = Math.max(
        ...hands.map((hand) => hand.span),
        Number.EPSILON,
      );

      const scored = hands.map((hand) => {
        const continuityScore = previousCenter
          ? proximity(previousCenter, hand.center)
          : 0;
        const centerDistance = Math.hypot(
          hand.center.x - 0.5,
          hand.center.y - 0.5,
        );
        const centerScore = Math.max(0, 1 - centerDistance / CENTER_RADIUS);
        return {
          continuity: continuityScore,
          score:
            CONTINUITY_WEIGHT * continuityScore +
            SIZE_WEIGHT * (hand.span / maxSpan) +
            CENTER_WEIGHT * centerScore,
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
        previousCenter !== null && bestContinuity >= MIN_CONTINUITY;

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

      const changed = previousCenter !== null && selected !== incumbent;
      previousCenter = hands[selected].center;
      return { index: selected, changed, handCount: hands.length };
    },
  };
}
