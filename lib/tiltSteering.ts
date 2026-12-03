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
