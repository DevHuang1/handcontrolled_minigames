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
