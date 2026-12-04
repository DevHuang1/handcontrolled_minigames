import { describe, expect, it } from "vitest";
import {
  RACE_AI_MAX_SPEED,
  RACE_TRACKS,
  aiRaceControl,
  createRaceCar,
  stepRaceCar,
  trackCenter,
  trackTangent,
  type RaceCarState,
} from "./racing";
import { IMPORTED_RACE_TRACKS } from "./racingImportedTracks";
import {
  SIX_RACE_CAR_IDS,
  createSixRaceEntrants,
  sixRaceWinner,
  stepSixRace,
} from "./sixRace";

describe("imported NFS sprint tracks", () => {
  it("compiles every imported map with a finite sprint route", () => {
    for (const def of Object.values(IMPORTED_RACE_TRACKS)) {
      const track = RACE_TRACKS[def.id];
      expect(track).toBeDefined();
      expect(track.sprint).toBe(true);
      expect(track.raceLength).toBeGreaterThan(500);
      expect(track.halfWidth).toBeGreaterThan(5);
      expect(track.totalLength).toBeGreaterThan((track.raceLength ?? 0) * 1.8);
      expect(track.finishAngle).toBeGreaterThan(Math.PI - 0.2);
      expect(track.finishAngle).toBeLessThan(Math.PI + 0.2);
      expect(track.svgPath.startsWith("M")).toBe(true);
      expect(track.svgPath.endsWith("Z")).toBe(false);
      for (let i = 0; i < 16; i += 1) {
        const sample = trackCenter((i / 16) * Math.PI * 2, def.id);
        expect(Number.isFinite(sample.x)).toBe(true);
        expect(Number.isFinite(sample.z)).toBe(true);
      }
    }
  });

  it("starts on the real road half of the loop", () => {
    for (const def of Object.values(IMPORTED_RACE_TRACKS)) {
      const track = RACE_TRACKS[def.id];
      const start = track.startAngle ?? 0;
      const center = trackCenter(start, def.id);
      const first = def.route[0];
      expect(Math.hypot(center.x - first[0], center.z - first[1])).toBeLessThan(
        track.totalLength * 0.02,
      );
      const tangent = trackTangent(start, def.id);
      expect(Math.hypot(tangent.x, tangent.z)).toBeCloseTo(1, 4);
    }
  });

  it("lets the AI drive each imported sprint to the finish", () => {
    for (const def of Object.values(IMPORTED_RACE_TRACKS)) {
      const car: RaceCarState = createRaceCar("w", def.id);
      let finished = false;
      for (let frame = 0; frame < 60 * 150; frame += 1) {
        const control = aiRaceControl(
          car,
          frame * (1000 / 60),
          RACE_AI_MAX_SPEED,
          def.id,
        );
        stepRaceCar(
          car,
          control,
          1 / 60,
          RACE_AI_MAX_SPEED,
          def.id,
          def.id === "nfs-cornerstone" ? { accelMul: 1.05, steerMul: 1 } : {},
          1,
        );
        if (car.finished) {
          finished = true;
          break;
        }
        expect(Number.isFinite(car.x)).toBe(true);
        expect(Number.isFinite(car.z)).toBe(true);
      }
      expect(finished, `${def.id} AI did not finish`).toBe(true);
      expect(car.progress).toBe(1);
      expect(car.laps).toBe(1);
    }
  }, 30_000);

  it("finishes a six-car sprint on each imported map", () => {
    for (const def of Object.values(IMPORTED_RACE_TRACKS)) {
      const entrants = createSixRaceEntrants(def.id, SIX_RACE_CAR_IDS);
      let winner = null;
      for (let frame = 0; frame < 60 * 180; frame += 1) {
        const controls: Record<number, ReturnType<typeof aiRaceControl>> = {};
        for (const entrant of entrants) {
          controls[entrant.seat] = aiRaceControl(
            entrant.car,
            frame * (1000 / 60),
            RACE_AI_MAX_SPEED,
            def.id,
          );
        }
        stepSixRace(entrants, controls, 1 / 60, def.id, 1);
        winner = sixRaceWinner(entrants);
        if (winner) break;
      }
      expect(winner, `${def.id} six-car sprint did not finish`).not.toBeNull();
    }
  }, 60_000);

  it("wraps multi-lap sprints cleanly onto the center straight of the start line", () => {
    for (const def of Object.values(IMPORTED_RACE_TRACKS)) {
      const track = RACE_TRACKS[def.id];
      const finishAngle = track.finishAngle ?? Math.PI;
      const startAngle = track.startAngle ?? 0;
      const finishCenter = trackCenter(finishAngle, def.id);
      const finishTan = trackTangent(finishAngle, def.id);
      const finishNx = finishTan.z;
      const finishNz = -finishTan.x;
      const startCenter = trackCenter(startAngle, def.id);
      const startTan = trackTangent(startAngle, def.id);
      const expectedHeading = Math.atan2(startTan.x, startTan.z);

      const car = createRaceCar("w", def.id);
      // Cross the finish line from the far right edge at an angled heading
      car.x = finishCenter.x + finishNx * (track.wallLimit * 0.9) + finishTan.x * 0.2;
      car.z = finishCenter.z + finishNz * (track.wallLimit * 0.9) + finishTan.z * 0.2;
      car.heading = Math.atan2(finishTan.x, finishTan.z) + 0.45;
      car.angle = finishAngle;
      car.prevAngle = finishAngle;
      car.speed = 32;

      stepRaceCar(
        car,
        { steer: 0, throttle: 1, brake: false, at: 0 },
        1 / 60,
        RACE_AI_MAX_SPEED,
        def.id,
        {},
        3,
      );

      expect(car.laps).toBe(1);
      expect(car.finished).toBe(false);
      // Centered on the start line (lateral offset ~0) and facing straight down the road
      const startNx = startTan.z;
      const startNz = -startTan.x;
      const wrappedLat =
        (car.x - startCenter.x) * startNx + (car.z - startCenter.z) * startNz;
      expect(Math.abs(wrappedLat)).toBeLessThan(0.1);
      expect(car.heading).toBeCloseTo(expectedHeading, 4);
      expect(car.speed).toBeGreaterThan(25);
    }
  });
});
