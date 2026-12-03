/**
 * Low-latency pointer dynamics for 30 Hz webcam tracking rendered at 60–120 Hz.
 *
 * One Euro filtering removes landmark jitter but adds a small amount of lag.
 * This predictor estimates a smoothed screen-space velocity and leads the
 * filtered position by a few frames, capped so fast flicks never overshoot the
 * pointer. It is pure and unit-testable; `useHandTracker` applies it to the
 * palm cursor.
 */

export type PointerPrediction = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  leadX: number;
  leadY: number;
};

export type PointerPredictorOptions = {
  /** How far ahead to lead the pointer, in milliseconds. */
  leadMs?: number;
  /** Maximum lead distance in normalized screen units. */
  maxLead?: number;
  /** Velocity low-pass weight for new samples (0..1). */
  velocitySmoothing?: number;
  /** Ignore samples closer together than this to avoid divide-by-near-zero. */
  minSampleMs?: number;
  /** Speeds below this (screen units / second) get no lead (deadzone). */
  minSpeed?: number;
};

export type PointerPredictor = {
  update: (x: number, y: number, at: number) => PointerPrediction;
  reset: () => void;
};

const DEFAULTS = {
  leadMs: 34,
  maxLead: 0.075,
  velocitySmoothing: 0.42,
  minSampleMs: 4,
  minSpeed: 0.06,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function predictPointer(
  x: number,
  y: number,
  vx: number,
  vy: number,
  options: PointerPredictorOptions = {},
): PointerPrediction {
  const leadSeconds = (options.leadMs ?? DEFAULTS.leadMs) / 1000;
  const maxLead = options.maxLead ?? DEFAULTS.maxLead;
  const minSpeed = options.minSpeed ?? DEFAULTS.minSpeed;
  const speed = Math.hypot(vx, vy);
  const scale =
    speed <= minSpeed
      ? 0
      : Math.min(1, (speed - minSpeed) / Math.max(0.001, minSpeed * 3));
  const leadX = clamp(vx * leadSeconds * scale, -maxLead, maxLead);
  const leadY = clamp(vy * leadSeconds * scale, -maxLead, maxLead);
  return {
    x: x + leadX,
    y: y + leadY,
    vx,
    vy,
    leadX,
    leadY,
  };
}

export function createPointerPredictor(
  options: PointerPredictorOptions = {},
): PointerPredictor {
  const minSampleMs = options.minSampleMs ?? DEFAULTS.minSampleMs;
  const velocitySmoothing =
    options.velocitySmoothing ?? DEFAULTS.velocitySmoothing;

  let previousX = 0;
  let previousY = 0;
  let previousAt = 0;
  let velocityX = 0;
  let velocityY = 0;
  let hasPrevious = false;

  return {
    reset() {
      hasPrevious = false;
      previousAt = 0;
      velocityX = 0;
      velocityY = 0;
    },

    update(x: number, y: number, at: number): PointerPrediction {
      if (!hasPrevious) {
        hasPrevious = true;
        previousX = x;
        previousY = y;
        previousAt = at;
        return {
          x,
          y,
          vx: 0,
          vy: 0,
          leadX: 0,
          leadY: 0,
        };
      }

      const elapsed = at - previousAt;
      if (elapsed >= minSampleMs) {
        const instantX = (x - previousX) / (elapsed / 1000);
        const instantY = (y - previousY) / (elapsed / 1000);
        const valid =
          Number.isFinite(instantX) &&
          Number.isFinite(instantY) &&
          Math.hypot(instantX, instantY) < 40;
        if (valid) {
          velocityX += (instantX - velocityX) * velocitySmoothing;
          velocityY += (instantY - velocityY) * velocitySmoothing;
        }
        previousX = x;
        previousY = y;
        previousAt = at;
      }

      return predictPointer(x, y, velocityX, velocityY, options);
    },
  };
}
