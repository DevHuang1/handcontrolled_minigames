import { describe, expect, it } from "vitest";
import {
  CLASSIFIER_THRESHOLDS,
  classifyEmotion,
  computeEmotionScores,
  normalizeExpressions,
  pickEmotion,
  pickStableEmotion,
} from "./emotionClassifier";

describe("emotion classifier - expression normalization", () => {
  it("fills missing channels with zero", () => {
    const e = normalizeExpressions({ happy: 0.5 });
    expect(e.happy).toBe(0.5);
    expect(e.neutral).toBe(0);
    expect(e.sad).toBe(0);
  });

  it("treats null/undefined input and NaN as all-zero", () => {
    for (const input of [null, undefined, { happy: Number.NaN }]) {
      const e = normalizeExpressions(input);
      expect(Object.values(e).every((v) => v === 0)).toBe(true);
    }
  });
});

describe("emotion classifier - the three previously unreachable emotions", () => {
  it("classifies elevated fearful as stressed even when neutral dominates", () => {
    // Legacy argmax + 0.35 threshold would have returned "neutral" here.
    const { emotion } = classifyEmotion({ neutral: 0.4, fearful: 0.45 });
    expect(emotion).toBe("stressed");
  });

  it("combines disgust and anger into stressed", () => {
    const { emotion, scores } = classifyEmotion({
      disgusted: 0.35,
      angry: 0.3,
      neutral: 0.3,
    });
    expect(scores.stressed).toBeCloseTo(0.35 + 0.3 * 0.4, 5);
    expect(emotion).toBe("stressed");
  });

  it("classifies surprise as focused", () => {
    const { emotion } = classifyEmotion({ surprised: 0.6, neutral: 0.35 });
    expect(emotion).toBe("focused");
  });

  it("gives a clean strong-neutral face the calm label (previously unreachable)", () => {
    const { emotion } = classifyEmotion({ neutral: 0.85 });
    expect(emotion).toBe("calm");
  });

  it("keeps weak clean-neutral readings near the calm/neutral boundary", () => {
    // A mildly-expressed neutral face still leans calm; a heavily diluted
    // one falls back to neutral because competing mass erodes the score.
    expect(classifyEmotion({ neutral: 0.6 }).emotion).toBe("calm");
    expect(
      classifyEmotion({ neutral: 0.45, surprised: 0.25, sad: 0.2 }).emotion,
    ).toBe("neutral");
  });
});

describe("emotion classifier - previously working emotions stay stable", () => {
  it("classifies happiness as confident", () => {
    expect(classifyEmotion({ happy: 0.8 }).emotion).toBe("confident");
  });

  it("classifies sadness (with anger) as frustrated", () => {
    const { emotion, scores } = classifyEmotion({ sad: 0.6, angry: 0.2 });
    expect(emotion).toBe("frustrated");
    expect(scores.frustrated).toBeCloseTo(0.6 + 0.2 * 0.9, 5);
  });

  it("prefers confident when happiness outweighs calm-eligible neutrality", () => {
    expect(classifyEmotion({ happy: 0.55, neutral: 0.4 }).emotion).toBe(
      "confident",
    );
  });
});

describe("emotion classifier - scoring invariants", () => {
  it("never routes a happy face into calm regardless of neutral mass", () => {
    const scores = computeEmotionScores({ neutral: 0.6, happy: 0.4 });
    expect(scores.calm).toBe(0);
  });

  it("allows calm up to the configured happiness tolerance", () => {
    const scores = computeEmotionScores({
      neutral: 0.7,
      happy: CLASSIFIER_THRESHOLDS.calmHappyMax,
    });
    expect(scores.calm).toBeGreaterThan(0);
  });

  it("defaults an all-zero distribution to neutral instead of argmax noise", () => {
    expect(pickEmotion(computeEmotionScores({}))).toBe("neutral");
    expect(classifyEmotion(null).emotion).toBe("neutral");
  });

  it("produces a complete score record covering all six game emotions", () => {
    const scores = computeEmotionScores({ happy: 1 });
    expect(Object.keys(scores).sort()).toEqual(
      ["calm", "confident", "focused", "frustrated", "neutral", "stressed"],
    );
  });
});

describe("emotion classifier - label hysteresis", () => {
  const closeScores = {
    calm: 0.5,
    focused: 0.52,
    neutral: 0.3,
    frustrated: 0,
    stressed: 0,
    confident: 0,
  };

  it("keeps the current label when the challenger barely leads", () => {
    expect(pickStableEmotion(closeScores, "calm")).toBe("calm");
  });

  it("switches when the challenger leads by the configured margin", () => {
    expect(pickStableEmotion(closeScores, "calm", 0.02)).toBe("focused");
  });

  it("switches immediately when there is no previous label", () => {
    expect(pickStableEmotion(closeScores, null)).toBe("focused");
  });

  it("lets stress take over from frustration on a realistic lead", () => {
    // Typical live scores when tension starts to win: stress leads by ~6%.
    // The old 10% margin kept the label on frustrated through the whole
    // expression; the 5% margin used by the webcam hook lets it switch.
    const stressedScores = {
      ...closeScores,
      focused: 0.25,
      neutral: 0.09,
      frustrated: 0.81,
      stressed: 0.86,
    };
    expect(pickStableEmotion(stressedScores, "frustrated", 0.05)).toBe(
      "stressed",
    );
    expect(pickStableEmotion(stressedScores, "frustrated", 0.1)).toBe(
      "frustrated",
    );
  });
});
