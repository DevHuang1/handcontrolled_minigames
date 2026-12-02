/**
 * Shape recognition for the wand duel.
 *
 * The player draws a glyph with the index fingertip (or the mouse). Strokes
 * are resampled by arc length and classified geometrically:
 *   - circle   -> closed, no sharp corners (shield)
 *   - triangle -> closed, three sharp corners (bolt)
 *   - zigzag   -> open, sharp alternating corners (lightning)
 *
 * Pure and unit-testable; the arena feeds normalized/canvas-space points and
 * renders the trail separately.
 */

export type GlyphKind = "circle" | "triangle" | "zigzag";

export type GlyphPoint = { x: number; y: number };

export const GLYPHS: {
  id: GlyphKind;
  label: string;
  emoji: string;
  spell: "shield" | "bolt" | "lightning";
  blurb: string;
}[] = [
  {
    id: "circle",
    label: "Circle",
    emoji: "🛡️",
    spell: "shield",
    blurb: "Raise a shield that absorbs the next spell.",
  },
  {
    id: "triangle",
    label: "Triangle",
    emoji: "🔥",
    spell: "bolt",
    blurb: "Hurl a bolt for 12 damage.",
  },
  {
    id: "zigzag",
    label: "Zigzag",
    emoji: "🌩️",
    spell: "lightning",
    blurb: "Call lightning for 20 damage.",
  },
];

const RESAMPLE_POINTS = 48;
const MIN_POINTS = 10;
const MIN_LENGTH = 0.12;
const CORNER_ANGLE = 0.5;
const CORNER_MERGE = 3;

function distance(a: GlyphPoint, b: GlyphPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function resample(points: GlyphPoint[], count: number): GlyphPoint[] {
  const pathLength = points.reduce(
    (total, point, index) =>
      index === 0 ? 0 : total + distance(points[index - 1], point),
    0,
  );
  if (pathLength === 0) return points.slice(0, count);
  const step = pathLength / (count - 1);
  const result: GlyphPoint[] = [points[0]];
  let previous = points[0];
  let index = 1;
  let travelled = 0;

  while (index < points.length && result.length < count) {
    const next = points[index];
    const segment = distance(previous, next);
    if (travelled + segment >= step) {
      const t = (step - travelled) / segment;
      const point = {
        x: previous.x + (next.x - previous.x) * t,
        y: previous.y + (next.y - previous.y) * t,
      };
      result.push(point);
      previous = point;
      travelled = 0;
    } else {
      travelled += segment;
      previous = next;
      index += 1;
    }
  }
  while (result.length < count) {
    result.push(points[points.length - 1]);
  }
  return result;
}

function smooth(points: GlyphPoint[]): GlyphPoint[] {
  return points.map((point, index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    return {
      x: (before.x + point.x + after.x) / 3,
      y: (before.y + point.y + after.y) / 3,
    };
  });
}

export type GlyphFeatures = {
  closedness: number;
  corners: number;
  totalTurn: number;
  signChanges: number;
  pathLength: number;
};

export function glyphFeatures(raw: GlyphPoint[]): GlyphFeatures | null {
  if (raw.length < MIN_POINTS) return null;

  const pathLength = raw.reduce(
    (total, point, index) =>
      index === 0 ? 0 : total + distance(raw[index - 1], point),
    0,
  );
  if (pathLength < MIN_LENGTH) return null;

  const points = smooth(resample(raw, RESAMPLE_POINTS));
  const closedness = distance(points[0], points[points.length - 1]) / pathLength;

  // A closed stroke's start point is often a corner (e.g. the top of a
  // triangle). Include the seam angle by wrapping the loop; open strokes use
  // only the interior points.
  const loop = closedness < 0.35 ? points.slice(0, -1) : points;
  const angles: number[] = [];
  const firstIndex = closedness < 0.35 ? 0 : 1;
  const lastIndex = closedness < 0.35 ? loop.length : loop.length - 1;
  for (let index = firstIndex; index < lastIndex; index += 1) {
    const previous =
      closedness < 0.35
        ? loop[(index - 1 + loop.length) % loop.length]
        : loop[index - 1];
    const current = loop[index];
    const next =
      closedness < 0.35
        ? loop[(index + 1) % loop.length]
        : loop[index + 1];
    const ax = current.x - previous.x;
    const ay = current.y - previous.y;
    const bx = next.x - current.x;
    const by = next.y - current.y;
    angles.push(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  }

  const cornerAngles: number[] = [];
  let cornerIndex = -CORNER_MERGE - 1;
  let totalTurn = 0;
  angles.forEach((angle, index) => {
    totalTurn += Math.abs(angle);
    if (Math.abs(angle) > CORNER_ANGLE) {
      if (index - cornerIndex > CORNER_MERGE) {
        cornerAngles.push(angle);
      } else if (cornerAngles.length > 0) {
        // Keep the sharper member of a merged corner cluster.
        const previous = cornerAngles[cornerAngles.length - 1];
        if (Math.abs(angle) > Math.abs(previous)) {
          cornerAngles[cornerAngles.length - 1] = angle;
        }
      }
      cornerIndex = index;
    }
  });
  const corners = cornerAngles.length;
  let signChanges = 0;
  for (let index = 1; index < cornerAngles.length; index += 1) {
    if (Math.sign(cornerAngles[index]) !== Math.sign(cornerAngles[index - 1])) {
      signChanges += 1;
    }
  }

  return { closedness, corners, totalTurn, signChanges, pathLength };
}

export function recognizeGlyph(raw: GlyphPoint[]): GlyphKind | null {
  const features = glyphFeatures(raw);
  if (!features) return null;
  const { closedness, corners, totalTurn, signChanges } = features;

  if (closedness < 0.25 && corners <= 2 && totalTurn > 4.2) {
    return "circle";
  }
  if (
    closedness < 0.32 &&
    corners >= 3 &&
    corners <= 6 &&
    totalTurn >= 4 &&
    totalTurn <= 9.5 &&
    signChanges <= 1
  ) {
    return "triangle";
  }
  if (
    closedness >= 0.3 &&
    corners >= 2 &&
    corners <= 6 &&
    signChanges >= 1 &&
    totalTurn >= 1.5
  ) {
    return "zigzag";
  }
  return null;
}
