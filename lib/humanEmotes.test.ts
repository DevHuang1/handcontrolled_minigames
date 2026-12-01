import { describe, expect, it } from "vitest";
import {
  HUMAN_EMOTES,
  emoteEnvelope,
  evaluateHumanEmote,
  humanEmoteMeta,
  isHumanEmoteKind,
} from "./humanEmotes";

const IDS = HUMAN_EMOTES.map((emote) => emote.id);

describe("humanEmotes", () => {
  it("has a unique, complete catalogue", () => {
    expect(new Set(IDS).size).toBe(IDS.length);
    expect(IDS).toEqual([
      "wave",
      "thumbsUp",
      "bow",
      "shrug",
      "flex",
      "salute",
    ]);
    for (const emote of HUMAN_EMOTES) {
      expect(emote.label.length).toBeGreaterThan(0);
      expect(emote.emoji.length).toBeGreaterThan(0);
      expect(emote.durationMs).toBeGreaterThan(1000);
      expect(humanEmoteMeta(emote.id)).toBe(emote);
    }
    expect(humanEmoteMeta("dab")).toBeNull();
    expect(isHumanEmoteKind("wave")).toBe(true);
    expect(isHumanEmoteKind("dab")).toBe(false);
    expect(isHumanEmoteKind(null)).toBe(false);
  });

  it("fades in and out to exactly zero at the edges", () => {
    expect(emoteEnvelope(0)).toBe(0);
    expect(emoteEnvelope(1)).toBe(0);
    expect(emoteEnvelope(0.5)).toBe(1);
    expect(emoteEnvelope(-1)).toBe(0);
    expect(emoteEnvelope(2)).toBe(0);
  });

  it("returns finite rest poses at both ends of every emote", () => {
    for (const kind of IDS) {
      for (const progress of [0, 1]) {
        const pose = evaluateHumanEmote(kind, progress);
        for (const vector of [pose.hand, pose.handRot, pose.head, pose.torso]) {
          expect(Number.isFinite(vector.x)).toBe(true);
          expect(Number.isFinite(vector.y)).toBe(true);
          expect(Number.isFinite(vector.z)).toBe(true);
        }
        expect(pose.hand.x).toBeCloseTo(0.5, 5);
        expect(pose.hand.y).toBeCloseTo(1.1, 5);
        expect(pose.grip).toBeCloseTo(0.22, 5);
      }
    }
  });

  it("gives each emote a distinct gesture", () => {
    const bow = evaluateHumanEmote("bow", 0.5);
    expect(bow.torso.x).toBeGreaterThan(0.1);
    expect(bow.head.x).toBeGreaterThan(0.1);

    const salute = evaluateHumanEmote("salute", 0.5);
    expect(salute.hand.y).toBeGreaterThan(1.7);

    expect(evaluateHumanEmote("thumbsUp", 0.5).grip).toBeGreaterThan(0.8);
    expect(evaluateHumanEmote("flex", 0.5).grip).toBeGreaterThan(0.8);
    expect(evaluateHumanEmote("shrug", 0.5).grip).toBeLessThan(0.3);
  });

  it("oscillates the waving hand", () => {
    const samples = Array.from({ length: 21 }, (_, index) =>
      evaluateHumanEmote("wave", 0.2 + index * 0.03).hand.x,
    );
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.15);
  });
});
