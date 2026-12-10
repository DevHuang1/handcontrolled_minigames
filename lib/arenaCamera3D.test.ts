import { describe, expect, it } from "vitest";
import {
  arenaFramingScale,
  createArenaCameraRig,
  createDampedValue,
  damp,
  dampFactor,
} from "./arenaCamera3D";

describe("arenaCamera3D damping", () => {
  it("is frame-rate independent: two half-steps equal one full step", () => {
    const lambda = 6;
    const dt = 1 / 60;
    const oneStep = damp(0, 10, lambda, dt);
    const twoSteps = damp(damp(0, 10, lambda, dt / 2), 10, lambda, dt / 2);
    expect(twoSteps).toBeCloseTo(oneStep, 10);
  });

  it("does not move when dt is zero or invalid", () => {
    expect(damp(3, 9, 5, 0)).toBe(3);
    expect(damp(3, 9, 5, Number.NaN)).toBe(3);
    expect(dampFactor(5, 0)).toBe(0);
  });

  it("tracks a moving target without overshoot", () => {
    const tracker = createDampedValue(0, 8);
    let value = 0;
    for (let i = 0; i < 120; i += 1) {
      value = tracker.update(2, 1 / 60);
      expect(value).toBeLessThanOrEqual(2);
    }
    expect(value).toBeCloseTo(2, 3);
    expect(tracker.snap(-1)).toBe(-1);
    expect(tracker.value).toBe(-1);
  });
});

describe("arenaFramingScale", () => {
  it("pulls back on portrait and settles on landscape", () => {
    const opts = { designAspect: 1.4, minScale: 0.96, maxScale: 2.0 };
    expect(arenaFramingScale(16 / 9, opts)).toBe(0.96);
    expect(arenaFramingScale(1.4, opts)).toBeCloseTo(1, 10);
    expect(arenaFramingScale(0.7, opts)).toBe(2.0);
    expect(arenaFramingScale(0.46, opts)).toBe(2.0);
  });

  it("falls back to the design framing for invalid aspects", () => {
    expect(arenaFramingScale(0, { designAspect: 1.3 })).toBeCloseTo(1, 10);
    expect(arenaFramingScale(Number.NaN, { designAspect: 1.3 })).toBeCloseTo(1, 10);
  });
});

describe("createArenaCameraRig", () => {
  it("places the camera from the design offset and target", () => {
    const rig = createArenaCameraRig({
      fov: 46,
      aspect: 16 / 9,
      target: [0, 1.35, 0],
      offset: [0, 6.25, 15.6],
      designAspect: 1.35,
      minScale: 1,
      maxScale: 2.15,
    });
    // 16/9 is wider than the design aspect, so the minimum scale applies and
    // the base position is exactly target + offset.
    expect(rig.basePosition.toArray()).toEqual([
      expect.closeTo(0, 5),
      expect.closeTo(7.6, 5),
      expect.closeTo(15.6, 5),
    ]);
    expect(rig.camera.position.toArray()).toEqual(rig.basePosition.toArray());
  });

  it("pulls back on portrait resize so the playfield stays framed", () => {
    const rig = createArenaCameraRig({
      fov: 46,
      aspect: 16 / 9,
      target: [0, 1.35, 0],
      offset: [0, 6.25, 15.6],
      designAspect: 1.35,
      minScale: 1,
      maxScale: 2.15,
    });
    const landscapeDistance = rig.basePosition.distanceTo(rig.target);

    rig.resize(390, 844);
    expect(rig.camera.aspect).toBeCloseTo(390 / 844, 10);
    expect(rig.framing).toBeGreaterThan(2);
    expect(rig.basePosition.distanceTo(rig.target)).toBeGreaterThan(
      landscapeDistance * 1.9,
    );
    expect(rig.camera.position.toArray()).toEqual(rig.basePosition.toArray());

    rig.resize(1920, 1080);
    expect(rig.framing).toBe(1);
    expect(rig.basePosition.distanceTo(rig.target)).toBeCloseTo(
      landscapeDistance,
      6,
    );
  });

  it("mirrors the offset for the far-side player", () => {
    const rig = createArenaCameraRig({
      fov: 38,
      aspect: 1.6,
      target: [0, 0, 0.25],
      offset: [0, 10.2, -11.05],
      designAspect: 1.28,
      minScale: 1,
      maxScale: 2,
    });
    expect(rig.basePosition.z).toBeLessThan(rig.target.z);
    expect(rig.basePosition.y).toBeGreaterThan(rig.target.y);
  });

  it("ignores invalid resize dimensions", () => {
    const rig = createArenaCameraRig({
      fov: 44,
      aspect: 1.5,
      target: [0, 0, 0],
      offset: [0, 7, 9],
    });
    const before = rig.camera.aspect;
    rig.resize(0, 0);
    rig.resize(Number.NaN, 100);
    expect(rig.camera.aspect).toBe(before);
  });
});
