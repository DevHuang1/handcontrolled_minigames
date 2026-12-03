import { describe, expect, it } from "vitest";
import { createPointerPredictor, predictPointer } from "./pointerDynamics";

describe("pointer dynamics", () => {
  it("does not lead a stationary pointer", () => {
    const pointer = createPointerPredictor();
    pointer.update(0.2, 0.3, 0);
    const next = pointer.update(0.2, 0.3, 33);
    expect(next.x).toBeCloseTo(0.2);
    expect(next.y).toBeCloseTo(0.3);
    expect(next.leadX).toBe(0);
    expect(next.leadY).toBe(0);
  });

  it("leads a fast horizontal swipe in the direction of motion", () => {
    const pointer = createPointerPredictor();
    pointer.update(0, 0.5, 0);
    pointer.update(0.1, 0.5, 33);
    const next = pointer.update(0.22, 0.5, 66);
    expect(next.vx).toBeGreaterThan(0);
    expect(next.leadX).toBeGreaterThan(0);
    expect(next.x).toBeGreaterThan(0.22);
  });

  it("caps the lead so a flick cannot overshoot the screen", () => {
    const prediction = predictPointer(0.9, 0.5, 30, 0, {
      maxLead: 0.05,
    });
    expect(prediction.leadX).toBeLessThanOrEqual(0.05);
    expect(prediction.x).toBeLessThanOrEqual(0.950001);
  });

  it("ignores jitter around the deadzone", () => {
    const prediction = predictPointer(0.5, 0.5, 0.02, -0.01);
    expect(prediction.leadX).toBeCloseTo(0);
    expect(prediction.leadY).toBeCloseTo(0);
  });

  it("resets velocity between tracking sessions", () => {
    const pointer = createPointerPredictor();
    pointer.update(0, 0.5, 0);
    pointer.update(0.3, 0.5, 33);
    pointer.reset();
    const next = pointer.update(0.5, 0.5, 66);
    expect(next.vx).toBe(0);
    expect(next.leadX).toBe(0);
  });
});
