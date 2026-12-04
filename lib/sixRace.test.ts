import { describe, expect, it } from "vitest";
import {
  SIX_RACE_CAR_IDS,
  SIX_RACE_PLAYER_COUNT,
  createSixRaceEntrants,
  parseSixRaceSnapshot,
  sixRaceOrder,
  sixRaceWinner,
  stepSixRace,
} from "./sixRace";
import { carToSnapshot } from "./racing";
import {
  RACE_MAX_SPEED,
  RACE_TRACK_HALF_WIDTH,
  trackOffset,
  trackTangent,
  type RaceControl,
} from "./racing";

function controls(
  throttle = 1,
): Record<number, RaceControl> {
  return Object.fromEntries(
    Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) => [
      seat,
      { steer: 0, throttle, brake: false, at: 0 },
    ]),
  );
}

describe("six-player race", () => {
  it("creates six distinct cars on the grid inside the track", () => {
    const entrants = createSixRaceEntrants("neon-ring");
    expect(entrants).toHaveLength(6);
    expect(new Set(entrants.map((e) => e.carId)).size).toBe(
      SIX_RACE_CAR_IDS.length,
    );
    for (const entrant of entrants) {
      expect(trackOffset(entrant.car.x, entrant.car.z, "neon-ring")).toBeLessThan(
        RACE_TRACK_HALF_WIDTH,
      );
      expect(Number.isFinite(entrant.car.x)).toBe(true);
      expect(Number.isFinite(entrant.car.z)).toBe(true);
    }
    const keys = new Set(
      entrants.map((e) => `${e.car.x.toFixed(2)}:${e.car.z.toFixed(2)}`),
    );
    expect(keys.size).toBe(6);

    for (const entrant of entrants) {
      const tangent = trackTangent(entrant.car.angle, "neon-ring");
      expect(entrant.car.heading).toBeCloseTo(
        Math.atan2(tangent.x, tangent.z),
        5,
      );
    }
  });

  it("advances all cars and caps speed", () => {
    const entrants = createSixRaceEntrants("neon-ring");
    for (let i = 0; i < 120; i += 1) {
      stepSixRace(entrants, controls(), 1 / 120, "neon-ring", 10);
    }
    for (const entrant of entrants) {
      expect(entrant.car.speed).toBeGreaterThan(1);
      expect(entrant.car.speed).toBeLessThanOrEqual(
        RACE_MAX_SPEED * entrant.spec.speedMul + 0.01,
      );
      expect(Number.isFinite(entrant.car.x)).toBe(true);
    }
  });

  it("lets overlapping cars pass through each other and ranks the leader", () => {
    const entrants = createSixRaceEntrants("neon-ring");
    entrants[1].car.x = entrants[0].car.x;
    entrants[1].car.z = entrants[0].car.z;
    stepSixRace(entrants, controls(0), 1 / 60, "neon-ring", 10);
    expect(
      Math.hypot(
        entrants[0].car.x - entrants[1].car.x,
        entrants[0].car.z - entrants[1].car.z,
      ),
    ).toBeCloseTo(0, 5);

    entrants[3].car.progress = 5.2;
    expect(sixRaceOrder(entrants)[0].seat).toBe(3);
    expect(sixRaceWinner(entrants)).toBeNull();
  });

  it("returns the first car to finish", () => {
    const entrants = createSixRaceEntrants("neon-ring");
    entrants[2].car.finished = true;
    entrants[2].car.finishAt = 900;
    entrants[4].car.finished = true;
    entrants[4].car.finishAt = 800;
    expect(sixRaceWinner(entrants)?.seat).toBe(4);
  });

  it("parses valid 6-player online snapshots and rejects malformed ones", () => {
    const entrants = createSixRaceEntrants("neon-ring");
    const parsed = parseSixRaceSnapshot({
      cars: entrants.map((e) => carToSnapshot(e.car)),
      carIds: entrants.map((e) => e.carId),
      names: ["Host", "Alice", "Bob", "Cara", "Dan", "Eve"],
      winnerSeat: 2,
      countdownMs: 1200,
      raceKey: 3,
      at: 5000,
      trackId: "neon-ring",
      envId: "alpine-day",
      targetLaps: 5,
      nitroPickups: [{ id: 0, active: true }],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.cars).toHaveLength(6);
    expect(parsed?.winnerSeat).toBe(2);
    expect(parsed?.names?.[1]).toBe("Alice");
    expect(parsed?.targetLaps).toBe(5);
    expect(parseSixRaceSnapshot({ cars: [] })).toBeNull();
  });
});
