import { describe, expect, it } from "vitest";
import {
  RACE_AI_MAX_SPEED,
  RACE_MAX_SPEED,
  RACE_START_ANGLE,
  RACE_TRACK_HALF_WIDTH,
  RACE_TRACK_RX,
  RACE_TRACK_RZ,
  RACE_WALL_LIMIT,
  aiRaceControl,
  carFromSnapshot,
  carToSnapshot,
  createRaceCar,
  createRaceCars,
  parseRaceSnapshot,
  raceWinner,
  resolveCarCollision,
  sanitizeRaceControl,
  stepRaceCar,
  trackAngleAt,
  trackCenter,
  trackOffset,
  trackTangent,
} from "./racing";

describe("racing rules", () => {
  it("starts the two cars side by side on the grid", () => {
    const cars = createRaceCars();
    expect(cars.w.speed).toBe(0);
    expect(cars.b.speed).toBe(0);
    expect(cars.w.laps).toBe(0);
    expect(cars.b.laps).toBe(0);
    const separation = Math.hypot(cars.w.x - cars.b.x, cars.w.z - cars.b.z);
    expect(separation).toBeGreaterThan(2.5);
    expect(trackOffset(cars.w.x, cars.w.z)).toBeLessThan(
      RACE_TRACK_HALF_WIDTH,
    );
    expect(trackOffset(cars.b.x, cars.b.z)).toBeLessThan(
      RACE_TRACK_HALF_WIDTH,
    );
  });

  it("accelerates, steers and stays inside the barriers", () => {
    const car = createRaceCar("w");
    const control = { steer: 0, throttle: 1, brake: false, at: 0 };
    for (let i = 0; i < 240; i += 1) {
      stepRaceCar(car, control, 1 / 120);
    }
    expect(car.speed).toBeGreaterThan(8);
    expect(car.speed).toBeLessThanOrEqual(RACE_MAX_SPEED);
    expect(car.progress).toBeGreaterThan(0);
    expect(trackOffset(car.x, car.z)).toBeLessThanOrEqual(
      RACE_WALL_LIMIT + 0.01,
    );
  });

  it("counts a completed lap when crossing the start line", () => {
    const car = createRaceCar("w");
    const nearEnd = RACE_START_ANGLE + Math.PI * 2 - 0.02;
    const center = trackCenter(nearEnd);
    const tangent = trackTangent(nearEnd);
    car.x = center.x;
    car.z = center.z;
    car.heading = Math.atan2(tangent.x, tangent.z);
    car.angle = nearEnd;
    car.prevAngle = trackAngleAt(car.x, car.z);
    car.startAngle = RACE_START_ANGLE;
    car.speed = 18;

    for (let i = 0; i < 30; i += 1) {
      stepRaceCar(car, { steer: 0, throttle: 1, brake: false, at: 0 }, 1 / 120);
    }
    expect(car.laps).toBeGreaterThanOrEqual(1);
    expect(car.finished).toBe(false);
  });

  it("pushes a car back onto the track after a wall hit", () => {
    const car = createRaceCar("w");
    car.x = 40;
    car.z = 0;
    car.heading = Math.PI / 2;
    car.speed = 20;
    stepRaceCar(car, { steer: 0, throttle: 1, brake: false, at: 0 }, 1 / 60);
    expect(trackOffset(car.x, car.z)).toBeLessThanOrEqual(
      RACE_WALL_LIMIT + 0.05,
    );
    expect(car.speed).toBeLessThan(20);
  });

  it("separates overlapping cars", () => {
    const cars = createRaceCars();
    cars.b.x = cars.w.x + 0.4;
    cars.b.z = cars.w.z;
    resolveCarCollision(cars.w, cars.b);
    expect(Math.hypot(cars.w.x - cars.b.x, cars.w.z - cars.b.z)).toBeGreaterThan(
      1.5,
    );
  });

  it("steers the AI toward the track ahead", () => {
    const car = createRaceCar("w");
    car.heading += 0.8;
    const control = aiRaceControl(car, 1000);
    expect(control.throttle).toBeGreaterThan(0.4);
    expect(control.steer).toBeLessThan(0);
    expect(control.at).toBe(1000);
  });

  it("builds a compound, varying-radius circuit", () => {
    const scaleAt = (angle: number) => {
      const center = trackCenter(angle);
      return Math.hypot(center.x / RACE_TRACK_RX, center.z / RACE_TRACK_RZ);
    };
    expect(scaleAt(0)).toBeGreaterThan(1.02);
    expect(Math.abs(scaleAt(Math.PI / 3) - scaleAt(0))).toBeGreaterThan(0.02);
    expect(Math.hypot(trackTangent(0).x, trackTangent(0).z)).toBeCloseTo(1, 5);
  });

  it("lets the AI complete a three-lap race", () => {
    const car = createRaceCar("b");
    for (let i = 0; i < 120 * 45 && !car.finished; i += 1) {
      stepRaceCar(
        car,
        aiRaceControl(car, i * (1000 / 120)),
        1 / 120,
        RACE_AI_MAX_SPEED,
      );
    }
    expect(car.finished).toBe(true);
    expect(car.laps).toBeGreaterThanOrEqual(3);
  });

  it("clamps input and parses snapshots", () => {
    expect(
      sanitizeRaceControl({ steer: 4, throttle: -2, brake: true, at: 99 }),
    ).toEqual({ steer: 1, throttle: 0, brake: true, at: 99 });
    expect(sanitizeRaceControl({ steer: 0, at: 0 })).toBeNull();

    const cars = createRaceCars();
    const snapshot = {
      cars: { w: carToSnapshot(cars.w), b: carToSnapshot(cars.b) },
      winner: null,
      countdownMs: 1200,
      raceKey: 2,
      at: 50,
    };
    const parsed = parseRaceSnapshot(snapshot);
    expect(parsed?.countdownMs).toBe(1200);
    expect(parsed?.cars.w.laps).toBe(0);
    const rehydrated = carFromSnapshot(parsed!.cars.w, "w");
    expect(rehydrated.x).toBeCloseTo(cars.w.x);
    expect(rehydrated.heading).toBeCloseTo(cars.w.heading);
    expect(raceWinner(cars)).toBeNull();
  });

  it("selects the first car to finish as the winner", () => {
    const cars = createRaceCars();
    cars.w.finished = true;
    cars.w.finishAt = 5000;
    cars.b.finished = true;
    cars.b.finishAt = 6000;
    expect(raceWinner(cars)).toBe("w");
    cars.b.finishAt = 4000;
    expect(raceWinner(cars)).toBe("b");
  });
});
