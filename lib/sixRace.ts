import {
  RACE_CAR_LIST,
  resolveRaceCar,
  type RaceCarId,
  type RaceCarSpec,
} from "./racingCars";
import {
  DEFAULT_RACE_TRACK,
  RACE_MAX_SPEED,
  RACE_START_ANGLE,
  RACE_TRACKS,
  createRaceCar,
  resolveCarCollision,
  stepRaceCar,
  trackAngleAt,
  trackCenter,
  trackTangent,
  type RaceCarState,
  type RaceControl,
  type RaceTrackId,
} from "./racing";

export const SIX_RACE_PLAYER_COUNT = 6;

export const SIX_RACE_PALETTE = [
  "#22d3ee",
  "#fb7185",
  "#facc15",
  "#a3e635",
  "#c084fc",
  "#fb923c",
] as const;

export const SIX_RACE_CAR_IDS: RaceCarId[] = RACE_CAR_LIST.slice(
  0,
  SIX_RACE_PLAYER_COUNT,
).map((car) => car.id);

export type SixRaceEntrant = {
  seat: number;
  carId: RaceCarId;
  spec: RaceCarSpec;
  car: RaceCarState;
  colorHex: string;
};

function seatGridPosition(
  seat: number,
  trackId: RaceTrackId,
): { x: number; z: number; angle: number; heading: number } {
  const startAngle = RACE_TRACKS[trackId]?.startAngle ?? RACE_START_ANGLE;
  const center = trackCenter(startAngle, trackId);
  const tangent = trackTangent(startAngle, trackId);
  const nx = tangent.z;
  const nz = -tangent.x;
  const row = Math.floor(seat / 2);
  const lateral = (seat % 2 === 0 ? -1 : 1) * Math.min(7.5, RACE_TRACKS[trackId].wallLimit * 0.55);
  const back = row * 5.6;
  const x = center.x + nx * lateral - tangent.x * back;
  const z = center.z + nz * lateral - tangent.z * back;
  const angle = trackAngleAt(x, z, trackId);
  const gridTangent = trackTangent(angle, trackId);
  return {
    x,
    z,
    angle,
    heading: Math.atan2(gridTangent.x, gridTangent.z),
  };
}

export function createSixRaceEntrants(
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  carIds: readonly RaceCarId[] = SIX_RACE_CAR_IDS,
): SixRaceEntrant[] {
  return Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) => {
    const spec = resolveRaceCar(
      carIds[seat % Math.max(1, carIds.length)],
      SIX_RACE_CAR_IDS[seat],
    );
    const car = createRaceCar("w", trackId);
    const grid = seatGridPosition(seat, trackId);
    car.x = grid.x;
    car.z = grid.z;
    car.heading = grid.heading;
    car.angle = grid.angle;
    car.prevAngle = grid.angle;
    car.startAngle = grid.angle;
    car.laps = 0;
    car.progress = 0;
    car.finished = false;
    car.finishAt = null;
    return {
      seat,
      carId: spec.id,
      spec,
      car,
      colorHex: SIX_RACE_PALETTE[seat] ?? "#f8fafc",
    };
  });
}

/** Advances all six local cars and resolves every pairwise car collision. */
export function stepSixRace(
  entrants: readonly SixRaceEntrant[],
  controls: Record<number, RaceControl>,
  dt: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  targetLaps = 10,
): void {
  for (const entrant of entrants) {
    const control = controls[entrant.seat];
    if (!control) continue;
    stepRaceCar(
      entrant.car,
      control,
      dt,
      RACE_MAX_SPEED * entrant.spec.speedMul,
      trackId,
      {
        accelMul: entrant.spec.accelMul,
        steerMul: entrant.spec.steerMul,
      },
      targetLaps,
    );
  }

  for (let i = 0; i < entrants.length; i += 1) {
    for (let j = i + 1; j < entrants.length; j += 1) {
      resolveCarCollision(entrants[i].car, entrants[j].car);
    }
  }
}

export function sixRaceWinner(
  entrants: readonly SixRaceEntrant[],
): SixRaceEntrant | null {
  const finished = entrants
    .filter((entrant) => entrant.car.finished)
    .sort(
      (a, b) =>
        (a.car.finishAt ?? Infinity) - (b.car.finishAt ?? Infinity),
    );
  return finished[0] ?? null;
}

export function sixRaceOrder(
  entrants: readonly SixRaceEntrant[],
): SixRaceEntrant[] {
  return [...entrants].sort((a, b) => {
    if (a.car.finished !== b.car.finished) return a.car.finished ? -1 : 1;
    return b.car.progress - a.car.progress;
  });
}
