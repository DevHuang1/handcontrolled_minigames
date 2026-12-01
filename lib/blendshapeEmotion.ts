/**
 * Valence/arousal emotion backend based on MediaPipe FaceLandmarker
 * blendshapes (@mediapipe/tasks-vision).
 *
 * The seven-class FaceExpressionNet cannot express where a face sits on the
 * arousal axis, which is exactly what separates Calm (low arousal), Neutral
 * (moderate-low), Focused (moderate-high) and Stressed (high). The 52-face
 * blendshapes give direct anatomical access to that axis:
 *
 *   valence ≈ smiling − frowning − brow-lowering − nose-sneer
 *   arousal ≈ brow-down + eye-widen + jaw-open + brow-raise + mouth-stretch
 *
 * A (valence, arousal) reading is then scored against per-emotion prototype
 * points on the Russell circumplex with Gaussian kernels, producing smooth
 * scores for all six game emotions (usable directly by the UI bars).
 *
 * Live webcam scores are never absolute: resting faces have nonzero
 * blendshape values that vary with lighting, camera angle and the person's
 * neutral expression. `createBlendshapeEmotionTracker` therefore (1) subtracts
 * an adaptive resting-face baseline, (2) smooths valence/arousal over time and
 * (3) applies label hysteresis so a stable expression does not flicker between
 * neighbouring emotions. The pure helpers remain stateless and unit-testable.
 */

import {
  pickEmotion,
  pickStableEmotion,
  type EmotionScores,
} from "./emotionClassifier";
import type { EmotionLabel } from "./engineProfiles";
import {
  emptyFaceGeometry,
  faceGeometryFeatures,
  FACE_GEOMETRY_KEYS,
  type FaceGeometryFeatures,
  type LandmarkPoint,
} from "./faceGeometry";

export type BlendshapeCategory = { categoryName: string; score: number };

/** Tunable anatomical mixers. Kept exported for tests and tuning. */
export const BLENDSHAPE_WEIGHTS = {
  smileValence: 1,
  frownValence: -0.9,
  // Brow lowering is primarily a concentration cue, not a negative one. Give
  // it only a small negative valence and let the worry cues below distinguish
  // focused concentration from stress.
  browDownValence: -0.2,
  // Inner-brow raise is the "worry" cue (sadness/distress) and is anatomically
  // distinct from outer-brow raise (surprise), which the previous mix missed.
  // It is the strongest positive discriminator between stress and focused
  // concentration, so it carries more negative valence than the other cues.
  browInnerUpValence: -0.5,
  sneerValence: -0.45,
  // Pressed lips are a reliable tension cue and co-occur with a furrowed brow
  // in stress, so they need more negative weight than plain concentration.
  mouthPressValence: -0.3,
  smileArousal: 0.2,
  // Concentration cues (brow furrow, eyelid narrowing, lip press) need more
  // weight than the earlier mix so a genuinely focused face clears the
  // neutral band instead of reading as "blank".
  browDownArousal: 0.9,
  eyeWideArousal: 0.7,
  jawOpenArousal: 0.45,
  browRaiseArousal: 0.3,
  mouthStretchArousal: 0.15,
  mouthPressArousal: 0.5,
  eyeSquintArousal: 0.5,
  cheekSquintArousal: 0.25,
  // Landmark geometry supplements the blendshapes. It is intentionally
  // lower-weighted: blendshapes are the trained signal, while geometry adds
  // robustness when they are noisy or less responsive for one face.
  geoEyeOpenArousal: 0.2,
  geoBrowRaiseValence: -0.2,
  geoBrowRaiseArousal: 0.2,
  geoBrowFurrowValence: -0.3,
  geoBrowFurrowArousal: 0.25,
  geoMouthDropValence: -0.35,
  geoMouthDropArousal: 0.15,
} as const;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function avg(byName: Map<string, number>, names: string[]): number {
  let total = 0;
  for (const n of names) total += byName.get(n) ?? 0;
  return total / names.length;
}

/** Per-feature averages over left/right blendshape pairs (each 0..1). */
export type BlendshapeFeatureAverages = {
  mouthSmile: number;
  mouthFrown: number;
  browDown: number;
  noseSneer: number;
  eyeWide: number;
  jawOpen: number;
  browRaise: number;
  mouthStretch: number;
  mouthPress: number;
  mouthPucker: number;
  eyeSquint: number;
  cheekSquint: number;
  browInnerUp: number;
} & FaceGeometryFeatures;

export const BLENDSHAPE_FEATURE_KEYS = [
  "mouthSmile",
  "mouthFrown",
  "browDown",
  "noseSneer",
  "eyeWide",
  "jawOpen",
  "browRaise",
  "mouthStretch",
  "mouthPress",
  "mouthPucker",
  "eyeSquint",
  "cheekSquint",
  "browInnerUp",
  ...FACE_GEOMETRY_KEYS,
] as const satisfies readonly (keyof BlendshapeFeatureAverages)[];

/**
 * A person's resting-face blendshape levels. Subtracting it removes camera-,
 * lighting- and face-shape bias so the classifier sees expression *changes*
 * instead of absolute channel values.
 */
export type BlendshapeBaseline = Record<keyof BlendshapeFeatureAverages, number>;

export function emptyBlendshapeBaseline(): BlendshapeBaseline {
  return {
    mouthSmile: 0,
    mouthFrown: 0,
    browDown: 0,
    noseSneer: 0,
    eyeWide: 0,
    jawOpen: 0,
    browRaise: 0,
    mouthStretch: 0,
    mouthPress: 0,
    mouthPucker: 0,
    eyeSquint: 0,
    cheekSquint: 0,
    browInnerUp: 0,
    ...emptyFaceGeometry(),
  };
}

/**
 * Averages the left/right blendshape pairs into named anatomical features.
 * Single source of truth for the classifier, the adaptive baseline and the
 * "why this emotion" explanations (lib/faceExplain.ts).
 */
export function blendshapeFeatureAverages(
  categories: BlendshapeCategory[],
  landmarks?: LandmarkPoint[] | null,
): BlendshapeFeatureAverages {
  const byName = new Map<string, number>();
  for (const c of categories) {
    if (typeof c?.score === "number" && Number.isFinite(c.score)) {
      byName.set(c.categoryName, clamp01(c.score));
    }
  }

  return {
    mouthSmile: avg(byName, ["mouthSmileLeft", "mouthSmileRight"]),
    mouthFrown: avg(byName, ["mouthFrownLeft", "mouthFrownRight"]),
    browDown: avg(byName, ["browDownLeft", "browDownRight"]),
    noseSneer: avg(byName, ["noseSneerLeft", "noseSneerRight"]),
    eyeWide: avg(byName, ["eyeWideLeft", "eyeWideRight"]),
    jawOpen: byName.get("jawOpen") ?? 0,
    // Surprise raises both the inner and outer brows; keep the inner-brow
    // value separately because it also carries worry/distress valence.
    browRaise: avg(byName, [
      "browInnerUp",
      "browOuterUpLeft",
      "browOuterUpRight",
    ]),
    mouthStretch: avg(byName, ["mouthStretchLeft", "mouthStretchRight"]),
    mouthPress: avg(byName, ["mouthPressLeft", "mouthPressRight"]),
    mouthPucker: avg(byName, ["mouthPuckerLeft", "mouthPuckerRight"]),
    eyeSquint: avg(byName, ["eyeSquintLeft", "eyeSquintRight"]),
    cheekSquint: avg(byName, ["cheekSquintLeft", "cheekSquintRight"]),
    browInnerUp: byName.get("browInnerUp") ?? 0,
    ...faceGeometryFeatures(landmarks),
  };
}

/** Subtract a resting baseline, clamping any negative residual to zero. */
export function applyBlendshapeBaseline(
  features: BlendshapeFeatureAverages,
  baseline: BlendshapeBaseline,
): BlendshapeFeatureAverages {
  const out = {} as BlendshapeFeatureAverages;
  for (const key of BLENDSHAPE_FEATURE_KEYS) {
    out[key] = clamp01(features[key] - baseline[key]);
  }
  return out;
}

/** Compute (valence ∈ [-1,1], arousal ∈ [0,1]) from calibrated features. */
export function valenceArousalFromFeatures(
  f: BlendshapeFeatureAverages,
): { valence: number; arousal: number } {
  const w = BLENDSHAPE_WEIGHTS;

  const valence =
    w.smileValence * f.mouthSmile +
    w.frownValence * f.mouthFrown +
    w.browDownValence * f.browDown +
    w.browInnerUpValence * f.browInnerUp +
    w.sneerValence * f.noseSneer +
    w.mouthPressValence * f.mouthPress +
    w.geoBrowRaiseValence * f.geoBrowRaise +
    w.geoBrowFurrowValence * f.geoBrowFurrow +
    w.geoMouthDropValence * f.geoMouthDrop;

  const arousal =
    w.smileArousal * f.mouthSmile +
    w.browDownArousal * f.browDown +
    w.eyeWideArousal * f.eyeWide +
    w.jawOpenArousal * f.jawOpen +
    w.browRaiseArousal * f.browRaise +
    w.mouthStretchArousal * f.mouthStretch +
    w.mouthPressArousal * f.mouthPress +
    w.eyeSquintArousal * f.eyeSquint +
    w.cheekSquintArousal * f.cheekSquint +
    w.geoEyeOpenArousal * f.geoEyeOpen +
    w.geoBrowRaiseArousal * f.geoBrowRaise +
    w.geoBrowFurrowArousal * f.geoBrowFurrow +
    w.geoMouthDropArousal * f.geoMouthDrop;

  return {
    valence: Math.max(-1, Math.min(1, valence)),
    arousal: clamp01(arousal),
  };
}

/** Compute (valence, arousal) from raw MediaPipe blendshape categories. */
export function valenceArousalFromBlendshapes(
  categories: BlendshapeCategory[],
  landmarks?: LandmarkPoint[] | null,
): { valence: number; arousal: number } {
  return valenceArousalFromFeatures(
    blendshapeFeatureAverages(categories, landmarks),
  );
}

/**
 * Prototype points per game emotion on the circumplex.
 * Valence axis: [-1 .. 1] (negative → positive). Arousal axis: [0 .. 1].
 *
 * Neutral sits at the origin with low arousal; Calm requires a small positive
 * lean so a blank face is not mislabelled as relaxed. Confident needs a real
 * smile (positive valence) as well as visible activation.
 */
export const VALENCE_AROUSAL_PROTOTYPES: Record<
  EmotionLabel,
  { valence: number; arousal: number }
> = {
  confident: { valence: 0.55, arousal: 0.48 },
  calm: { valence: 0.28, arousal: 0.12 },
  neutral: { valence: 0.0, arousal: 0.14 },
  // Intense concentration can reach high arousal without negative valence;
  // keeping the prototype here stops it leaking into Stressed.
  focused: { valence: 0.0, arousal: 0.45 },
  // Webcam blendshapes rarely reach the extreme old Stressed point
  // (-0.6, 0.7); a genuinely tense face usually lands around (-0.35–-0.5,
  // 0.5–0.65). Keep Frustrated at lower arousal so the two remain distinct
  // while moderate, sustained tension can still win.
  stressed: { valence: -0.5, arousal: 0.6 },
  frustrated: { valence: -0.4, arousal: 0.35 },
};

/** Gaussian kernel width for prototype scoring. */
const PROTOTYPE_SIGMA = 0.3;

/**
 * Soft scores for every game emotion given a (valence, arousal) reading.
 * score(emotion) = exp(-d² / 2σ²) over the Euclidean distance d to its
 * prototype point, so nearby readings light up smoothly instead of snapping.
 */
export function emotionScoresFromValenceArousal(
  valence: number,
  arousal: number,
): EmotionScores {
  const scores = {} as EmotionScores;
  for (const [label, proto] of Object.entries(VALENCE_AROUSAL_PROTOTYPES)) {
    const dv = valence - proto.valence;
    const da = arousal - proto.arousal;
    scores[label as EmotionLabel] = Math.exp(
      -(dv * dv + da * da) / (2 * PROTOTYPE_SIGMA * PROTOTYPE_SIGMA),
    );
  }
  return scores;
}

/** Convenience wrapper: raw blendshape categories → label + scores. */
export function classifyBlendshapes(
  categories: BlendshapeCategory[],
  landmarks?: LandmarkPoint[] | null,
): {
  emotion: EmotionLabel;
  scores: EmotionScores;
  valence: number;
  arousal: number;
} {
  const { valence, arousal } = valenceArousalFromBlendshapes(
    categories,
    landmarks,
  );
  const scores = emotionScoresFromValenceArousal(valence, arousal);
  return { emotion: pickEmotion(scores), scores, valence, arousal };
}

export type BlendshapeEmotionReading = {
  emotion: EmotionLabel;
  scores: EmotionScores;
  valence: number;
  arousal: number;
  /** Baseline-subtracted features used for this reading. */
  features: BlendshapeFeatureAverages;
  /** Median-denoised feature values before baseline subtraction. */
  rawFeatures: BlendshapeFeatureAverages;
};

export type BlendshapeEmotionTrackerOptions = {
  /** How fast the resting baseline follows an expression *below* baseline. */
  baselineFloorRate?: number;
  /** How slowly it drifts upward (lighting/camera changes). */
  baselineDriftRate?: number;
  /** EMA weight for a new valence/arousal sample (0..1). */
  smoothingAlpha?: number;
  /** Relative lead required before the displayed label changes. */
  switchMargin?: number;
  /** Frames observed before baseline calibration is finalised. */
  calibrationFrames?: number;
  /** Resting-looking frames collected before calibration is finalised. */
  calibrationSamples?: number;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median-of-3 denoising removes single-frame blendshape spikes. */
function medianFeatures(
  frames: BlendshapeFeatureAverages[],
): BlendshapeFeatureAverages {
  if (frames.length === 1) return frames[0];
  const out = {} as BlendshapeFeatureAverages;
  for (const key of BLENDSHAPE_FEATURE_KEYS) {
    out[key] = median(frames.map((frame) => frame[key]));
  }
  return out;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.floor((sorted.length - 1) * p);
  return sorted[index];
}

/** A frame close enough to rest that it can refine the neutral baseline. */
function isRestingExpression(features: BlendshapeFeatureAverages): boolean {
  // Geometry is not person-normalized until after calibration, so it must not
  // influence whether a frame is considered a neutral calibration sample.
  const { valence, arousal } = valenceArousalFromFeatures({
    ...features,
    ...emptyFaceGeometry(),
  });
  return Math.abs(valence) <= 0.32 && arousal <= 0.3;
}

/**
 * Stateful live-webcam tracker. Feed it one blendshape frame at a time; it
 * owns the adaptive baseline, temporal smoothing and label hysteresis.
 *
 * The first frame seeds the baseline (a neutral reading) so the UI can react
 * immediately. During the first ~2 s, resting-looking frames refine it to a
 * low percentile, which recovers from starting the session with a smile.
 * After that, a feature falling below its baseline is absorbed quickly, while
 * a sustained rise only raises the baseline slowly — so genuine smiles and
 * frowns keep their signal while camera/lighting offsets are removed.
 */
export function createBlendshapeEmotionTracker(
  options: BlendshapeEmotionTrackerOptions = {},
): {
  update: (
    categories: BlendshapeCategory[],
    landmarks?: LandmarkPoint[] | null,
  ) => BlendshapeEmotionReading;
  reset: () => void;
} {
  const floorRate = options.baselineFloorRate ?? 0.18;
  // Slow enough that a tense expression held for tens of seconds is not
  // gradually absorbed into the resting baseline and lost.
  const driftRate = options.baselineDriftRate ?? 0.0015;
  const alpha = options.smoothingAlpha ?? 0.35;
  // 5% is enough hysteresis to stop frame-to-frame flicker, while letting a
  // clearly higher score win. Stress over frustration is often only ~6–8%
  // apart, which the old 10% margin used to suppress.
  const margin = options.switchMargin ?? 0.05;
  const calibrationFrames = options.calibrationFrames ?? 12;
  const calibrationSamples = options.calibrationSamples ?? 6;

  const baseline = emptyBlendshapeBaseline();
  let hasBaseline = false;
  let smoothed: { valence: number; arousal: number } | null = null;
  let stable: EmotionLabel | null = null;

  // The first frame seeds the baseline so the UI can react immediately, but
  // it may be a smile or frown. Over the first ~2 s, collect resting-looking
  // frames and replace the seed with a low percentile (robust to blinks and
  // one-off noise) before handing control back to slow adaptive drift.
  const history: BlendshapeFeatureAverages[] = [];
  const neutralSamples: BlendshapeFeatureAverages[] = [];
  let framesSeen = 0;
  let calibrationDone = false;

  function calibrate(
    raw: BlendshapeFeatureAverages,
  ): BlendshapeFeatureAverages {
    if (!hasBaseline) {
      for (const key of BLENDSHAPE_FEATURE_KEYS) baseline[key] = raw[key];
      hasBaseline = true;
      return applyBlendshapeBaseline(raw, baseline);
    }

    if (!calibrationDone) {
      framesSeen += 1;
      if (
        isRestingExpression(raw) &&
        neutralSamples.length < calibrationSamples
      ) {
        neutralSamples.push(raw);
      }
      if (
        neutralSamples.length >= calibrationSamples ||
        framesSeen >= calibrationFrames
      ) {
        if (neutralSamples.length > 0) {
          for (const key of BLENDSHAPE_FEATURE_KEYS) {
            baseline[key] = percentile(
              neutralSamples.map((sample) => sample[key]),
              0.2,
            );
          }
        }
        calibrationDone = true;
      }
    }

    for (const key of BLENDSHAPE_FEATURE_KEYS) {
      const delta = raw[key] - baseline[key];
      const rate = delta < 0 ? floorRate : driftRate;
      baseline[key] = Math.max(
        0,
        Math.min(0.85, baseline[key] + delta * rate),
      );
    }
    return applyBlendshapeBaseline(raw, baseline);
  }

  return {
    update(
      categories: BlendshapeCategory[],
      landmarks?: LandmarkPoint[] | null,
    ): BlendshapeEmotionReading {
      const frameFeatures = blendshapeFeatureAverages(categories, landmarks);
      history.push(frameFeatures);
      if (history.length > 3) history.shift();
      // Median-of-3 before baseline/classification. MediaPipe blendshapes
      // jitter by a few hundredths frame-to-frame; a single noisy frame must
      // not move the emotion bars or the adaptive baseline.
      const rawFeatures = medianFeatures(history);
      const features = calibrate(rawFeatures);
      const instant = valenceArousalFromFeatures(features);

      smoothed = smoothed
        ? {
            valence:
              smoothed.valence + (instant.valence - smoothed.valence) * alpha,
            arousal:
              smoothed.arousal + (instant.arousal - smoothed.arousal) * alpha,
          }
        : instant;

      const scores = emotionScoresFromValenceArousal(
        smoothed.valence,
        smoothed.arousal,
      );
      stable = pickStableEmotion(scores, stable, margin);

      return {
        emotion: stable,
        scores,
        valence: smoothed.valence,
        arousal: smoothed.arousal,
        features,
        rawFeatures,
      };
    },

    reset() {
      for (const key of BLENDSHAPE_FEATURE_KEYS) baseline[key] = 0;
      hasBaseline = false;
      smoothed = null;
      stable = null;
      history.length = 0;
      neutralSamples.length = 0;
      framesSeen = 0;
      calibrationDone = false;
    },
  };
}
