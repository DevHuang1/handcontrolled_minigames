/**
 * High-accuracy hybrid shape recognition for the Wand Duel.
 *
 * Combines isotropic arc-length resampling, multi-pass smoothing, geometric
 * feature invariants (winding number, closedness, corner structure), and
 * direction/rotation-invariant normalized template matching ($1-style point
 * cloud distance) across 6 distinct arcane glyphs:
 *
 *   - circle   -> Shield (absorbs next incoming spell)
 *   - triangle -> Fire Bolt (fast 12 dmg)
 *   - square   -> Frost Nova (15 dmg, shatters shields for 6 chip dmg)
 *   - zigzag   -> Lightning (heavy 20 dmg)
 *   - infinity -> Arcane Heal (+16 HP)
 *   - spiral   -> Meteor Storm (massive 26 dmg)
 *
 * Hand-drawn glyphs are rarely perfect, so recognition also tries lightly
 * trimmed stroke variants (removing start/end tails and overshoot), compares
 * against generous template variants (ellipses, rounded triangles/squares,
 * outward spirals), and accepts incomplete-but-recognisable shapes.
 *
 * Pure and unit-testable; feed isotropic or pixel-space points.
 */

export type GlyphKind =
  | "circle"
  | "triangle"
  | "square"
  | "zigzag"
  | "infinity"
  | "spiral";

export type SpellKind =
  | "shield"
  | "bolt"
  | "frost"
  | "lightning"
  | "heal"
  | "meteor"
  | "reflect"
  | "drain"
  | "solar"
  | "surge"
  | "void"
  | "phoenix";

export type GlyphPoint = { x: number; y: number };

export const GLYPHS: {
  id: GlyphKind;
  label: string;
  emoji: string;
  spell: SpellKind;
  color: string;
  blurb: string;
}[] = [
  {
    id: "circle",
    label: "Circle",
    emoji: "🛡️",
    spell: "shield",
    color: "#38bdf8",
    blurb: "Raise a shield that absorbs the next spell.",
  },
  {
    id: "triangle",
    label: "Triangle",
    emoji: "🔥",
    spell: "bolt",
    color: "#f59e0b",
    blurb: "Hurl a fast fire bolt for 12 damage.",
  },
  {
    id: "square",
    label: "Square",
    emoji: "❄️",
    spell: "frost",
    color: "#67e8f9",
    blurb: "Launch a frost nova for 15 damage (pierces shields for 6).",
  },
  {
    id: "zigzag",
    label: "Zigzag",
    emoji: "🌩️",
    spell: "lightning",
    color: "#a78bfa",
    blurb: "Call chain lightning for 20 damage.",
  },
  {
    id: "infinity",
    label: "Figure-8",
    emoji: "✨",
    spell: "heal",
    color: "#34d399",
    blurb: "Draw ∞ to restore +16 HP.",
  },
  {
    id: "spiral",
    label: "Spiral",
    emoji: "☄️",
    spell: "meteor",
    color: "#fb7185",
    blurb: "Draw a swirl to call a meteor for 26 damage.",
  },
];

const RESAMPLE_POINTS = 64;
const MIN_POINTS = 8;
const MIN_LENGTH = 0.09;
const CORNER_ANGLE = 0.48;
const CORNER_MERGE = 3;

function distance(a: GlyphPoint, b: GlyphPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function pathLengthOf(points: ReadonlyArray<GlyphPoint>): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distance(points[i - 1], points[i]);
  }
  return total;
}

function resample(points: ReadonlyArray<GlyphPoint>, count: number): GlyphPoint[] {
  const pathLength = pathLengthOf(points);
  if (pathLength === 0) return points.slice(0, count);
  const step = pathLength / (count - 1);
  const result: GlyphPoint[] = [{ x: points[0].x, y: points[0].y }];
  let previous = points[0];
  let index = 1;
  let travelled = 0;

  while (index < points.length && result.length < count) {
    const next = points[index];
    const segment = distance(previous, next);
    if (segment > 1e-9 && travelled + segment >= step) {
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
    const last = points[points.length - 1];
    result.push({ x: last.x, y: last.y });
  }
  return result;
}

function smooth(points: ReadonlyArray<GlyphPoint>): GlyphPoint[] {
  return points.map((point, index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    return {
      x: (before.x + point.x * 2 + after.x) / 4,
      y: (before.y + point.y * 2 + after.y) / 4,
    };
  });
}

function normalizePoints(points: ReadonlyArray<GlyphPoint>): GlyphPoint[] {
  let cx = 0;
  let cy = 0;
  for (const pt of points) {
    cx += pt.x;
    cy += pt.y;
  }
  cx /= Math.max(1, points.length);
  cy /= Math.max(1, points.length);

  let rms = 0;
  for (const pt of points) {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    rms += dx * dx + dy * dy;
  }
  const scale = Math.sqrt(rms / Math.max(1, points.length)) || 1;
  return points.map((pt) => ({
    x: (pt.x - cx) / scale,
    y: (pt.y - cy) / scale,
  }));
}

/**
 * Optimal-angle aligned distance between two normalized paths (closed-form
 * Protractor rotation alignment). Works on a cyclic shift and/or reversed
 * traversal without allocating intermediate arrays, which keeps live preview
 * recognition cheap.
 */
function alignedPathDistance(
  candidate: ReadonlyArray<GlyphPoint>,
  template: ReadonlyArray<GlyphPoint>,
  reversed: boolean,
  offset: number,
  closed: boolean,
): number {
  const n = Math.min(candidate.length, template.length);
  if (n === 0) return Infinity;
  const length = candidate.length;
  const normalizeIndex = (index: number): number =>
    ((index % length) + length) % length;
  const startIndex = closed
    ? normalizeIndex(offset)
    : reversed
      ? n - 1
      : 0;
  const step = closed ? (reversed ? -1 : 1) : reversed ? -1 : 1;

  let num = 0;
  let den = 0;
  let index = startIndex;
  for (let i = 0; i < n; i += 1) {
    const point = candidate[index];
    const target = template[i];
    num += point.x * target.y - point.y * target.x;
    den += point.x * target.x + point.y * target.y;
    index = closed ? normalizeIndex(index + step) : index + step;
  }
  const angle = Math.atan2(num, den);
  const c = Math.cos(angle);
  const s = Math.sin(angle);

  let total = 0;
  index = startIndex;
  for (let i = 0; i < n; i += 1) {
    const point = candidate[index];
    const target = template[i];
    const x = point.x * c - point.y * s;
    const y = point.x * s + point.y * c;
    const dx = x - target.x;
    const dy = y - target.y;
    total += Math.sqrt(dx * dx + dy * dy);
    index = closed ? normalizeIndex(index + step) : index + step;
  }
  return total / Math.max(1, n);
}

function makePolylineTemplate(
  vertices: ReadonlyArray<GlyphPoint>,
): GlyphPoint[] {
  const dense: GlyphPoint[] = [];
  for (let i = 0; i < vertices.length - 1; i += 1) {
    const a = vertices[i];
    const b = vertices[i + 1];
    for (let s = 0; s < 16; s += 1) {
      const t = s / 16;
      dense.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  dense.push(vertices[vertices.length - 1]);
  return normalizePoints(resample(dense, RESAMPLE_POINTS));
}

/**
 * Builds a closed polygon with rounded corners. `roundness` is the fraction of
 * the shorter adjacent edge replaced by a quadratic curve; 0 is sharp, 1 is
 * very rounded.
 */
function makeRoundedPolylineTemplate(
  vertices: ReadonlyArray<GlyphPoint>,
  roundness: number,
): GlyphPoint[] {
  const n = vertices.length;
  const corners = vertices.map((curr, i) => {
    const prev = vertices[(i - 1 + n) % n];
    const next = vertices[(i + 1) % n];
    const prevLen = distance(prev, curr) || 1;
    const nextLen = distance(curr, next) || 1;
    const trim = Math.min(prevLen, nextLen) * roundness * 0.5;
    return {
      start: {
        x: curr.x + ((prev.x - curr.x) / prevLen) * trim,
        y: curr.y + ((prev.y - curr.y) / prevLen) * trim,
      },
      control: curr,
      end: {
        x: curr.x + ((next.x - curr.x) / nextLen) * trim,
        y: curr.y + ((next.y - curr.y) / nextLen) * trim,
      },
    };
  });

  const dense: GlyphPoint[] = [];
  for (let i = 0; i < n; i += 1) {
    const corner = corners[i];
    const previousEnd = corners[(i - 1 + n) % n].end;
    for (let s = 0; s < 8; s += 1) {
      const t = s / 8;
      dense.push({
        x: previousEnd.x + (corner.start.x - previousEnd.x) * t,
        y: previousEnd.y + (corner.start.y - previousEnd.y) * t,
      });
    }
    for (let s = 0; s < 12; s += 1) {
      const t = s / 12;
      const u = 1 - t;
      dense.push({
        x:
          u * u * corner.start.x +
          2 * u * t * corner.control.x +
          t * t * corner.end.x,
        y:
          u * u * corner.start.y +
          2 * u * t * corner.control.y +
          t * t * corner.end.y,
      });
    }
  }
  return normalizePoints(resample(dense, RESAMPLE_POINTS));
}

function makeEllipseTemplate(
  xRadius: number,
  yRadius = 1,
  samples = 97,
): GlyphPoint[] {
  const points: GlyphPoint[] = Array.from({ length: samples }, (_, i) => {
    const angle = (i / (samples - 1)) * Math.PI * 2;
    return { x: Math.cos(angle) * xRadius, y: Math.sin(angle) * yRadius };
  });
  return normalizePoints(resample(points, RESAMPLE_POINTS));
}

/** An intentionally open circular arc, for hand-drawn circles that stop short. */
function makeCircleArcTemplate(sweep: number): GlyphPoint[] {
  const points: GlyphPoint[] = Array.from({ length: 97 }, (_, i) => {
    const angle = (i / 96) * sweep;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  });
  return normalizePoints(resample(points, RESAMPLE_POINTS));
}

/**
 * Superellipse templates interpolate between a circle (power 1) and a square
 * (power → 0). These match hand-drawn squares whose corners have been rounded
 * off, without needing a perfectly straight-edged square.
 */
function makeSuperEllipseTemplate(power: number): GlyphPoint[] {
  const points: GlyphPoint[] = Array.from({ length: 97 }, (_, i) => {
    const angle = (i / 96) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return {
      x: Math.sign(c) * Math.pow(Math.abs(c), power),
      y: Math.sign(s) * Math.pow(Math.abs(s), power),
    };
  });
  return normalizePoints(resample(points, RESAMPLE_POINTS));
}

function makeInfinityTemplate(
  xRadius: number,
  yRadius: number,
): GlyphPoint[] {
  const points: GlyphPoint[] = Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    return { x: Math.sin(t) * xRadius, y: Math.sin(t) * Math.cos(t) * yRadius };
  });
  return normalizePoints(resample(points, RESAMPLE_POINTS));
}

function makeSpiralTemplate(
  turns: number,
  outward: boolean,
  samples = 90,
): GlyphPoint[] {
  const points: GlyphPoint[] = Array.from({ length: samples }, (_, i) => {
    const t = i / (samples - 1);
    const angle = t * Math.PI * 2 * turns;
    const radius = outward ? 0.18 + t * 0.82 : 1 - t * 0.82;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  return normalizePoints(resample(points, RESAMPLE_POINTS));
}

function buildTemplates(): Record<
  GlyphKind,
  { closed: boolean; paths: GlyphPoint[][]; openPaths?: GlyphPoint[][] }
> {
  const circlePts: GlyphPoint[] = Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * Math.PI * 2;
    return { x: Math.cos(a), y: Math.sin(a) };
  });

  const triPts = makePolylineTemplate([
    { x: 0, y: -1 },
    { x: -0.92, y: 0.72 },
    { x: 0.92, y: 0.72 },
    { x: 0, y: -1 },
  ]);

  const squarePts = makePolylineTemplate([
    { x: -1, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: -1 },
  ]);

  const rectanglePts = makePolylineTemplate([
    { x: -1.3, y: -0.85 },
    { x: 1.3, y: -0.85 },
    { x: 1.3, y: 0.85 },
    { x: -1.3, y: 0.85 },
    { x: -1.3, y: -0.85 },
  ]);

  const zigzag4 = makePolylineTemplate([
    { x: -1, y: 0.45 },
    { x: -0.45, y: -0.55 },
    { x: 0.05, y: 0.45 },
    { x: 0.55, y: -0.55 },
    { x: 1, y: 0.45 },
  ]);
  const zigzag3 = makePolylineTemplate([
    { x: -1, y: -0.5 },
    { x: 0.4, y: -0.5 },
    { x: -0.4, y: 0.5 },
    { x: 1, y: 0.5 },
  ]);

  return {
    circle: {
      closed: true,
      paths: [
        normalizePoints(resample(circlePts, RESAMPLE_POINTS)),
        makeEllipseTemplate(1.5),
      ],
      openPaths: [
        makeCircleArcTemplate(Math.PI * 1.5),
        makeCircleArcTemplate(Math.PI * 1.7),
        makeCircleArcTemplate(Math.PI * 1.85),
      ],
    },
    triangle: {
      closed: true,
      paths: [
        triPts,
        makeRoundedPolylineTemplate(
          [
            { x: 0, y: -1 },
            { x: -0.92, y: 0.72 },
            { x: 0.92, y: 0.72 },
          ],
          0.85,
        ),
        makeRoundedPolylineTemplate(
          [
            { x: 0, y: -1 },
            { x: -1.15, y: 0.65 },
            { x: 1.15, y: 0.65 },
          ],
          0.85,
        ),
        makeRoundedPolylineTemplate(
          [
            { x: 0, y: -1 },
            { x: -1.3, y: 0.65 },
            { x: 1.3, y: 0.65 },
          ],
          0.6,
        ),
      ],
    },
    square: {
      closed: true,
      paths: [
        squarePts,
        rectanglePts,
        makeSuperEllipseTemplate(0.72),
        makeSuperEllipseTemplate(0.38),
      ],
    },
    zigzag: {
      closed: false,
      paths: [zigzag4, zigzag3],
    },
    infinity: {
      closed: true,
      paths: [makeInfinityTemplate(1, 0.5), makeInfinityTemplate(1, 0.8)],
    },
    spiral: {
      closed: false,
      paths: [
        makeSpiralTemplate(2.8, false),
        makeSpiralTemplate(2.8, true),
        makeSpiralTemplate(2.2, false),
        makeSpiralTemplate(2.2, true),
        makeSpiralTemplate(1.4, false),
        makeSpiralTemplate(1.4, true),
      ],
    },
  };
}

const TEMPLATES = buildTemplates();

function templateError(
  candidateNorm: ReadonlyArray<GlyphPoint>,
  kind: GlyphKind,
  includeOpenPaths = true,
): number {
  const entry = TEMPLATES[kind];
  let best = Infinity;

  for (const tmpl of entry.paths) {
    if (entry.closed) {
      // Search every seam offset in both winding directions. This is more
      // forgiving of hand-drawn strokes that start at an awkward point.
      for (let off = 0; off < candidateNorm.length; off += 1) {
        const dF = alignedPathDistance(
          candidateNorm,
          tmpl,
          false,
          off,
          true,
        );
        if (dF < best) best = dF;
        const dR = alignedPathDistance(candidateNorm, tmpl, true, off, true);
        if (dR < best) best = dR;
      }
    } else {
      const dF = alignedPathDistance(candidateNorm, tmpl, false, 0, false);
      if (dF < best) best = dF;
      const dR = alignedPathDistance(candidateNorm, tmpl, true, 0, false);
      if (dR < best) best = dR;
    }
  }
  for (const tmpl of includeOpenPaths ? (entry.openPaths ?? []) : []) {
    const dF = alignedPathDistance(candidateNorm, tmpl, false, 0, false);
    if (dF < best) best = dF;
    const dR = alignedPathDistance(candidateNorm, tmpl, true, 0, false);
    if (dR < best) best = dR;
  }
  return best;
}

export type GlyphFeatures = {
  closedness: number;
  corners: number;
  totalTurn: number;
  signedTurn: number;
  signChanges: number;
  pathLength: number;
  aspectRatio: number;
  /** Coefficient of variation of point radii around the centroid. */
  radialVariation: number;
  /** Fraction of total turning concentrated in the 4 sharpest joints. */
  turnConcentration: number;
  /** Direction changes between significant curvature samples. */
  curvatureSignChanges: number;
  normalizedPoints: GlyphPoint[];
};

export function glyphFeatures(raw: GlyphPoint[]): GlyphFeatures | null {
  const cleaned: GlyphPoint[] = [];
  for (const point of raw) {
    const previous = cleaned[cleaned.length - 1];
    if (!previous || distance(previous, point) > 1e-6) {
      cleaned.push(point);
    }
  }
  if (cleaned.length < MIN_POINTS) return null;

  const pathLength = pathLengthOf(cleaned);
  if (pathLength < MIN_LENGTH) return null;

  const points = smooth(smooth(resample(cleaned, RESAMPLE_POINTS)));
  const closedness = distance(points[0], points[points.length - 1]) / pathLength;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const bw = Math.max(1e-5, maxX - minX);
  const bh = Math.max(1e-5, maxY - minY);
  const aspectRatio = Math.max(bw / bh, bh / bw);

  const isClosed = closedness < 0.35;
  const loop = isClosed ? points.slice(0, -1) : points;
  const angles: number[] = [];
  const firstIndex = isClosed ? 0 : 1;
  const lastIndex = isClosed ? loop.length : loop.length - 1;
  for (let index = firstIndex; index < lastIndex; index += 1) {
    const previous = isClosed
      ? loop[(index - 1 + loop.length) % loop.length]
      : loop[index - 1];
    const current = loop[index];
    const next = isClosed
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
  let signedTurn = 0;
  angles.forEach((angle, index) => {
    totalTurn += Math.abs(angle);
    signedTurn += angle;
    if (Math.abs(angle) > CORNER_ANGLE) {
      if (index - cornerIndex > CORNER_MERGE) {
        cornerAngles.push(angle);
      } else if (cornerAngles.length > 0) {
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

  // A rounded zigzag may spread each corner over several samples, so the
  // merged corner list can miss it. Count alternations between significant
  // curvature samples as a second, more forgiving signal.
  let curvatureSignChanges = 0;
  let previousCurvatureSign = 0;
  for (const angle of angles) {
    if (Math.abs(angle) < 0.1) continue;
    const sign = Math.sign(angle);
    if (previousCurvatureSign !== 0 && sign !== previousCurvatureSign) {
      curvatureSignChanges += 1;
    }
    previousCurvatureSign = sign;
  }

  const normalizedPoints = normalizePoints(points);
  const radii = normalizedPoints.map((pt) =>
    Math.sqrt(pt.x * pt.x + pt.y * pt.y),
  );
  const meanRadius =
    radii.reduce((total, radius) => total + radius, 0) /
    Math.max(1, radii.length);
  const radialVariation =
    Math.sqrt(
      radii.reduce(
        (total, radius) => total + (radius - meanRadius) ** 2,
        0,
      ) / Math.max(1, radii.length),
    ) / Math.max(1e-6, meanRadius);

  const absAngles = angles.map(Math.abs).sort((a, b) => b - a);
  const sharpest = absAngles
    .slice(0, 4)
    .reduce((total, angle) => total + angle, 0);
  const turnConcentration =
    totalTurn > 1e-6 ? Math.min(1, sharpest / totalTurn) : 0;

  return {
    closedness,
    corners,
    totalTurn,
    signedTurn,
    signChanges,
    pathLength,
    aspectRatio,
    radialVariation,
    turnConcentration,
    curvatureSignChanges,
    normalizedPoints,
  };
}

type StrokeVariant = {
  points: GlyphPoint[];
  /** Small preference for the original stroke when fits are otherwise equal. */
  cost: number;
};

const TRIM_VARIANTS: ReadonlyArray<{
  start: number;
  end: number;
  cost: number;
}> = [
  { start: 0, end: 0, cost: 0 },
  // Tails and overshoots are usually at the end of a hand-drawn glyph.
  { start: 0, end: 0.08, cost: 0.008 },
  { start: 0, end: 0.16, cost: 0.016 },
  // Some strokes start with a hook before the intended glyph begins.
  { start: 0.08, end: 0, cost: 0.008 },
  { start: 0.12, end: 0, cost: 0.012 },
  // A little of both handles wobbling entry/exit points.
  { start: 0.08, end: 0.08, cost: 0.016 },
];

const STROKE_DENSITY = 96;

function strokeVariants(raw: ReadonlyArray<GlyphPoint>): StrokeVariant[] {
  if (raw.length < MIN_POINTS) return [];
  const dense = resample(raw, STROKE_DENSITY);
  const variants: StrokeVariant[] = [];
  for (const trim of TRIM_VARIANTS) {
    const start = Math.round(trim.start * STROKE_DENSITY);
    const end = STROKE_DENSITY - Math.round(trim.end * STROKE_DENSITY);
    if (end - start < MIN_POINTS) continue;
    variants.push({ points: dense.slice(start, end), cost: trim.cost });
  }
  return variants;
}

export type GlyphMatch = {
  glyph: GlyphKind;
  /** Confidence score in [0, 1]. */
  score: number;
};

type ClassifiedGlyph = {
  glyph: GlyphKind;
  rawError: number;
};

/**
 * Converts geometric features + template fits into one plausible glyph.
 * A shape is only accepted when its structure and its best template fit both
 * make sense, so lines, V-shapes and scribbles still fail.
 */
function classifyFeatures(features: GlyphFeatures): ClassifiedGlyph | null {
  const {
    closedness,
    corners,
    totalTurn,
    signedTurn,
    signChanges,
    aspectRatio,
    radialVariation,
    turnConcentration,
    curvatureSignChanges,
    normalizedPoints,
  } = features;

  // Reject nearly straight lines or extremely flat scribbles immediately.
  if (totalTurn < 1.2 || aspectRatio > 12) return null;

  const allowCircleArcs =
    closedness >= 0.2 && turnConcentration < 0.45;
  const errors: Record<GlyphKind, number> = {
    circle: templateError(normalizedPoints, "circle", allowCircleArcs),
    triangle: templateError(normalizedPoints, "triangle"),
    square: templateError(normalizedPoints, "square"),
    zigzag: templateError(normalizedPoints, "zigzag"),
    infinity: templateError(normalizedPoints, "infinity"),
    spiral: templateError(normalizedPoints, "spiral"),
  };

  const options: ClassifiedGlyph[] = [];

  // Spiral: more than a full turn in a consistent winding direction.
  if (
    Math.abs(signedTurn) >= 6.6 &&
    totalTurn >= 7.2 &&
    errors.spiral < 0.8
  ) {
    options.push({ glyph: "spiral", rawError: errors.spiral });
  }

  // Figure-8: two opposing lobes cancel most of the winding. A genuinely
  // open wavy line (e.g. a rounded zigzag) is not a figure-8.
  if (
    closedness < 0.5 &&
    totalTurn >= 6.4 &&
    Math.abs(signedTurn) <= Math.max(3.2, totalTurn * 0.6) &&
    errors.infinity < 0.62
  ) {
    options.push({ glyph: "infinity", rawError: errors.infinity });
  }

  // Closed single-loop family: circle vs triangle vs square. The extra
  // tolerance for closedness/lower turning accepts gaps and rounded corners
  // left by imperfect hand-drawn loops. Multi-turn strokes are left to the
  // spiral recogniser instead of being squeezed into a circle.
  if (
    Math.abs(signedTurn) < 7.0 &&
    closedness < 0.62 &&
    totalTurn >= 3.6 &&
    aspectRatio < 6
  ) {
    const roundShapePenalty = turnConcentration < 0.13 ? 0.1 : 0;
    const radialShapePenalty = radialVariation < 0.15 ? 0.1 : 0;
    const family = [
      { glyph: "circle" as GlyphKind, cost: errors.circle },
      {
        glyph: "triangle" as GlyphKind,
        cost: errors.triangle + roundShapePenalty + radialShapePenalty,
      },
      {
        glyph: "square" as GlyphKind,
        cost: errors.square + roundShapePenalty,
      },
    ].sort((a, b) => a.cost - b.cost);
    const winner = family[0];
    const error = errors[winner.glyph];
    if (error < 0.42) {
      options.push({ glyph: winner.glyph, rawError: error });
    }
  }

  // Zigzag: open stroke with alternating sharp turns. Rounded corners are
  // accepted via the curvature alternation signal.
  if (
    totalTurn >= 1.7 &&
    (signChanges >= 1 || curvatureSignChanges >= 1) &&
    (corners >= 2 || turnConcentration >= 0.2) &&
    errors.zigzag < 0.55
  ) {
    options.push({ glyph: "zigzag", rawError: errors.zigzag });
  }

  if (options.length === 0) return null;
  options.sort((a, b) => a.rawError - b.rawError);
  return options[0];
}

function scoreForError(error: number): number {
  return Math.max(0.55, Math.min(1, 1 - error));
}

/**
 * Classifies a hand- or mouse-drawn stroke into one of the 6 arcane glyphs
 * with a confidence score, returning null for straight lines or scribbles.
 *
 * Hand-drawn strokes are matched against several trimmed variants so a small
 * hook, overshoot, or gap at the start/end does not stop a spell from being
 * recognised.
 */
export function recognizeGlyphDetailed(raw: GlyphPoint[]): GlyphMatch | null {
  let best: { glyph: GlyphKind; rawError: number; cost: number } | null = null;

  for (const variant of strokeVariants(raw)) {
    const features = glyphFeatures(variant.points);
    if (!features) continue;
    const match = classifyFeatures(features);
    if (!match) continue;
    const cost = match.rawError + variant.cost;
    if (!best || cost < best.cost) {
      best = {
        glyph: match.glyph,
        rawError: match.rawError,
        cost,
      };
    }
    // A clean, confident match doesn't need the more expensive trim variants.
    if (variant.cost === 0 && match.rawError < 0.09) break;
  }

  if (!best) return null;
  return { glyph: best.glyph, score: scoreForError(best.rawError) };
}

export function recognizeGlyph(raw: GlyphPoint[]): GlyphKind | null {
  return recognizeGlyphDetailed(raw)?.glyph ?? null;
}
