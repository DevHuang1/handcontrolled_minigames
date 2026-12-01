import { describe, expect, it } from "vitest";
import {
  boxFromLandmarks,
  createPrimaryFaceSelector,
  type FaceCandidate,
} from "./primaryFace";

function face(x: number, y: number, size: number): FaceCandidate {
  return {
    landmarks: [],
    box: { x, y, width: size, height: size },
  };
}

describe("boxFromLandmarks", () => {
  it("returns the tight normalized box around the points", () => {
    const box = boxFromLandmarks([
      { x: 0.2, y: 0.3 },
      { x: 0.6, y: 0.8 },
      { x: 0.4, y: 0.5 },
    ]);
    expect(box.x).toBeCloseTo(0.2);
    expect(box.y).toBeCloseTo(0.3);
    expect(box.width).toBeCloseTo(0.4);
    expect(box.height).toBeCloseTo(0.5);
  });
});

describe("createPrimaryFaceSelector", () => {
  it("picks the largest, most central face on the first frame", () => {
    const selector = createPrimaryFaceSelector();
    const pick = selector.select([face(0.72, 0.4, 0.14), face(0.38, 0.4, 0.24)]);
    expect(pick.index).toBe(1);
    expect(pick.faceCount).toBe(2);
    expect(pick.changed).toBe(false);
  });

  it("keeps tracking the current player when a second face appears", () => {
    const selector = createPrimaryFaceSelector();
    selector.select([face(0.4, 0.4, 0.2)]);
    const pick = selector.select([face(0.4, 0.4, 0.2), face(0.05, 0.4, 0.22)]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(false);
  });

  it("switches when the tracked face leaves the frame", () => {
    const selector = createPrimaryFaceSelector();
    selector.select([face(0.4, 0.4, 0.2)]);
    const pick = selector.select([face(0.75, 0.4, 0.2)]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(true);
  });

  it("does not let a larger face steal focus while the player remains", () => {
    const selector = createPrimaryFaceSelector();
    selector.select([face(0.4, 0.4, 0.1)]);
    const pick = selector.select([
      face(0.4, 0.4, 0.1),
      face(0.43, 0.4, 0.5),
    ]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(false);
  });

  it("switches to the best remaining face when the player disappears", () => {
    const selector = createPrimaryFaceSelector();
    selector.select([face(0.4, 0.4, 0.2), face(0.75, 0.4, 0.15)]);
    const pick = selector.select([
      face(0.02, 0.4, 0.15),
      face(0.75, 0.4, 0.15),
    ]);
    expect(pick.changed).toBe(true);
  });

  it("reports no face when the frame is empty", () => {
    const selector = createPrimaryFaceSelector();
    selector.select([face(0.4, 0.4, 0.2)]);
    const pick = selector.select([]);
    expect(pick.index).toBe(-1);
    expect(pick.faceCount).toBe(0);
    expect(pick.changed).toBe(false);
  });
});
