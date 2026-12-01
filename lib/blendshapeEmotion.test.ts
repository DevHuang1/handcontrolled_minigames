import { describe, expect, it } from "vitest";
import {
  BLENDSHAPE_WEIGHTS,
  classifyBlendshapes,
  createBlendshapeEmotionTracker,
  emotionScoresFromValenceArousal,
  valenceArousalFromBlendshapes,
} from "./blendshapeEmotion";
import { pickEmotion } from "./emotionClassifier";

function shapes(entries: Record<string, number>) {
  return Object.entries(entries).map(([categoryName, score]) => ({
    categoryName,
    score,
  }));
}

describe("blendshape backend - valence/arousal extraction", () => {
  it("a smiling face has positive valence", () => {
    const { valence, arousal } = valenceArousalFromBlendshapes(
      shapes({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }),
    );
    expect(valence).toBeGreaterThan(0.5);
    expect(arousal).toBeLessThan(0.2);
  });

  it("brow lowering with wide eyes and an open jaw reads high-arousal negative", () => {
    const { valence, arousal } = valenceArousalFromBlendshapes(
      shapes({
        browDownLeft: 0.8,
        browDownRight: 0.8,
        eyeWideLeft: 0.6,
        eyeWideRight: 0.6,
        jawOpen: 0.5,
        mouthFrownLeft: 0.4,
        mouthFrownRight: 0.4,
      }),
    );
    expect(valence).toBeLessThan(-0.3);
    expect(arousal).toBeGreaterThan(0.6);
  });

  it("clamps malformed and out-of-range inputs", () => {
    const { valence, arousal } = valenceArousalFromBlendshapes([
      { categoryName: "jawOpen", score: Number.NaN },
      { categoryName: "mouthSmileLeft", score: 42 },
      { categoryName: "mouthSmileRight", score: -42 },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any);
    // Left smile clamps to 1, right to 0 → average 0.5. A smile also carries
    // a small amount of positive activation.
    expect(valence).toBe(0.5);
    expect(arousal).toBeCloseTo(BLENDSHAPE_WEIGHTS.smileArousal * 0.5, 5);
  });

  it("respects the configured anatomical mixers", () => {
    const shapesInput = shapes({ browDownLeft: 1, browDownRight: 1 });
    const { arousal } = valenceArousalFromBlendshapes(shapesInput);
    expect(arousal).toBeCloseTo(BLENDSHAPE_WEIGHTS.browDownArousal, 5);
  });

  it("treats inner-brow raise as a negative-valence worry cue", () => {
    const { valence, arousal } = valenceArousalFromBlendshapes(
      shapes({ browInnerUp: 0.8 }),
    );
    expect(valence).toBeCloseTo(
      BLENDSHAPE_WEIGHTS.browInnerUpValence * 0.8,
      5,
    );
    expect(arousal).toBeGreaterThan(0);
    expect(arousal).toBeLessThan(0.15);
  });
});

describe("blendshape backend - circumplex classification", () => {
  it("maps the previously unreachable emotions to distinct regions", () => {
    // Calm: a small positive lean, low arousal (a blank face stays Neutral).
    expect(pickEmotion(emotionScoresFromValenceArousal(0.3, 0.12))).toBe(
      "calm",
    );
    expect(pickEmotion(emotionScoresFromValenceArousal(0, 0))).toBe("neutral");
    // Focused: neutral valence, moderate-high arousal.
    expect(pickEmotion(emotionScoresFromValenceArousal(0, 0.45))).toBe(
      "focused",
    );
    // Stressed: strongly negative valence, high arousal.
    expect(pickEmotion(emotionScoresFromValenceArousal(-0.6, 0.8))).toBe(
      "stressed",
    );
  });

  it("separates frustrated (mid arousal) from stressed (high arousal)", () => {
    expect(pickEmotion(emotionScoresFromValenceArousal(-0.5, 0.45))).toBe(
      "frustrated",
    );
    expect(pickEmotion(emotionScoresFromValenceArousal(-0.55, 0.75))).toBe(
      "stressed",
    );
  });

  it("keeps confident and calm distinct on the arousal axis", () => {
    expect(pickEmotion(emotionScoresFromValenceArousal(0.5, 0.6))).toBe(
      "confident",
    );
    expect(pickEmotion(emotionScoresFromValenceArousal(0.35, 0.15))).toBe(
      "calm",
    );
  });

  it("end-to-end: tense blendshapes classify as stressed", () => {
    const { emotion } = classifyBlendshapes(
      shapes({
        browDownLeft: 0.9,
        browDownRight: 0.9,
        eyeWideLeft: 0.5,
        eyeWideRight: 0.5,
        mouthFrownLeft: 0.6,
        mouthFrownRight: 0.6,
      }),
    );
    expect(emotion).toBe("stressed");
  });

  it("classifies realistic moderate tension as stressed", () => {
    // MediaPipe rarely reports the extreme 0.8–0.9 values used above. This is
    // the kind of face actually seen during a tense game: furrowed brow, raised
    // inner brows, pressed lips, a small frown and tightened eyes.
    const { emotion } = classifyBlendshapes(
      shapes({
        browDownLeft: 0.35,
        browDownRight: 0.35,
        browInnerUp: 0.35,
        mouthPressLeft: 0.3,
        mouthPressRight: 0.3,
        mouthFrownLeft: 0.2,
        mouthFrownRight: 0.2,
        eyeWideLeft: 0.2,
        eyeWideRight: 0.2,
        eyeSquintLeft: 0.2,
        eyeSquintRight: 0.2,
      }),
    );
    expect(emotion).toBe("stressed");
  });

  it("reaches stressed from milder webcam-sized tension", () => {
    const reading = classifyBlendshapes(
      shapes({
        browDownLeft: 0.25,
        browDownRight: 0.25,
        browInnerUp: 0.25,
        mouthPressLeft: 0.2,
        mouthPressRight: 0.2,
        mouthFrownLeft: 0.15,
        mouthFrownRight: 0.15,
        eyeWideLeft: 0.15,
        eyeWideRight: 0.15,
        eyeSquintLeft: 0.15,
        eyeSquintRight: 0.15,
      }),
    );
    expect(reading.emotion).toBe("stressed");
  });

  it("keeps mild concern as frustrated rather than stressed", () => {
    const reading = classifyBlendshapes(
      shapes({
        browDownLeft: 0.2,
        browDownRight: 0.2,
        browInnerUp: 0.2,
        mouthFrownLeft: 0.1,
        mouthFrownRight: 0.1,
        mouthPressLeft: 0.1,
        mouthPressRight: 0.1,
        eyeWideLeft: 0.1,
        eyeWideRight: 0.1,
      }),
    );
    expect(reading.emotion).toBe("frustrated");
  });

  it("keeps concentration without worry cues as focused", () => {
    const { emotion } = classifyBlendshapes(
      shapes({
        browDownLeft: 0.5,
        browDownRight: 0.5,
        eyeSquintLeft: 0.3,
        eyeSquintRight: 0.3,
        mouthPressLeft: 0.15,
        mouthPressRight: 0.15,
      }),
    );
    expect(emotion).toBe("focused");
  });

  it("end-to-end: a blank face reads as calm, not neutral-only", () => {
    const { emotion } = classifyBlendshapes(shapes({ _neutral: 1 }));
    expect(["calm", "neutral"]).toContain(emotion);
  });

  it("produces scores for all six emotions for the UI bars", () => {
    const { scores } = classifyBlendshapes([]);
    expect(Object.keys(scores).sort()).toEqual([
      "calm",
      "confident",
      "focused",
      "frustrated",
      "neutral",
      "stressed",
    ]);
  });
});

describe("adaptive blendshape tracker", () => {
  const resting = shapes({
    mouthSmileLeft: 0.2,
    mouthSmileRight: 0.2,
    browDownLeft: 0.15,
    browDownRight: 0.15,
  });

  it("learns a resting face and reads it as neutral", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(resting);
    const reading = tracker.update(resting);

    expect(reading.emotion).toBe("neutral");
    expect(reading.valence).toBeCloseTo(0, 5);
    expect(reading.arousal).toBeCloseTo(0, 5);
  });

  it("keeps a genuine smile above the learned baseline", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(resting);

    let reading = tracker.update(resting);
    for (let i = 0; i < 12; i++) {
      reading = tracker.update(
        shapes({
          mouthSmileLeft: 0.85,
          mouthSmileRight: 0.75,
          cheekSquintLeft: 0.4,
          cheekSquintRight: 0.35,
          jawOpen: 0.15,
        }),
      );
    }

    expect(reading.valence).toBeGreaterThan(0.4);
    expect(reading.emotion).toBe("confident");
    expect(reading.features.mouthSmile).toBeGreaterThan(0.5);
  });

  it("smooths expression spikes instead of switching on one frame", () => {
    const tracker = createBlendshapeEmotionTracker({
      smoothingAlpha: 0.2,
    });
    tracker.update(resting);
    tracker.update(resting);

    const spike = tracker.update(
      shapes({
        browDownLeft: 1,
        browDownRight: 1,
        eyeWideLeft: 1,
        eyeWideRight: 1,
        jawOpen: 1,
        mouthFrownLeft: 1,
        mouthFrownRight: 1,
      }),
    );
    // Median-of-3 removes the single-frame spike entirely, so the tense
    // reading never reaches the smoother.
    expect(spike.arousal).toBeLessThan(0.05);
    expect(spike.emotion).toBe("neutral");
  });

  it("labels sustained moderate tension as stressed after calibration", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(resting);
    tracker.update(resting);

    const tense = shapes({
      browDownLeft: 0.35,
      browDownRight: 0.35,
      browInnerUp: 0.35,
      mouthPressLeft: 0.3,
      mouthPressRight: 0.3,
      mouthFrownLeft: 0.2,
      mouthFrownRight: 0.2,
      eyeWideLeft: 0.2,
      eyeWideRight: 0.2,
      eyeSquintLeft: 0.2,
      eyeSquintRight: 0.2,
    });

    let reading = tracker.update(tense);
    for (let i = 0; i < 12; i += 1) reading = tracker.update(tense);
    expect(reading.emotion).toBe("stressed");

    // Sustained tension must survive the adaptive baseline for much longer
    // than the short 3-second test above.
    for (let i = 0; i < 60; i += 1) reading = tracker.update(tense);
    expect(reading.emotion).toBe("stressed");
  });

  it("keeps sustained concentration as focused after calibration", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(resting);
    tracker.update(resting);

    const focused = shapes({
      browDownLeft: 0.5,
      browDownRight: 0.5,
      eyeSquintLeft: 0.3,
      eyeSquintRight: 0.3,
      mouthPressLeft: 0.15,
      mouthPressRight: 0.15,
    });

    let reading = tracker.update(focused);
    for (let i = 0; i < 12; i += 1) reading = tracker.update(focused);
    expect(reading.emotion).toBe("focused");
  });

  it("recovers a neutral baseline when the session starts mid-smile", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(
      shapes({
        mouthSmileLeft: 0.8,
        mouthSmileRight: 0.8,
        cheekSquintLeft: 0.4,
        cheekSquintRight: 0.4,
      }),
    );

    let reading = tracker.update(resting);
    for (let i = 0; i < 12; i++) reading = tracker.update(resting);

    expect(reading.emotion).toBe("neutral");
    expect(reading.features.mouthSmile).toBeLessThan(0.1);
  });

  it("reset() forgets the old baseline", () => {
    const tracker = createBlendshapeEmotionTracker();
    tracker.update(shapes({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }));
    tracker.reset();
    const reading = tracker.update(resting);
    expect(reading.valence).toBeCloseTo(0, 5);
  });
});
