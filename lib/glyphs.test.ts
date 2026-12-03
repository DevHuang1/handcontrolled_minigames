import { describe, expect, it } from "vitest";
import { GLYPHS, recognizeGlyph, type GlyphPoint } from "./glyphs";

function line(
  from: GlyphPoint,
  to: GlyphPoint,
  steps: number,
): GlyphPoint[] {
  return Array.from({ length: steps }, (_, index) => {
    const t = index / Math.max(1, steps - 1);
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    };
  });
}

function polyline(points: GlyphPoint[], stepsPerEdge = 18): GlyphPoint[] {
  const result: GlyphPoint[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const edge = line(points[index], points[index + 1], stepsPerEdge);
    result.push(...(index === 0 ? edge : edge.slice(1)));
  }
  return result;
}

function jitter(points: GlyphPoint[], amount: number): GlyphPoint[] {
  return points.map((point, index) => ({
    x: point.x + Math.sin(index * 12.9898) * amount,
    y: point.y + Math.cos(index * 78.233) * amount,
  }));
}

function circleArc(sweep: number, steps = 90): GlyphPoint[] {
  return Array.from({ length: steps }, (_, index) => {
    const angle = (index / (steps - 1)) * sweep;
    return {
      x: 0.5 + Math.cos(angle) * 0.34,
      y: 0.5 + Math.sin(angle) * 0.34,
    };
  });
}

function smoothPath(points: GlyphPoint[], radius: number): GlyphPoint[] {
  return points.map((_, index) => {
    let x = 0;
    let y = 0;
    let count = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      const point =
        points[Math.min(points.length - 1, Math.max(0, index + offset))];
      x += point.x;
      y += point.y;
      count += 1;
    }
    return { x: x / count, y: y / count };
  });
}

function spiral(turns: number, outward = false): GlyphPoint[] {
  return Array.from({ length: 100 }, (_, index) => {
    const t = index / 99;
    const angle = t * Math.PI * 2 * turns;
    const radius = outward ? 0.05 + t * 0.34 : 0.38 * (1 - t * 0.82);
    return {
      x: 0.5 + Math.cos(angle) * radius,
      y: 0.5 + Math.sin(angle) * radius,
    };
  });
}

describe("wand glyph recognition", () => {
  it("has a complete 6-spell catalogue", () => {
    expect(GLYPHS.map((glyph) => glyph.id)).toEqual([
      "circle",
      "triangle",
      "square",
      "zigzag",
      "infinity",
      "spiral",
    ]);
    expect(new Set(GLYPHS.map((glyph) => glyph.spell)).size).toBe(6);
  });

  it("recognizes a circle (including slightly wobbly hand-drawn circles)", () => {
    const points = Array.from({ length: 72 }, (_, index) => {
      const angle = (index / 72) * Math.PI * 2;
      const wobble = Math.sin(angle * 3) * 0.014;
      return {
        x: 0.5 + Math.cos(angle) * (0.34 + wobble),
        y: 0.5 + Math.sin(angle) * (0.32 - wobble),
      };
    });
    expect(recognizeGlyph(points)).toBe("circle");
  });

  it("recognizes a triangle in either winding direction", () => {
    const cw = polyline(
      [
        { x: 0.5, y: 0.1 },
        { x: 0.12, y: 0.88 },
        { x: 0.88, y: 0.88 },
        { x: 0.5, y: 0.1 },
      ],
      24,
    );
    expect(recognizeGlyph(cw)).toBe("triangle");
    expect(recognizeGlyph([...cw].reverse())).toBe("triangle");
  });

  it("recognizes a square", () => {
    const sq = polyline(
      [
        { x: 0.2, y: 0.2 },
        { x: 0.8, y: 0.2 },
        { x: 0.8, y: 0.8 },
        { x: 0.2, y: 0.8 },
        { x: 0.2, y: 0.2 },
      ],
      20,
    );
    expect(recognizeGlyph(sq)).toBe("square");
  });

  it("recognizes a zigzag", () => {
    const points = polyline(
      [
        { x: 0.08, y: 0.55 },
        { x: 0.28, y: 0.12 },
        { x: 0.48, y: 0.55 },
        { x: 0.68, y: 0.12 },
        { x: 0.92, y: 0.55 },
      ],
      20,
    );
    expect(recognizeGlyph(points)).toBe("zigzag");
  });

  it("recognizes a figure-8 / infinity glyph", () => {
    const pts = Array.from({ length: 84 }, (_, i) => {
      const t = (i / 83) * Math.PI * 2;
      return {
        x: 0.5 + Math.sin(t) * 0.36,
        y: 0.5 + Math.sin(t) * Math.cos(t) * 0.34,
      };
    });
    expect(recognizeGlyph(pts)).toBe("infinity");
  });

  it("recognizes a spiral glyph", () => {
    const pts = Array.from({ length: 90 }, (_, i) => {
      const t = i / 89;
      const angle = t * Math.PI * 4.4;
      const r = 0.36 * (1 - t * 0.8);
      return {
        x: 0.5 + Math.cos(angle) * r,
        y: 0.5 + Math.sin(angle) * r,
      };
    });
    expect(recognizeGlyph(pts)).toBe("spiral");
  });

  it("recognizes hand-drawn, slightly jittery strokes", () => {
    const jitter = (points: GlyphPoint[], amt: number) =>
      points.map((point, index) => ({
        x: point.x + Math.sin(index * 12.9898) * amt,
        y: point.y + Math.cos(index * 78.233) * amt,
      }));
    const circle = Array.from({ length: 80 }, (_, index) => {
      const angle = (index / 80) * Math.PI * 2;
      return {
        x: 0.5 + Math.cos(angle) * 0.34,
        y: 0.5 + Math.sin(angle) * 0.34,
      };
    });
    expect(recognizeGlyph(jitter(circle, 0.012))).toBe("circle");
    const triangle = polyline(
      [
        { x: 0.5, y: 0.12 },
        { x: 0.14, y: 0.86 },
        { x: 0.86, y: 0.86 },
        { x: 0.5, y: 0.12 },
      ],
      26,
    );
    expect(recognizeGlyph(jitter(triangle, 0.01))).toBe("triangle");
    const zigzag = polyline(
      [
        { x: 0.08, y: 0.55 },
        { x: 0.28, y: 0.14 },
        { x: 0.48, y: 0.55 },
        { x: 0.68, y: 0.14 },
        { x: 0.92, y: 0.55 },
      ],
      22,
    );
    expect(recognizeGlyph(jitter(zigzag, 0.009))).toBe("zigzag");
  });

  it("recognizes imperfect hand-drawn drawings", () => {
    // Loops that do not close all the way still work.
    expect(recognizeGlyph(circleArc(1.5 * Math.PI))).toBe("circle");
    expect(recognizeGlyph(circleArc(1.62 * Math.PI))).toBe("circle");

    // A trailing hand/wrist hook should not break an otherwise clear shape.
    const circleWithTail = [
      ...circleArc(1.9 * Math.PI, 80),
      ...line({ x: 0.83, y: 0.48 }, { x: 0.96, y: 0.56 }, 8),
    ];
    expect(recognizeGlyph(circleWithTail)).toBe("circle");

    const triangle = polyline(
      [
        { x: 0.5, y: 0.12 },
        { x: 0.14, y: 0.86 },
        { x: 0.86, y: 0.86 },
        { x: 0.5, y: 0.12 },
      ],
      24,
    );
    const openTriangle = polyline(
      [
        { x: 0.5, y: 0.12 },
        { x: 0.14, y: 0.86 },
        { x: 0.86, y: 0.86 },
        { x: 0.72, y: 0.81 },
      ],
      24,
    );
    expect(recognizeGlyph(openTriangle)).toBe("triangle");
    expect(recognizeGlyph(jitter(triangle, 0.03))).toBe("triangle");

    const square = polyline(
      [
        { x: 0.2, y: 0.2 },
        { x: 0.8, y: 0.2 },
        { x: 0.8, y: 0.8 },
        { x: 0.2, y: 0.8 },
        { x: 0.2, y: 0.2 },
      ],
      20,
    );
    expect(recognizeGlyph(smoothPath(square, 8))).toBe("square");
    expect(recognizeGlyph(smoothPath(triangle, 10))).toBe("triangle");

    const zigzag = polyline(
      [
        { x: 0.08, y: 0.55 },
        { x: 0.28, y: 0.14 },
        { x: 0.48, y: 0.55 },
        { x: 0.68, y: 0.14 },
        { x: 0.92, y: 0.55 },
      ],
      22,
    );
    expect(recognizeGlyph(smoothPath(zigzag, 8))).toBe("zigzag");

    // Spirals may start at the centre or wind outwards.
    expect(recognizeGlyph(spiral(2.2, true))).toBe("spiral");
    expect(recognizeGlyph(spiral(1.4))).toBe("spiral");
  });

  it("rejects lines, tiny strokes and incomplete shapes", () => {
    expect(
      recognizeGlyph(line({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 30)),
    ).toBeNull();
    expect(
      recognizeGlyph([
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
        { x: 0.3, y: 0.1 },
      ]),
    ).toBeNull();
    const v = polyline(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.85 },
        { x: 0.9, y: 0.2 },
      ],
      22,
    );
    expect(recognizeGlyph(v)).toBeNull();
  });
});
