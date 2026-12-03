export type TiltAxis = "beta" | "gamma";

/**
 * DeviceOrientation reports beta/gamma in the handset's native axes. In
 * portrait, left-right roll is gamma; once the phone is held sideways for a
 * wheel, the usable steering axis becomes beta.
 */
export function tiltAxisForOrientation(orientationAngle: number): TiltAxis {
  return Math.abs(((orientationAngle % 180) + 180) % 180) === 90
    ? "beta"
    : "gamma";
}

/**
 * Expected sign multiplier for the active auto axis across 0/90/180/270°
 * screen orientations so clockwise / right-tilting always maps to +steer.
 */
export function tiltSignForOrientation(orientationAngle: number): 1 | -1 {
  const normalized = ((Math.round(orientationAngle / 90) * 90) % 360 + 360) % 360;
  return normalized === 180 || normalized === 270 ? -1 : 1;
}

export function normalizeTiltDelta(delta: number): number {
  let value = delta;
  while (value > 180) value -= 360;
  while (value < -180) value += 360;
  return value;
}

/**
 * Map a relative device tilt to [-1, 1]. Positive steer turns the car right.
 * `invert` lets a player flip the axis without recalibrating.
 */
export function tiltToSteer(
  raw: number,
  neutral: number,
  options: { sensitivity?: number; invert?: boolean } = {},
): number {
  if (!Number.isFinite(raw) || !Number.isFinite(neutral)) return 0;
  const sensitivity = Math.max(8, options.sensitivity ?? 30);
  const delta = normalizeTiltDelta(raw - neutral);
  const steer = (options.invert ? -delta : delta) / sensitivity;
  return Math.max(-1, Math.min(1, steer));
}
