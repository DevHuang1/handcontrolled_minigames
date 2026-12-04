import type { RaceCarSnapshot, RaceSnapshot } from "./racing";

export type RaceSnapshotFrame = {
  snapshot: RaceSnapshot;
  /** Local performance.now() when this snapshot arrived. */
  receivedAt: number;
};

export type RaceCarPair = {
  w: RaceCarSnapshot;
  b: RaceCarSnapshot;
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function lerpAngle(from: number, to: number, t: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

function interpolateCar(
  from: RaceCarSnapshot,
  to: RaceCarSnapshot,
  t: number,
  extrapolateSeconds = 0,
): RaceCarSnapshot {
  const nearest = t < 0.5 ? from : to;
  const x = lerp(from.x, to.x, t);
  const z = lerp(from.z, to.z, t);
  const heading = lerpAngle(from.heading, to.heading, t);
  const speed = lerp(from.speed, to.speed, t);
  return {
    x: x + Math.sin(heading) * speed * extrapolateSeconds,
    z: z + Math.cos(heading) * speed * extrapolateSeconds,
    heading,
    speed,
    angle: lerp(from.angle, to.angle, t),
    laps: nearest.laps,
    progress: lerp(from.progress, to.progress, t),
    finished: nearest.finished,
    finishAt: nearest.finishAt,
  };
}

/**
 * Samples the two snapshots that bracket `renderAt` and interpolates between
 * them. When the newest snapshot is already behind `renderAt` (a network or
 * render stall), the last known speed/heading is extrapolated for a short
 * time instead of freezing and then jumping when the next packet arrives.
 */
export function interpolateRaceSnapshotFrames(
  frames: readonly RaceSnapshotFrame[],
  renderAt: number,
  options: { extrapolateMs?: number } = {},
): RaceCarPair | null {
  if (frames.length === 0) return null;

  let fromIndex = 0;
  for (let i = 0; i < frames.length; i += 1) {
    if (frames[i].receivedAt <= renderAt) fromIndex = i;
    else break;
  }

  const from = frames[fromIndex];
  const to = frames[fromIndex + 1] ?? null;
  const span = to ? Math.max(1, to.receivedAt - from.receivedAt) : 0;
  const t = to ? clamp01((renderAt - from.receivedAt) / span) : 1;
  const target = to?.snapshot.cars ?? from.snapshot.cars;
  const aheadSeconds =
    to || from.snapshot.cars.w.finished || from.snapshot.cars.b.finished
      ? 0
      : Math.max(
          0,
          Math.min(
            (options.extrapolateMs ?? 0) / 1000,
            (renderAt - from.receivedAt) / 1000,
          ),
        );

  return {
    w: interpolateCar(
      from.snapshot.cars.w,
      target.w,
      t,
      aheadSeconds,
    ),
    b: interpolateCar(
      from.snapshot.cars.b,
      target.b,
      t,
      aheadSeconds,
    ),
  };
}
