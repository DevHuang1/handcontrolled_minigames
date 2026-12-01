import { describe, expect, it } from "vitest";
import {
  createPrimaryHandSelector,
  palmCenter,
  palmSpan,
  type HandCandidate,
} from "./primaryHand";

function hand(x: number, y: number, span: number): HandCandidate {
  return { center: { x, y }, span };
}

function landmarks(points: Record<number, { x: number; y: number }>) {
  return Array.from({ length: 21 }, (_, index) =>
    points[index] ?? { x: 0.5, y: 0.5 },
  );
}

describe("palm helpers", () => {
  it("averages the wrist and finger MCPs", () => {
    const center = palmCenter(
      landmarks({
        0: { x: 0.4, y: 0.6 },
        5: { x: 0.4, y: 0.6 },
        9: { x: 0.6, y: 0.6 },
        13: { x: 0.6, y: 0.4 },
        17: { x: 0.5, y: 0.5 },
      }),
    );
    expect(center.x).toBeCloseTo(0.5);
    expect(center.y).toBeCloseTo(0.54);
  });

  it("measures the wrist-to-middle-MCP span", () => {
    const span = palmSpan(
      landmarks({
        0: { x: 0.4, y: 0.6 },
        9: { x: 0.5, y: 0.5 },
      }),
    );
    expect(span).toBeCloseTo(Math.hypot(0.1, 0.1));
  });
});

describe("createPrimaryHandSelector", () => {
  it("picks the larger, more central hand on the first frame", () => {
    const selector = createPrimaryHandSelector();
    const pick = selector.select([hand(0.8, 0.5, 0.1), hand(0.5, 0.5, 0.2)]);
    expect(pick.index).toBe(1);
    expect(pick.handCount).toBe(2);
    expect(pick.changed).toBe(false);
  });

  it("keeps the active hand when a second hand enters the frame", () => {
    const selector = createPrimaryHandSelector();
    selector.select([hand(0.5, 0.5, 0.2)]);
    const pick = selector.select([hand(0.5, 0.5, 0.2), hand(0.1, 0.5, 0.22)]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(false);
  });

  it("switches when the tracked hand leaves", () => {
    const selector = createPrimaryHandSelector();
    selector.select([hand(0.5, 0.5, 0.2)]);
    const pick = selector.select([hand(0.85, 0.5, 0.2)]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(true);
  });

  it("does not let a larger hand steal focus while the active one remains", () => {
    const selector = createPrimaryHandSelector();
    selector.select([hand(0.5, 0.5, 0.1)]);
    const pick = selector.select([hand(0.5, 0.5, 0.1), hand(0.52, 0.5, 0.5)]);
    expect(pick.index).toBe(0);
    expect(pick.changed).toBe(false);
  });

  it("reports no hand when the frame is empty", () => {
    const selector = createPrimaryHandSelector();
    selector.select([hand(0.5, 0.5, 0.2)]);
    const pick = selector.select([]);
    expect(pick.index).toBe(-1);
    expect(pick.handCount).toBe(0);
    expect(pick.changed).toBe(false);
  });
});
