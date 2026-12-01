import { describe, expect, it } from "vitest";
import { OneEuroFilter } from "./oneEuroFilter";

describe("OneEuroFilter", () => {
  it("snaps to the first sample instead of easing in from zero", () => {
    const filter = new OneEuroFilter();
    expect(filter.filter(0.42, 0)).toBe(0.42);
  });

  it("removes high-frequency landmark jitter around a stationary point", () => {
    const filter = new OneEuroFilter({ minCutoff: 0.65, beta: 2.6, dCutoff: 1.1 });
    let out = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let frame = 0; frame < 120; frame++) {
      // ~12 px of alternating noise at 1280 px width, sampled at 25 Hz.
      const raw = 0.5 + (frame % 2 === 0 ? 0.01 : -0.01);
      out = filter.filter(raw, frame * 40);
      if (frame > 20) {
        min = Math.min(min, out);
        max = Math.max(max, out);
      }
    }
    expect(Math.abs(out - 0.5)).toBeLessThan(0.003);
    expect(max - min).toBeLessThan(0.004);
  });

  it("opens the cutoff for a fast move so the cursor keeps up", () => {
    const filter = new OneEuroFilter({ minCutoff: 0.65, beta: 2.6, dCutoff: 1.1 });
    let out = 0;
    // Move 0.5 of the frame in 0.4 s (1.25 units/s) at 25 Hz.
    for (let frame = 0; frame <= 10; frame++) {
      out = filter.filter(frame * 0.05, frame * 40);
    }
    expect(out).toBeGreaterThan(0.38);
  });

  it("tracks irregular frame timestamps without overshooting", () => {
    const filter = new OneEuroFilter({ minCutoff: 0.65, beta: 2.6, dCutoff: 1.1 });
    const timestamps = [0, 33, 80, 140, 160, 240, 310];
    let out = 0;
    for (const t of timestamps) {
      out = filter.filter(0.5, t);
    }
    expect(out).toBeCloseTo(0.5, 3);
  });

  it("recovers immediately after a reset", () => {
    const filter = new OneEuroFilter({ minCutoff: 0.65, beta: 2.6, dCutoff: 1.1 });
    for (let frame = 0; frame < 40; frame++) filter.filter(0.2, frame * 40);
    filter.reset();
    expect(filter.filter(0.8, 2000)).toBe(0.8);
  });

  it("reports a smoothed velocity", () => {
    const filter = new OneEuroFilter({ minCutoff: 0.65, beta: 2.6, dCutoff: 1.1 });
    for (let frame = 0; frame <= 20; frame++) {
      filter.filter(frame * 0.05, frame * 40);
    }
    expect(filter.velocity).toBeGreaterThan(0.5);
  });
});
