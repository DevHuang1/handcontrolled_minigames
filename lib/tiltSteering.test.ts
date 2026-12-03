import { describe, expect, it } from "vitest";
import {
  normalizeTiltDelta,
  tiltAxisForOrientation,
  tiltToSteer,
} from "./tiltSteering";

describe("tilt steering", () => {
  it("uses gamma in portrait and beta when held sideways", () => {
    expect(tiltAxisForOrientation(0)).toBe("gamma");
    expect(tiltAxisForOrientation(90)).toBe("beta");
    expect(tiltAxisForOrientation(-90)).toBe("beta");
    expect(tiltAxisForOrientation(180)).toBe("gamma");
    expect(tiltAxisForOrientation(270)).toBe("beta");
  });

  it("calibrates relative tilt to steering", () => {
    expect(tiltToSteer(30, 0)).toBeCloseTo(1);
    expect(tiltToSteer(-30, 0)).toBeCloseTo(-1);
    expect(tiltToSteer(0, 0)).toBe(0);
    expect(tiltToSteer(15, 10)).toBeCloseTo(1 / 6);
    expect(tiltToSteer(30, 0, { invert: true })).toBeCloseTo(-1);
    expect(tiltToSteer(80, 0)).toBe(1);
  });

  it("wraps angles across the 180-degree seam", () => {
    expect(normalizeTiltDelta(190)).toBe(-170);
    expect(normalizeTiltDelta(-190)).toBe(170);
    expect(tiltToSteer(179, -179)).toBeCloseTo(-2 / 30, 5);
  });
});
