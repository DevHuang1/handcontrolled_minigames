import { describe, expect, it } from "vitest";
import {
  faceGeometryFeatures,
  type LandmarkPoint,
} from "./faceGeometry";
import {
  createBlendshapeEmotionTracker,
  valenceArousalFromBlendshapes,
} from "./blendshapeEmotion";

function mesh(points: Record<number, LandmarkPoint>): LandmarkPoint[] {
  const out = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  for (const [index, point] of Object.entries(points)) {
    out[Number(index)] = point;
  }
  return out;
}

const NEUTRAL = mesh({
  33: { x: 0.35, y: 0.5 },
  133: { x: 0.45, y: 0.5 },
  159: { x: 0.4, y: 0.48 },
  145: { x: 0.4, y: 0.52 },
  362: { x: 0.55, y: 0.5 },
  263: { x: 0.65, y: 0.5 },
  386: { x: 0.6, y: 0.48 },
  374: { x: 0.6, y: 0.52 },
  105: { x: 0.4, y: 0.4 },
  334: { x: 0.6, y: 0.4 },
  55: { x: 0.47, y: 0.42 },
  285: { x: 0.53, y: 0.42 },
  61: { x: 0.42, y: 0.65 },
  291: { x: 0.58, y: 0.65 },
  13: { x: 0.5, y: 0.63 },
  14: { x: 0.5, y: 0.65 },
});

function replace(
  base: LandmarkPoint[],
  points: Record<number, LandmarkPoint>,
): LandmarkPoint[] {
  const out = base.map((p) => ({ ...p }));
  for (const [index, point] of Object.entries(points)) {
    out[Number(index)] = point;
  }
  return out;
}

describe("landmark geometry", () => {
  it("ignores sparse 68-point landmarks", () => {
    expect(faceGeometryFeatures(Array.from({ length: 68 }, () => ({ x: 0, y: 0 })))).toEqual({
      geoEyeOpen: 0,
      geoBrowRaise: 0,
      geoBrowFurrow: 0,
      geoMouthDrop: 0,
    });
    expect(faceGeometryFeatures(null)).toEqual({
      geoEyeOpen: 0,
      geoBrowRaise: 0,
      geoBrowFurrow: 0,
      geoMouthDrop: 0,
    });
  });

  it("increases eye openness when the eyelids separate", () => {
    const neutral = faceGeometryFeatures(NEUTRAL);
    const wide = faceGeometryFeatures(
      replace(NEUTRAL, {
        159: { x: 0.4, y: 0.45 },
        145: { x: 0.4, y: 0.55 },
        386: { x: 0.6, y: 0.45 },
        374: { x: 0.6, y: 0.55 },
      }),
    );
    expect(wide.geoEyeOpen).toBeGreaterThan(neutral.geoEyeOpen);
  });

  it("increases brow lift when the eyebrows move away from the eyes", () => {
    const neutral = faceGeometryFeatures(NEUTRAL);
    const raised = faceGeometryFeatures(
      replace(NEUTRAL, {
        105: { x: 0.4, y: 0.34 },
        334: { x: 0.6, y: 0.34 },
      }),
    );
    expect(raised.geoBrowRaise).toBeGreaterThan(neutral.geoBrowRaise);
  });

  it("increases inner-brow furrow when the inner brows move closer", () => {
    const neutral = faceGeometryFeatures(NEUTRAL);
    const furrowed = faceGeometryFeatures(
      replace(NEUTRAL, {
        55: { x: 0.48, y: 0.42 },
        285: { x: 0.52, y: 0.42 },
      }),
    );
    expect(furrowed.geoBrowFurrow).toBeGreaterThan(neutral.geoBrowFurrow);
  });

  it("increases mouth-corner drop when the corners fall below the lip centre", () => {
    const neutral = faceGeometryFeatures(NEUTRAL);
    const frown = faceGeometryFeatures(
      replace(NEUTRAL, {
        61: { x: 0.42, y: 0.68 },
        291: { x: 0.58, y: 0.68 },
      }),
    );
    expect(frown.geoMouthDrop).toBeGreaterThan(neutral.geoMouthDrop);
  });

  it("returns sane 0..1 values for a normal face", () => {
    const values = faceGeometryFeatures(NEUTRAL);
    for (const value of Object.values(values)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(values.geoEyeOpen).toBeGreaterThan(0.2);
    expect(values.geoBrowRaise).toBeGreaterThan(0.1);
    expect(values.geoBrowFurrow).toBeGreaterThan(0.5);
  });

  it("supplements the blendshape reading with tension geometry", () => {
    const tense = replace(NEUTRAL, {
      55: { x: 0.48, y: 0.42 },
      285: { x: 0.52, y: 0.42 },
      105: { x: 0.4, y: 0.36 },
      334: { x: 0.6, y: 0.36 },
      61: { x: 0.42, y: 0.68 },
      291: { x: 0.58, y: 0.68 },
    });
    const neutralReading = valenceArousalFromBlendshapes([], NEUTRAL);
    const tenseReading = valenceArousalFromBlendshapes([], tense);
    expect(tenseReading.valence).toBeLessThan(neutralReading.valence);
    expect(tenseReading.arousal).toBeGreaterThan(neutralReading.arousal);
  });

  it("calibrates geometry against the resting face before classifying", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update([], NEUTRAL);
    tracker.update([], NEUTRAL);
    const neutralReading = tracker.update([], NEUTRAL);
    const tense = replace(NEUTRAL, {
      55: { x: 0.48, y: 0.42 },
      285: { x: 0.52, y: 0.42 },
      61: { x: 0.42, y: 0.68 },
      291: { x: 0.58, y: 0.68 },
    });
    // Median-of-3 needs more than one tense frame to replace two neutral ones.
    let tenseReading = tracker.update([], tense);
    tenseReading = tracker.update([], tense);
    tenseReading = tracker.update([], tense);
    expect(neutralReading.valence).toBeCloseTo(0, 5);
    expect(tenseReading.features.geoBrowFurrow).toBeGreaterThan(0);
    expect(tenseReading.valence).toBeLessThan(neutralReading.valence);
  });
});
