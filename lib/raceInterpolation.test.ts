import { describe, expect, it } from "vitest";
import {
  interpolateRaceSnapshotFrames,
  type RaceSnapshotFrame,
} from "./raceInterpolation";
import type { RaceCarSnapshot, RaceSnapshot } from "./racing";

function car(
  x: number,
  heading = 0,
  speed = 10,
  laps = 0,
): RaceCarSnapshot {
  return {
    x,
    z: x,
    heading,
    speed,
    angle: x,
    laps,
    progress: laps,
    finished: false,
    finishAt: null,
  };
}

function snapshot(
  at: number,
  w: RaceCarSnapshot,
  b: RaceCarSnapshot = car(0),
): RaceSnapshot {
  return {
    cars: { w, b },
    winner: null,
    countdownMs: 0,
    raceKey: 1,
    at,
  };
}

function frame(receivedAt: number, snap: RaceSnapshot): RaceSnapshotFrame {
  return { snapshot: snap, receivedAt };
}

describe("race snapshot interpolation", () => {
  it("interpolates position, heading and speed between packets", () => {
    const frames = [
      frame(1000, snapshot(1000, car(0, 0, 10))),
      frame(1050, snapshot(1050, car(10, Math.PI / 2, 20))),
    ];

    const sampled = interpolateRaceSnapshotFrames(frames, 1025);
    expect(sampled?.w.x).toBeCloseTo(5);
    expect(sampled?.w.z).toBeCloseTo(5);
    expect(sampled?.w.heading).toBeCloseTo(Math.PI / 4);
    expect(sampled?.w.speed).toBeCloseTo(15);
  });

  it("clamps before the first and after the last packet", () => {
    const frames = [
      frame(1000, snapshot(1000, car(0))),
      frame(1050, snapshot(1050, car(10))),
    ];

    expect(interpolateRaceSnapshotFrames(frames, 900)?.w.x).toBe(0);
    expect(interpolateRaceSnapshotFrames(frames, 1100)?.w.x).toBe(10);
  });

  it("uses the nearest lap and handles the heading seam", () => {
    const frames = [
      frame(1000, snapshot(1000, car(0, 3.0, 10, 0))),
      frame(1050, snapshot(1050, car(10, -3.0, 20, 1))),
    ];

    const early = interpolateRaceSnapshotFrames(frames, 1010);
    const late = interpolateRaceSnapshotFrames(frames, 1040);
    expect(early?.w.laps).toBe(0);
    expect(late?.w.laps).toBe(1);
    expect(early?.w.heading).toBeGreaterThan(2.8);
    expect(early?.w.heading).toBeLessThanOrEqual(Math.PI);
  });

  it("extrapolates briefly when the newest packet is behind the render time", () => {
    const frames = [frame(1000, snapshot(1000, car(0, 0, 10)))];
    const sampled = interpolateRaceSnapshotFrames(frames, 1050, {
      extrapolateMs: 100,
    });
    expect(sampled?.w.x).toBeCloseTo(0);
    expect(sampled?.w.z).toBeCloseTo(0.5);
  });

  it("does not extrapolate a finished car", () => {
    const finished = { ...car(0, 0, 10), finished: true };
    const frames = [frame(1000, snapshot(1000, finished))];
    const sampled = interpolateRaceSnapshotFrames(frames, 1100, {
      extrapolateMs: 120,
    });
    expect(sampled?.w.x).toBe(0);
  });

  it("returns null with no buffered snapshots", () => {
    expect(interpolateRaceSnapshotFrames([], 1000)).toBeNull();
  });
});
