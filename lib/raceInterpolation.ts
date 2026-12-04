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

function hermite(
  p0: number,
  p1: number,
  m0: number,
  m1: number,
  t: number,
): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p0 +
    (t3 - 2 * t2 + t) * m0 +
    (-2 * t3 + 3 * t2) * p1 +
    (t3 - t2) * m1
  );
}

function nearestAngle(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta;
}

/**
 * Catmull-Rom through four positions. It is C1 continuous at packet
 * boundaries, so the car keeps a smooth tangent instead of changing direction
 * as each linear segment starts. Falls back to linear when either neighbour is
 * missing (first/last packets or a short buffer).
 */
function interpolateCar(
  previous: RaceCarSnapshot | null,
  from: RaceCarSnapshot,
  to: RaceCarSnapshot,
  next: RaceCarSnapshot | null,
  t: number,
  extrapolateSeconds = 0,
): RaceCarSnapshot {
  const nearest = t < 0.5 ? from : to;
  let x: number;
  let z: number;
  let heading: number;

  if (previous && next) {
    const p0x = previous.x;
    const p0z = previous.z;
    const p1x = from.x;
    const p1z = from.z;
    const p2x = to.x;
    const p2z = to.z;
    const p3x = next.x;
    const p3z = next.z;

    const m0x = (p2x - p0x) * 0.5;
    const m0z = (p2z - p0z) * 0.5;
    const m1x = (p3x - p1x) * 0.5;
    const m1z = (p3z - p1z) * 0.5;

    x = hermite(p1x, p2x, m0x, m1x, t);
    z = hermite(p1z, p2z, m0z, m1z, t);

    const a0 = nearestAngle(from.heading, previous.heading);
    const a1 = from.heading;
    const a2 = nearestAngle(from.heading, to.heading);
    const a3 = nearestAngle(from.heading, next.heading);
    heading = hermite(
      a1,
      a2,
      (a2 - a0) * 0.5,
      (a3 - a1) * 0.5,
      t,
    );
  } else {
    x = lerp(from.x, to.x, t);
    z = lerp(from.z, to.z, t);
    heading = lerpAngle(from.heading, to.heading, t);
  }

  const speed = lerp(from.speed, to.speed, t);
  return {
    x: x + Math.sin(heading) * speed * extrapolateSeconds,
    z: z + Math.cos(heading) * speed * extrapolateSeconds,
    heading,
    speed,
    nitro: lerp(from.nitro ?? 0, to.nitro ?? 0, t),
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
 *
 * `timeline: "host"` samples on the host's `snapshot.at` timestamps instead of
 * local arrival times. Arrival jitter then no longer distorts the interpolation
 * curve: bursts of packets can still append to the buffer, but positions are
 * sampled on the clean host clock.
 */
export function interpolateRaceSnapshotFrames(
  frames: readonly RaceSnapshotFrame[],
  renderAt: number,
  options: {
    extrapolateMs?: number;
    timeline?: "arrival" | "host";
  } = {},
): RaceCarPair | null {
  if (frames.length === 0) return null;

  const timeline = options.timeline ?? "arrival";
  const timeOf = (frame: RaceSnapshotFrame) =>
    timeline === "host" ? frame.snapshot.at : frame.receivedAt;

  let fromIndex = 0;
  for (let i = 0; i < frames.length; i += 1) {
    if (timeOf(frames[i]) <= renderAt) fromIndex = i;
    else break;
  }

  const from = frames[fromIndex];
  const to = frames[fromIndex + 1] ?? null;
  const previous = frames[fromIndex - 1]?.snapshot.cars ?? null;
  const afterNext = frames[fromIndex + 2]?.snapshot.cars ?? null;
  const fromTime = timeOf(from);
  const toTime = to ? timeOf(to) : 0;
  const span = to ? Math.max(1, toTime - fromTime) : 0;
  const t = to ? clamp01((renderAt - fromTime) / span) : 1;
  const target = to?.snapshot.cars ?? from.snapshot.cars;
  const aheadSeconds =
    to || from.snapshot.cars.w.finished || from.snapshot.cars.b.finished
      ? 0
      : Math.max(
          0,
          Math.min(
            (options.extrapolateMs ?? 0) / 1000,
            (renderAt - fromTime) / 1000,
          ),
        );

  return {
    w: interpolateCar(
      previous?.w ?? null,
      from.snapshot.cars.w,
      target.w,
      afterNext?.w ?? null,
      t,
      aheadSeconds,
    ),
    b: interpolateCar(
      previous?.b ?? null,
      from.snapshot.cars.b,
      target.b,
      afterNext?.b ?? null,
      t,
      aheadSeconds,
    ),
  };
}
