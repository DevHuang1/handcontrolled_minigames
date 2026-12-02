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
  it("has a complete spell catalogue", () => {
    expect(GLYPHS.map((glyph) => glyph.id)).toEqual([
      "circle",
      "triangle",
      "zigzag",
    ]);
    expect(new Set(GLYPHS.map((glyph) => glyph.spell)).size).toBe(3);
  });

  it("recognizes a circle", () => {
    const points = Array.from({ length: 72 }, (_, index) => {
      const angle = (index / 72) * Math.PI * 2;
      return {
        x: 0.5 + Math.cos(angle) * 0.34,
        y: 0.5 + Math.sin(angle) * 0.34,
      };
    });
    expect(recognizeGlyph(points)).toBe("circle");
  });

  it("recognizes a triangle", () => {
    const points = polyline(
      [
        { x: 0.5, y: 0.1 },
        { x: 0.12, y: 0.88 },
        { x: 0.88, y: 0.88 },
        { x: 0.5, y: 0.1 },
      ],
      24,
    );
    expect(recognizeGlyph(points)).toBe("triangle");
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
