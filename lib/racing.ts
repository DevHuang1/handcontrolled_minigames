/**
 * Shared rules and arcade physics for the 1v1 racing minigame.
 *
 * The track is an elliptical ring. Cars drive on a 2D plane (x, z), can steer,
 * accelerate and brake, and are kept inside the neon barriers. Race progress is
 * tracked by the unwrapped ellipse angle, so a full loop increments a lap.
 *
 * The host simulates both cars. Online guests send a RaceControl and render
 * interpolated RaceSnapshot data. Split-screen phones send the same controls
 * through the shared relay room.
 */

export type RaceColor = "w" | "b";

export type RaceControl = {
  steer: number;
  throttle: number;
  brake: boolean;
  /** performance.now() of the last update, used to ignore stale inputs. */
  at: number;
};

export type RaceCarState = {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Unwrapped track angle in radians. */
  angle: number;
  prevAngle: number;
  startAngle: number;
  laps: number;
  progress: number;
  finished: boolean;
  finishAt: number | null;
};

export type RaceCarSnapshot = {
  x: number;
  z: number;
  heading: number;
  speed: number;
  angle: number;
  laps: number;
  progress: number;
  finished: boolean;
  finishAt: number | null;
};

export type RaceSnapshot = {
  cars: Record<RaceColor, RaceCarSnapshot>;
  winner: RaceColor | null;
  countdownMs: number;
  raceKey: number;
  at: number;
};

export const RACE_LAPS = 3;
export const RACE_WIN_LAPS = RACE_LAPS;
export const RACE_MAX_SPEED = 25;
export const RACE_AI_MAX_SPEED = 23.2;
export const RACE_ACCEL = 16;
export const RACE_BRAKE = 30;
export const RACE_DRAG = 0.52;
export const RACE_STEER_RATE = 1.75;

export const RACE_TRACK_RX = 22;
export const RACE_TRACK_RZ = 13;
export const RACE_TRACK_HALF_WIDTH = 4.6;
export const RACE_CAR_HALF_WIDTH = 0.78;
export const RACE_WALL_LIMIT = RACE_TRACK_HALF_WIDTH - RACE_CAR_HALF_WIDTH;
export const RACE_START_ANGLE = -0.26;
export const RACE_COUNTDOWN_MS = 3200;
export const RACE_CAR_LENGTH = 2.3;
export const RACE_CAR_GAP = 1.35;

const TWO_PI = Math.PI * 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > Math.PI) angle -= TWO_PI;
  while (angle < -Math.PI) angle += TWO_PI;
  return angle;
}

/**
 * A compound, three-lobed circuit instead of a plain oval. The radius varies
 * smoothly with the track angle, adding long sweepers, tighter entries and a
 * couple of chicane-like direction changes while keeping a single non-crossing
 * loop for progress tracking.
 */
function trackRadiusScale(angle: number): number {
  return (
    1 +
    0.13 * Math.cos(angle * 3 + 0.6) +
    0.055 * Math.sin(angle * 2 - 0.4)
  );
}

function trackRadiusScaleDerivative(angle: number): number {
  return (
    -0.39 * Math.sin(angle * 3 + 0.6) +
    0.11 * Math.cos(angle * 2 - 0.4)
  );
}

export function raceOpponent(color: RaceColor): RaceColor {
  return color === "w" ? "b" : "w";
}

export function trackCenter(angle: number): { x: number; z: number } {
  const radius = trackRadiusScale(angle);
  return {
    x: Math.cos(angle) * RACE_TRACK_RX * radius,
    z: Math.sin(angle) * RACE_TRACK_RZ * radius,
  };
}

export function trackTangent(angle: number): { x: number; z: number } {
  const radius = trackRadiusScale(angle);
  const derivative = trackRadiusScaleDerivative(angle);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const x = RACE_TRACK_RX * (cosine * derivative - sine * radius);
  const z = RACE_TRACK_RZ * (sine * derivative + cosine * radius);
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

/** Approximate heading (radians) of the centerline tangent at an angle. */
function trackHeading(angle: number): number {
  const tangent = trackTangent(angle);
  return Math.atan2(tangent.x, tangent.z);
}

/** Signed heading change per track-angle unit, used for corner speed control. */
function trackCurvature(angle: number): number {
  const step = 0.06;
  return normalizeAngle(trackHeading(angle + step) - trackHeading(angle - step)) / (step * 2);
}


export function trackAngleAt(x: number, z: number): number {
  return Math.atan2(z / RACE_TRACK_RZ, x / RACE_TRACK_RX);
}

/** Distance from the ideal centerline at the car's current ellipse angle. */
export function trackOffset(x: number, z: number): number {
  const center = trackCenter(trackAngleAt(x, z));
  return Math.hypot(x - center.x, z - center.z);
}

export function createRaceCar(color: RaceColor): RaceCarState {
  const center = trackCenter(RACE_START_ANGLE);
  const tangent = trackTangent(RACE_START_ANGLE);
  const normal = { x: tangent.z, z: -tangent.x };
  const lateral = color === "w" ? RACE_CAR_GAP : -RACE_CAR_GAP;
  const x = center.x + normal.x * lateral;
  const z = center.z + normal.z * lateral;
  return {
    x,
    z,
    heading: Math.atan2(tangent.x, tangent.z),
    speed: 0,
    angle: RACE_START_ANGLE,
    prevAngle: trackAngleAt(x, z),
    startAngle: RACE_START_ANGLE,
    laps: 0,
    progress: 0,
    finished: false,
    finishAt: null,
  };
}

export function createRaceCars(): Record<RaceColor, RaceCarState> {
  return { w: createRaceCar("w"), b: createRaceCar("b") };
}

export function resetRaceCar(car: RaceCarState, color: RaceColor): void {
  const next = createRaceCar(color);
  Object.assign(car, next);
}

export function emptyRaceControl(at = 0): RaceControl {
  return { steer: 0, throttle: 0, brake: false, at };
}

export function sanitizeRaceControl(raw: unknown): RaceControl | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const steer = value.steer;
  const throttle = value.throttle;
  const at = value.at;
  if (
    typeof steer !== "number" ||
    typeof throttle !== "number" ||
    !Number.isFinite(steer) ||
    !Number.isFinite(throttle)
  ) {
    return null;
  }
  return {
    steer: clamp(steer, -1, 1),
    throttle: clamp(throttle, 0, 1),
    brake: value.brake === true,
    at: typeof at === "number" && Number.isFinite(at) ? at : 0,
  };
}

/** Zero a control if the phone/keyboard has not updated it recently. */
export function freshRaceControl(
  control: RaceControl | undefined,
  now: number,
  timeoutMs = 650,
): RaceControl {
  if (!control || now - control.at > timeoutMs) return emptyRaceControl(now);
  return control;
}

export function stepRaceCar(
  car: RaceCarState,
  control: RaceControl,
  dt: number,
  maxSpeed = RACE_MAX_SPEED,
): void {
  if (car.finished) return;
  const throttle = clamp(control.throttle, 0, 1);
  const steer = clamp(control.steer, -1, 1);

  car.speed += throttle * RACE_ACCEL * dt;
  if (control.brake) car.speed -= RACE_BRAKE * dt;
  car.speed -= car.speed * RACE_DRAG * dt;
  car.speed = clamp(car.speed, 0, maxSpeed);

  const grip = clamp(car.speed / 5.5, 0, 1);
  car.heading += steer * RACE_STEER_RATE * grip * dt;
  car.x += Math.sin(car.heading) * car.speed * dt;
  car.z += Math.cos(car.heading) * car.speed * dt;

  const rawAngle = trackAngleAt(car.x, car.z);
  const center = trackCenter(rawAngle);
  let dx = car.x - center.x;
  let dz = car.z - center.z;
  const offset = Math.hypot(dx, dz);
  if (offset > RACE_WALL_LIMIT) {
    const nx = offset > 1e-6 ? dx / offset : 1;
    const nz = offset > 1e-6 ? dz / offset : 0;
    car.x = center.x + nx * RACE_WALL_LIMIT;
    car.z = center.z + nz * RACE_WALL_LIMIT;
    const forwardX = Math.sin(car.heading);
    const forwardZ = Math.cos(car.heading);
    const outward = forwardX * nx + forwardZ * nz;
    if (outward > 0.03) {
      // Scrub speed on the hit, then align the car with the barrier tangent so
      // it slides along the wall instead of grinding to a stop every frame.
      car.speed *= outward > 0.35 ? 0.74 : 0.94;
      let tx = -nz;
      let tz = nx;
      if (forwardX * tx + forwardZ * tz < 0) {
        tx = -tx;
        tz = -tz;
      }
      car.heading = Math.atan2(tx, tz);
    }
    dx = car.x - center.x;
    dz = car.z - center.z;
  }

  car.prevAngle = rawAngle;
  let delta = rawAngle - car.angle;
  delta = normalizeAngle(delta);
  car.angle += delta;

  const completed = car.angle - car.startAngle;
  car.laps = Math.max(0, Math.floor(completed / TWO_PI));
  const fraction = completed / TWO_PI - Math.floor(completed / TWO_PI);
  car.progress = car.laps + clamp(fraction, 0, 0.9999);
  if (car.laps >= RACE_LAPS) {
    car.finished = true;
    car.finishAt = car.finishAt ?? performance.now();
  }
}

export function resolveCarCollision(
  a: RaceCarState,
  b: RaceCarState,
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distance = Math.hypot(dx, dz);
  const minimum = RACE_CAR_LENGTH * 1.05;
  if (distance >= minimum) return;
  const nx = distance > 1e-6 ? dx / distance : 1;
  const nz = distance > 1e-6 ? dz / distance : 0;
  const push = (minimum - distance) * 0.5;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  const average = (a.speed + b.speed) * 0.5;
  a.speed = Math.min(a.speed, average * 0.82);
  b.speed = Math.min(b.speed, average * 0.82);
}

export function aiRaceControl(
  car: RaceCarState,
  now: number,
  maxSpeed = RACE_AI_MAX_SPEED,
): RaceControl {
  const speed = Math.min(car.speed, maxSpeed);
  const lookAhead = 0.32 + speed * 0.018;
  const targetAngle = car.angle + lookAhead;
  const center = trackCenter(targetAngle);
  const tangent = trackTangent(targetAngle);
  const curvature = trackCurvature(targetAngle);
  const normal = { x: tangent.z, z: -tangent.x };
  // Aim slightly inside long corners, but stay on the road.
  const lineOffset = clamp(
    -Math.sign(curvature) * Math.abs(curvature) * 3.8,
    -RACE_TRACK_HALF_WIDTH * 0.32,
    RACE_TRACK_HALF_WIDTH * 0.32,
  );
  const targetX = center.x + normal.x * lineOffset;
  const targetZ = center.z + normal.z * lineOffset;
  const desired = Math.atan2(targetX - car.x, targetZ - car.z);
  const difference = normalizeAngle(desired - car.heading);

  // Slow for tight corners instead of ploughing straight through them.
  const lateralGrip = 10.5;
  const cornerSpeed = Math.sqrt(
    lateralGrip / Math.max(0.18, Math.abs(curvature)),
  );
  const targetSpeed = Math.min(maxSpeed, cornerSpeed + 3.2);
  const throttle = car.speed < targetSpeed ? 1 : 0.2;
  const brake =
    car.speed > targetSpeed + 2.6 ||
    (Math.abs(difference) > 0.42 && car.speed > targetSpeed * 0.72);

  return {
    steer: clamp(difference * 2.6, -1, 1),
    throttle,
    brake,
    at: now,
  };
}

export function raceWinner(
  cars: Record<RaceColor, RaceCarState>,
): RaceColor | null {
  const finished = (["w", "b"] as const)
    .filter((color) => cars[color].finished)
    .sort(
      (a, b) =>
        (cars[a].finishAt ?? Infinity) - (cars[b].finishAt ?? Infinity),
    );
  return finished[0] ?? null;
}

export function raceLeader(
  cars: Record<RaceColor, RaceCarState>,
): RaceColor {
  return cars.w.progress >= cars.b.progress ? "w" : "b";
}

export function carToSnapshot(car: RaceCarState): RaceCarSnapshot {
  return {
    x: car.x,
    z: car.z,
    heading: car.heading,
    speed: car.speed,
    angle: car.angle,
    laps: car.laps,
    progress: car.progress,
    finished: car.finished,
    finishAt: car.finishAt,
  };
}

export function carFromSnapshot(
  snapshot: RaceCarSnapshot,
  color: RaceColor,
): RaceCarState {
  const start = createRaceCar(color);
  return {
    ...start,
    x: snapshot.x,
    z: snapshot.z,
    heading: snapshot.heading,
    speed: snapshot.speed,
    angle: snapshot.angle,
    prevAngle: trackAngleAt(snapshot.x, snapshot.z),
    laps: snapshot.laps,
    progress: snapshot.progress,
    finished: snapshot.finished,
    finishAt: snapshot.finishAt,
  };
}

export function parseRaceSnapshot(raw: unknown): RaceSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const cars = value.cars as Record<string, unknown> | undefined;
  if (!cars) return null;
  const parseCar = (entry: unknown): RaceCarSnapshot | null => {
    if (!entry || typeof entry !== "object") return null;
    const car = entry as Record<string, unknown>;
    const fields = [
      "x",
      "z",
      "heading",
      "speed",
      "angle",
      "laps",
      "progress",
    ] as const;
    if (
      !fields.every(
        (field) =>
          typeof car[field] === "number" && Number.isFinite(car[field]),
      )
    ) {
      return null;
    }
    return {
      x: car.x as number,
      z: car.z as number,
      heading: car.heading as number,
      speed: car.speed as number,
      angle: car.angle as number,
      laps: Math.max(0, Math.floor(car.laps as number)),
      progress: car.progress as number,
      finished: car.finished === true,
      finishAt:
        typeof car.finishAt === "number" && Number.isFinite(car.finishAt)
          ? car.finishAt
          : null,
    };
  };
  const w = parseCar(cars.w);
  const b = parseCar(cars.b);
  if (!w || !b) return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  const countdownMs =
    typeof value.countdownMs === "number" &&
    Number.isFinite(value.countdownMs)
      ? Math.max(0, Math.round(value.countdownMs))
      : 0;
  const raceKey =
    typeof value.raceKey === "number" && Number.isFinite(value.raceKey)
      ? Math.floor(value.raceKey)
      : 0;
  const at =
    typeof value.at === "number" && Number.isFinite(value.at)
      ? value.at
      : 0;
  return { cars: { w, b }, winner, countdownMs, raceKey, at };
}
