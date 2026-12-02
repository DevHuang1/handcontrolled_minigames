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
  | "meteor";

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

const RESAMPLE_POINTS = 48;
const MIN_POINTS = 10;
const MIN_LENGTH = 0.12;
const CORNER_ANGLE = 0.48;
const CORNER_MERGE = 3;

function distance(a: GlyphPoint, b: GlyphPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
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

function rotatePoints(
  points: ReadonlyArray<GlyphPoint>,
  radians: number,
): GlyphPoint[] {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return points.map((pt) => ({
    x: pt.x * c - pt.y * s,
    y: pt.x * s + pt.y * c,
  }));
}

function meanPathDistance(
  a: ReadonlyArray<GlyphPoint>,
  b: ReadonlyArray<GlyphPoint>,
): number {
  const n = Math.min(a.length, b.length);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    total += distance(a[i], b[i]);
  }
  return total / Math.max(1, n);
}

/**
 * Optimal-angle aligned distance between two normalized paths (closed-form
 * Protractor rotation alignment in O(N) — fast and accurate).
 */
function optimalRotationDistance(
  a: ReadonlyArray<GlyphPoint>,
  b: ReadonlyArray<GlyphPoint>,
): number {
  let num = 0;
  let den = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    num += a[i].x * b[i].y - a[i].y * b[i].x;
    den += a[i].x * b[i].x + a[i].y * b[i].y;
  }
  const angle = Math.atan2(num, den);
  return meanPathDistance(rotatePoints(a, angle), b);
}

function shiftClosed(
  points: ReadonlyArray<GlyphPoint>,
  offset: number,
): GlyphPoint[] {
  const n = points.length;
  const out: GlyphPoint[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = points[(i + offset) % n];
  }
  return out;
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

function buildTemplates(): Record<
  GlyphKind,
  { closed: boolean; paths: GlyphPoint[][] }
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

  const infinityPts: GlyphPoint[] = Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    return {
      x: Math.sin(t),
      y: Math.sin(t) * Math.cos(t),
    };
  });

  const spiralIn: GlyphPoint[] = Array.from({ length: 80 }, (_, i) => {
    const t = i / 79;
    const angle = t * Math.PI * 4.2;
    const r = 1 - t * 0.82;
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
  });
  const spiralOut: GlyphPoint[] = [...spiralIn].reverse();

  return {
    circle: {
      closed: true,
      paths: [normalizePoints(resample(circlePts, RESAMPLE_POINTS))],
    },
    triangle: {
      closed: true,
      paths: [triPts],
    },
    square: {
      closed: true,
      paths: [squarePts],
    },
    zigzag: {
      closed: false,
      paths: [zigzag4, zigzag3],
    },
    infinity: {
      closed: true,
      paths: [normalizePoints(resample(infinityPts, RESAMPLE_POINTS))],
    },
    spiral: {
      closed: false,
      paths: [
        normalizePoints(resample(spiralIn, RESAMPLE_POINTS)),
        normalizePoints(resample(spiralOut, RESAMPLE_POINTS)),
      ],
    },
  };
}

const TEMPLATES = buildTemplates();

function templateError(
  candidateNorm: ReadonlyArray<GlyphPoint>,
  kind: GlyphKind,
): number {
  const entry = TEMPLATES[kind];
  const reversed = [...candidateNorm].reverse();
  let best = Infinity;

  for (const tmpl of entry.paths) {
    if (entry.closed) {
      // Check 8 evenly spaced seam starting offsets in both winding directions
      const step = Math.max(1, Math.floor(RESAMPLE_POINTS / 8));
      for (let off = 0; off < RESAMPLE_POINTS; off += step) {
        const shiftedF = shiftClosed(candidateNorm, off);
        const dF = optimalRotationDistance(shiftedF, tmpl);
        if (dF < best) best = dF;
        const shiftedR = shiftClosed(reversed, off);
        const dR = optimalRotationDistance(shiftedR, tmpl);
        if (dR < best) best = dR;
      }
    } else {
      const dF = optimalRotationDistance(candidateNorm, tmpl);
      if (dF < best) best = dF;
      const dR = optimalRotationDistance(reversed, tmpl);
      if (dR < best) best = dR;
    }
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
  normalizedPoints: GlyphPoint[];
};

export function glyphFeatures(raw: GlyphPoint[]): GlyphFeatures | null {
  if (raw.length < MIN_POINTS) return null;

  const pathLength = pathLengthOf(raw);
  if (pathLength < MIN_LENGTH) return null;

  const points = smooth(smooth(resample(raw, RESAMPLE_POINTS)));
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

  return {
    closedness,
    corners,
    totalTurn,
    signedTurn,
    signChanges,
    pathLength,
    aspectRatio,
    normalizedPoints: normalizePoints(points),
  };
}

export type GlyphMatch = {
  glyph: GlyphKind;
  /** Confidence score in [0, 1]. */
  score: number;
};

/**
 * Classifies a hand- or mouse-drawn stroke into one of the 6 arcane glyphs
 * with a confidence score, returning null for straight lines or scribbles.
 */
export function recognizeGlyphDetailed(raw: GlyphPoint[]): GlyphMatch | null {
  const features = glyphFeatures(raw);
  if (!features) return null;

  const {
    closedness,
    corners,
    totalTurn,
    signedTurn,
    signChanges,
    aspectRatio,
    normalizedPoints,
  } = features;

  // Reject nearly straight lines or flat scribbles immediately.
  if (totalTurn < 1.35 || aspectRatio > 9) return null;

  // 1. Spiral: winds > 1.45 full turns consistently in one direction.
  if (Math.abs(signedTurn) > 8.4 && totalTurn > 8.6) {
    const err = templateError(normalizedPoints, "spiral");
    if (err < 0.78) {
      return { glyph: "spiral", score: Math.max(0.55, Math.min(1, 1 - err * 0.55)) };
    }
  }

  // 2. Figure-8 / Infinity: closed two-lobe loop where opposite windings cancel out.
  if (
    closedness < 0.28 &&
    totalTurn >= 7.2 &&
    Math.abs(signedTurn) < 3.0
  ) {
    const err = templateError(normalizedPoints, "infinity");
    if (err < 0.52) {
      return {
        glyph: "infinity",
        score: Math.max(0.58, Math.min(1, 1 - err * 0.7)),
      };
    }
  }

  // 3. Closed single-loop family: Circle vs Triangle vs Square.
  if (
    closedness < 0.34 &&
    totalTurn >= 4.0 &&
    totalTurn <= 9.8 &&
    Math.abs(signedTurn) >= 3.8 &&
    signChanges <= 1
  ) {
    const errCircle = templateError(normalizedPoints, "circle");
    const errTri = templateError(normalizedPoints, "triangle");
    const errSq = templateError(normalizedPoints, "square");

    // Combine template fit with corner structure so crisp 3-corner triangles,
    // 4-corner squares, and smooth circles never cross-trigger.
    const scoreCircle =
      errCircle + (corners >= 3 ? 0.14 : 0) + (corners >= 4 ? 0.08 : 0);
    const scoreTri =
      errTri + (corners === 3 ? -0.06 : corners < 2 ? 0.18 : corners >= 4 ? 0.08 : 0);
    const scoreSq =
      errSq + (corners === 4 ? -0.07 : corners <= 2 ? 0.18 : corners === 3 ? 0.08 : 0);

    const candidates: { glyph: GlyphKind; cost: number; rawErr: number }[] = [
      { glyph: "circle", cost: scoreCircle, rawErr: errCircle },
      { glyph: "triangle", cost: scoreTri, rawErr: errTri },
      { glyph: "square", cost: scoreSq, rawErr: errSq },
    ];
    candidates.sort((a, b) => a.cost - b.cost);
    const winner = candidates[0];
    if (winner.rawErr < 0.44) {
      return {
        glyph: winner.glyph,
        score: Math.max(0.58, Math.min(1, 1 - winner.rawErr * 1.1)),
      };
    }
  }

  // 4. Zigzag: open stroke with alternating sharp turns (2+ corners, 1+ sign change).
  if (
    closedness >= 0.28 &&
    corners >= 2 &&
    corners <= 7 &&
    signChanges >= 1 &&
    totalTurn >= 1.5
  ) {
    const err = templateError(normalizedPoints, "zigzag");
    if (err < 0.78) {
      return {
        glyph: "zigzag",
        score: Math.max(0.55, Math.min(1, 1 - err * 0.55)),
      };
    }
  }

  return null;
}

export function recognizeGlyph(raw: GlyphPoint[]): GlyphKind | null {
  return recognizeGlyphDetailed(raw)?.glyph ?? null;
}
