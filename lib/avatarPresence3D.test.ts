import { describe, expect, it } from "vitest";
import { avatarBlinkAt } from "./avatarPresence3D";

describe("avatar presence", () => {
  it("keeps eyes open between blinks", () => {
    expect(avatarBlinkAt(0.5, 1)).toBe(1);
    expect(avatarBlinkAt(1.2, 2)).toBe(1);
  });

  it("closes and reopens the eyes during a blink", () => {
    const seed = 1;
    const sample = [0, 1, 2, 3, 4, 5].flatMap((second) => {
      const values: number[] = [];
      for (let i = 0; i < 100; i += 1) {
        values.push(avatarBlinkAt(second + i / 100, seed));
      }
      return values;
    });
    expect(Math.min(...sample)).toBeLessThan(0.2);
    expect(Math.max(...sample)).toBe(1);
  });

  it("does not repeat the same blink phase for every avatar", () => {
    function firstBlink(seed: number): number {
      for (let i = 25; i < 800; i += 1) {
        if (avatarBlinkAt(i / 100, seed) < 0.5) return i / 100;
      }
      return -1;
    }
    expect(firstBlink(1)).toBeGreaterThan(0);
    expect(firstBlink(4)).toBeGreaterThan(0);
    expect(Math.abs(firstBlink(1) - firstBlink(4))).toBeGreaterThan(0.2);
  });
});
