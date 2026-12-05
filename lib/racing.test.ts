import { describe, expect, it } from "vitest";
import {
  RACE_AI_MAX_SPEED,
  RACE_MAX_SPEED,
  RACE_NITRO_BOOST_SPEED_MUL,
  RACE_NITRO_MAX,
  RACE_NITRO_PICKUP_AMOUNT,
  RACE_NITRO_START,
  RACE_START_ANGLE,
  RACE_TRACK_HALF_WIDTH,
  RACE_TRACK_LIST,
  RACE_TRACK_RX,
  RACE_TRACK_RZ,
  RACE_WALL_LIMIT,
  aiRaceControl,
  carFromSnapshot,
  carToSnapshot,
  createRaceCar,
  createRaceCars,
  createRaceNitroPickups,
  parseRaceSnapshot,
  raceWinner,
  resolveCarCollision,
  sanitizeRaceControl,
  stepRaceCar,
  stepRaceNitroPickups,
  trackAngleAt,
  trackCenter,
  trackOffset,
  trackTangent,
  trackToMiniMap,
} from "./racing";
import { RACE_CAR_LIST } from "./racingCars";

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

  it("accelerates, steers right for positive steer, and stays inside the barriers", () => {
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

    const straight = createRaceCar("w");
    const startCenter = trackCenter(0);
    straight.x = startCenter.x;
    straight.z = startCenter.z;
    straight.angle = 0;
    straight.prevAngle = 0;
    straight.heading = 0;
    straight.speed = 12;
    stepRaceCar(straight, { steer: 1, throttle: 1, brake: false, at: 0 }, 0.1);
    // In Three.js (+Y up, +Z forward at heading=0), screen-right is -X.
    expect(straight.heading).toBeLessThan(0);
    expect(straight.x).toBeLessThan(startCenter.x);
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
    const outerCenter = trackCenter(0);
    car.x = outerCenter.x + RACE_TRACK_HALF_WIDTH + 4;
    car.z = 0;
    car.heading = Math.PI / 2;
    car.speed = 20;
    stepRaceCar(car, { steer: 0, throttle: 1, brake: false, at: 0 }, 1 / 60);
    expect(trackOffset(car.x, car.z)).toBeLessThanOrEqual(
      RACE_WALL_LIMIT + 0.05,
    );
    expect(car.speed).toBeLessThan(20);
  });

  it("keeps a wall hit at the barrier instead of resetting to mid-track", () => {
    const car = createRaceCar("w");
    const angle = 0.9;
    const center = trackCenter(angle);
    const tangent = trackTangent(angle);
    // Place the car against the outer barrier and aim it at the wall.
    car.x = center.x + tangent.z * (RACE_WALL_LIMIT + 0.3);
    car.z = center.z - tangent.x * (RACE_WALL_LIMIT + 0.3);
    car.heading = Math.atan2(tangent.z, -tangent.x);
    car.angle = angle;
    car.prevAngle = angle;
    car.startAngle = angle;
    car.speed = 18;

    stepRaceCar(car, { steer: 0, throttle: 1, brake: false, at: 0 }, 1 / 60);

    // The car stays out at the wall rather than snapping back to the centerline.
    expect(trackOffset(car.x, car.z)).toBeGreaterThan(RACE_WALL_LIMIT - 0.5);
    // The hit must not wipe out angular progress or count a phantom lap.
    expect(Math.abs(car.angle - angle)).toBeLessThan(0.15);
    expect(car.laps).toBe(0);
  });

  it("lets overlapping cars pass through each other without colliding", () => {
    const cars = createRaceCars();
    cars.w.speed = 24;
    cars.b.speed = 18;
    cars.b.x = cars.w.x + 0.4;
    cars.b.z = cars.w.z;
    const impact = resolveCarCollision(cars.w, cars.b);
    expect(impact).toBe(0);
    expect(Math.hypot(cars.w.x - cars.b.x, cars.w.z - cars.b.z)).toBeCloseTo(
      0.4,
      5,
    );
    expect(cars.w.speed).toBe(24);
    expect(cars.b.speed).toBe(18);
  });

  it("steers the AI toward the track ahead", () => {
    const car = createRaceCar("w");
    car.heading += 0.8;
    const control = aiRaceControl(car, 1000);
    expect(control.throttle).toBeGreaterThan(0.4);
    expect(control.steer).toBeGreaterThan(0);
    expect(control.at).toBe(1000);
  });

  it("steers around a slower car ahead instead of rear-ending it", () => {
    const ai = createRaceCar("b");
    const straightAngle = Math.PI / 2;
    const center = trackCenter(straightAngle);
    const tangent = trackTangent(straightAngle);
    ai.x = center.x;
    ai.z = center.z;
    ai.angle = straightAngle;
    ai.prevAngle = straightAngle;
    ai.heading = Math.atan2(tangent.x, tangent.z);
    ai.speed = 12;

    // Place blocker slightly to the inside of AI's line so AI passes outside.
    const nx = tangent.z;
    const nz = -tangent.x;
    const blocker = {
      ...ai,
      x: ai.x + tangent.x * 4 - nx * 0.4,
      z: ai.z + tangent.z * 4 - nz * 0.4,
      speed: 3,
    };

    const baseline = aiRaceControl(ai, 1000, RACE_AI_MAX_SPEED, "neon-ring");
    const avoiding = aiRaceControl(
      ai,
      1000,
      RACE_AI_MAX_SPEED,
      "neon-ring",
      blocker,
    );
    expect(Math.abs(avoiding.steer - baseline.steer)).toBeGreaterThan(0.2);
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

  it("builds expanded, wider circuits", () => {
    for (const track of RACE_TRACK_LIST) {
      if (track.sprint) continue;
      expect(track.halfWidth * 2).toBeGreaterThanOrEqual(56);
      expect(track.totalLength).toBeGreaterThan(900);
      expect(track.maxExtent).toBeGreaterThan(210);
    }
  });

  it("projects car positions into the minimap bounds", () => {
    for (const track of RACE_TRACK_LIST) {
      for (const angle of [0, Math.PI / 2, Math.PI, -1.2]) {
        const center = trackCenter(angle, track.id);
        const point = trackToMiniMap(track.id, center.x, center.z);
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(100);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it("lets the AI complete a multi-lap race across every expanded circuit without pinching", () => {
    for (const track of RACE_TRACK_LIST) {
      if (track.sprint) continue;
      expect(track.minCurvatureRadius).toBeGreaterThan(track.halfWidth + 0.5);
      expect(track.svgPath.startsWith("M")).toBe(true);
      const car = createRaceCar("b", track.id);
      for (let i = 0; i < 120 * 360 && !car.finished; i += 1) {
        stepRaceCar(
          car,
          aiRaceControl(car, i * (1000 / 120), RACE_AI_MAX_SPEED, track.id),
          1 / 120,
          RACE_AI_MAX_SPEED,
          track.id,
          {},
          3,
        );
      }
      expect(car.finished).toBe(true);
      expect(car.laps).toBeGreaterThanOrEqual(3);
    }
  }, 30_000);

  it("clamps input and parses snapshots", () => {
    expect(
      sanitizeRaceControl({ steer: 4, throttle: -2, brake: true, at: 99 }),
    ).toEqual({ steer: 1, throttle: 0, brake: true, boost: false, at: 99 });
    expect(sanitizeRaceControl({ steer: 0, at: 0 })).toBeNull();

    const cars = createRaceCars();
    const snapshot = {
      cars: { w: carToSnapshot(cars.w), b: carToSnapshot(cars.b) },
      winner: null,
      countdownMs: 1200,
      raceKey: 2,
      at: 50,
      trackId: "serpent-gp",
      envId: "sunset-canyon",
      carW: "apex-f1",
      carB: "rally-turbo",
      targetLaps: 15,
    };
    const parsed = parseRaceSnapshot(snapshot);
    expect(parsed?.countdownMs).toBe(1200);
    expect(parsed?.cars.w.laps).toBe(0);
    expect(parsed?.cars.w.nitro).toBe(RACE_NITRO_START);
    expect(parsed?.trackId).toBe("serpent-gp");
    expect(parsed?.envId).toBe("sunset-canyon");
    expect(parsed?.carW).toBe("apex-f1");
    expect(parsed?.carB).toBe("rally-turbo");
    expect(parsed?.targetLaps).toBe(15);

    const invalidCarParsed = parseRaceSnapshot({
      ...snapshot,
      carW: "unknown-car",
      carB: 123,
    });
    expect(invalidCarParsed?.carW).toBeUndefined();
    expect(invalidCarParsed?.carB).toBeUndefined();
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

  it("applies car handling multipliers in stepRaceCar", () => {
    const fastAccel = createRaceCar("w");
    const slowAccel = createRaceCar("w");
    for (let i = 0; i < 15; i += 1) {
      stepRaceCar(
        fastAccel,
        { steer: 0, throttle: 1, brake: false, at: i },
        1 / 60,
        RACE_MAX_SPEED,
        "neon-ring",
        { accelMul: 1.25 },
      );
      stepRaceCar(
        slowAccel,
        { steer: 0, throttle: 1, brake: false, at: i },
        1 / 60,
        RACE_MAX_SPEED,
        "neon-ring",
        { accelMul: 0.85 },
      );
    }
    expect(fastAccel.speed).toBeGreaterThan(slowAccel.speed);

    const sharpSteer = createRaceCar("w");
    const heavySteer = createRaceCar("w");
    sharpSteer.speed = 14;
    heavySteer.speed = 14;
    const baseHeading = sharpSteer.heading;
    stepRaceCar(
      sharpSteer,
      { steer: 1, throttle: 0.5, brake: false, at: 1 },
      0.2,
      RACE_MAX_SPEED,
      "neon-ring",
      { steerMul: 1.25 },
    );
    stepRaceCar(
      heavySteer,
      { steer: 1, throttle: 0.5, brake: false, at: 1 },
      0.2,
      RACE_MAX_SPEED,
      "neon-ring",
      { steerMul: 0.85 },
    );
    expect(Math.abs(sharpSteer.heading - baseHeading)).toBeGreaterThan(
      Math.abs(heavySteer.heading - baseHeading),
    );
  });

  it("boosts over the normal top speed while burning nitro and recharges while driving", () => {
    const car = createRaceCar("w");
    car.speed = RACE_MAX_SPEED;
    car.nitro = RACE_NITRO_MAX;
    stepRaceCar(
      car,
      { steer: 0, throttle: 1, brake: false, boost: true, at: 0 },
      0.05,
    );
    expect(car.speed).toBeGreaterThan(RACE_MAX_SPEED);
    expect(car.speed).toBeLessThanOrEqual(
      RACE_MAX_SPEED * RACE_NITRO_BOOST_SPEED_MUL + 0.01,
    );
    const afterBoost = car.nitro;
    expect(afterBoost).toBeLessThan(RACE_NITRO_MAX);

    car.speed = 24;
    for (let i = 0; i < 60; i += 1) {
      stepRaceCar(
        car,
        { steer: 0, throttle: 1, brake: false, boost: false, at: i },
        1 / 120,
      );
    }
    expect(car.nitro).toBeGreaterThan(afterBoost);
    expect(car.speed).toBeLessThanOrEqual(RACE_MAX_SPEED + 0.01);
  });

  it("fills the tank from track pickups without disappearing for other cars", () => {
    const pickups = createRaceNitroPickups("neon-ring");
    expect(pickups.length).toBeGreaterThanOrEqual(6);
    const car = createRaceCar("w");
    const car2 = createRaceCar("b");
    car.nitro = 10;
    car2.nitro = 10;
    const first = pickups[0];
    car.x = first.x;
    car.z = first.z;
    expect(stepRaceNitroPickups(pickups, [car], 1000)).toBe(1);
    expect(car.nitro).toBeCloseTo(
      Math.min(RACE_NITRO_MAX, 10 + RACE_NITRO_PICKUP_AMOUNT),
    );
    expect(first.respawnAt).toBeLessThanOrEqual(1000);
    // Same car is on cooldown, but a second car can immediately claim the same pad.
    expect(stepRaceNitroPickups(pickups, [car], 1100)).toBe(0);
    car2.x = first.x;
    car2.z = first.z;
    expect(stepRaceNitroPickups(pickups, [car, car2], 1100)).toBe(1);
    expect(car2.nitro).toBeCloseTo(
      Math.min(RACE_NITRO_MAX, 10 + RACE_NITRO_PICKUP_AMOUNT),
    );
    expect(stepRaceNitroPickups(pickups, [car], 1000 + 7000)).toBe(1);
  });

  it("gives every online car the same balanced race performance", () => {
    for (const car of RACE_CAR_LIST) {
      expect(car.speedMul).toBe(1);
      expect(car.accelMul).toBe(1);
      expect(car.steerMul).toBe(1);
      expect(car.stats).toEqual({ speed: 4, accel: 4, grip: 4 });
    }
  });


  it("grants a bounded slipstream only when tucked behind the rival", () => {
    const car = createRaceCar("w");
    const rival = createRaceCar("b");
    car.heading = 0;
    car.x = 0;
    car.z = 0;
    car.speed = 20;
    rival.x = 0;
    rival.z = 8;
    stepRaceCar(
      car,
      { steer: 0, throttle: 1, brake: false, at: 0 },
      0.1,
      RACE_MAX_SPEED,
      "neon-ring",
      { draftFrom: rival },
    );
    expect(car.drafting).toBe(true);
    const draftedSpeed = car.speed;

    const wide = createRaceCar("w");
    wide.heading = 0;
    wide.x = 0;
    wide.z = 0;
    wide.speed = 20;
    rival.x = 10;
    stepRaceCar(
      wide,
      { steer: 0, throttle: 1, brake: false, at: 0 },
      0.1,
      RACE_MAX_SPEED,
      "neon-ring",
      { draftFrom: rival },
    );
    expect(wide.drafting).toBe(false);
    expect(draftedSpeed).toBeGreaterThan(wide.speed);
  });
});
