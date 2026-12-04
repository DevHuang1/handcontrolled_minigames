import {
  isRaceBgmTrackId,
  type RaceBgmTrackId,
} from "./audio";
import {
  RACE_CAR_LIST,
  isRaceCarId,
  resolveRaceCar,
  type RaceCarId,
  type RaceCarSpec,
} from "./racingCars";
import {
  DEFAULT_RACE_ENV,
  isRaceEnvId,
  type RaceEnvId,
} from "./racingEnvironments";
import {
  DEFAULT_RACE_TRACK,
  RACE_MAX_SPEED,
  RACE_START_ANGLE,
  RACE_TRACKS,
  createRaceCar,
  isRaceTrackId,
  stepRaceCar,
  trackAngleAt,
  trackCenter,
  trackTangent,
  type RaceCarSnapshot,
  type RaceCarState,
  type RaceControl,
  type RaceNitroPickupSnapshot,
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
  const lateral =
    (seat % 2 === 0 ? -1 : 1) *
    Math.min(7.5, RACE_TRACKS[trackId].wallLimit * 0.55);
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

/** Advances all six local cars; cars pass through each other without colliding. */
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

export type SixRaceSnapshot = {
  cars: RaceCarSnapshot[];
  carIds: RaceCarId[];
  names?: string[];
  winnerSeat: number | null;
  countdownMs: number;
  raceKey: number;
  at: number;
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  bgmId?: RaceBgmTrackId;
  nitroPickups?: RaceNitroPickupSnapshot[];
};

export function parseSixRaceSnapshot(raw: unknown): SixRaceSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.cars) || value.cars.length !== SIX_RACE_PLAYER_COUNT) {
    return null;
  }
  const cars: RaceCarSnapshot[] = [];
  for (const entry of value.cars) {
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
    cars.push({
      x: car.x as number,
      z: car.z as number,
      heading: car.heading as number,
      speed: car.speed as number,
      nitro:
        typeof car.nitro === "number" && Number.isFinite(car.nitro)
          ? Math.max(0, Math.min(100, car.nitro))
          : undefined,
      angle: car.angle as number,
      laps: Math.max(0, Math.floor(car.laps as number)),
      progress: car.progress as number,
      finished: car.finished === true,
      finishAt:
        typeof car.finishAt === "number" && Number.isFinite(car.finishAt)
          ? car.finishAt
          : null,
    });
  }

  const rawCarIds = Array.isArray(value.carIds) ? value.carIds : [];
  const carIds: RaceCarId[] = Array.from(
    { length: SIX_RACE_PLAYER_COUNT },
    (_, i) => (isRaceCarId(rawCarIds[i]) ? rawCarIds[i] : SIX_RACE_CAR_IDS[i]),
  );

  const names = Array.isArray(value.names)
    ? value.names
        .slice(0, SIX_RACE_PLAYER_COUNT)
        .map((n, i) =>
          typeof n === "string" && n.trim() ? n.trim().slice(0, 24) : `Player ${i + 1}`,
        )
    : undefined;

  const winnerSeatRaw = value.winnerSeat;
  const winnerSeat =
    typeof winnerSeatRaw === "number" &&
    Number.isInteger(winnerSeatRaw) &&
    winnerSeatRaw >= 0 &&
    winnerSeatRaw < SIX_RACE_PLAYER_COUNT
      ? winnerSeatRaw
      : null;

  const countdownMs =
    typeof value.countdownMs === "number" && Number.isFinite(value.countdownMs)
      ? Math.max(0, Math.round(value.countdownMs))
      : 0;
  const raceKey =
    typeof value.raceKey === "number" && Number.isFinite(value.raceKey)
      ? Math.floor(value.raceKey)
      : 0;
  const at =
    typeof value.at === "number" && Number.isFinite(value.at) ? value.at : 0;
  const targetLaps =
    typeof value.targetLaps === "number" && Number.isFinite(value.targetLaps)
      ? Math.max(1, Math.min(50, Math.round(value.targetLaps)))
      : 10;

  const nitroPickups: RaceNitroPickupSnapshot[] | undefined = Array.isArray(
    value.nitroPickups,
  )
    ? value.nitroPickups
        .flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const pickup = entry as Record<string, unknown>;
          const id = Number(pickup.id);
          if (!Number.isFinite(id)) return [];
          return [{ id: Math.max(0, Math.floor(id)), active: pickup.active === true }];
        })
        .slice(0, 64)
    : undefined;

  return {
    cars,
    carIds,
    names,
    winnerSeat,
    countdownMs,
    raceKey,
    at,
    trackId: isRaceTrackId(value.trackId) ? value.trackId : DEFAULT_RACE_TRACK,
    envId: isRaceEnvId(value.envId) ? value.envId : DEFAULT_RACE_ENV,
    targetLaps,
    bgmId: isRaceBgmTrackId(value.bgmId) ? value.bgmId : undefined,
    nitroPickups,
  };
}
