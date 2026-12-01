import { describe, expect, it } from "vitest";
import {
  ROBOT_EMOTE_DURATIONS,
  choosePostMoveEmote,
  chooseRobotMoveStyle,
  computeLookAtCameraAngles,
  createRobotEmote,
  evaluateRobotEmotePose,
  type RobotEmoteKind,
} from "./robotEmotes";

describe("robotEmotes", () => {
  const allKinds: RobotEmoteKind[] = [
    "nod",
    "shake",
    "beckon",
    "glare",
    "salute",
    "shrug",
    "celebrate",
  ];

  it("computes clamped camera-look angles toward an elevated viewer", () => {
    // Robot head at (0, 2.78, -5.58), default camera at (0, 12.5, 13.8)
    const front = computeLookAtCameraAngles(0, 2.78, -5.58, 0, 12.5, 13.8);
    expect(front.yaw).toBeCloseTo(0, 4);
    // Elevated camera requires negative X pitch (chin up toward +Y)
    expect(front.pitch).toBeLessThan(0);
    expect(front.pitch).toBeGreaterThanOrEqual(-0.48);

    // Camera orbited to the right (+X) yields positive yaw within neck limits
    const right = computeLookAtCameraAngles(0, 2.78, -5.58, 12, 8, 6);
    expect(right.yaw).toBeGreaterThan(0);
    expect(right.yaw).toBeLessThanOrEqual(0.82);

    // Camera behind robot still stays clamped within natural neck limits
    const behind = computeLookAtCameraAngles(0, 2.78, -5.58, 5, 10, -18);
    expect(Math.abs(behind.yaw)).toBeLessThanOrEqual(0.82);
  });

  it("evaluates finite, smoothly enveloped poses across every emote kind", () => {
    for (const kind of allKinds) {
      const emote = createRobotEmote(kind, undefined, 1);
      expect(emote.duration).toBe(ROBOT_EMOTE_DURATIONS[kind]);
      expect(emote.quip.length).toBeGreaterThan(0);

      // Start and end of emote smoothly decay to 0
      emote.elapsed = 0;
      const startPose = evaluateRobotEmotePose(emote);
      expect(startPose.lookAtCamera).toBe(0);
      expect(startPose.bodyJumpY).toBe(0);

      emote.elapsed = emote.duration;
      const endPose = evaluateRobotEmotePose(emote);
      expect(endPose.lookAtCamera).toBe(0);
      expect(endPose.bodyJumpY).toBe(0);

      // Mid-emote engages camera look and produces finite values
      emote.elapsed = emote.duration * 0.45;
      const midPose = evaluateRobotEmotePose(emote);
      expect(midPose.lookAtCamera).toBeGreaterThan(0.8);
      expect(Number.isFinite(midPose.headPitch)).toBe(true);
      expect(Number.isFinite(midPose.headYaw)).toBe(true);
      expect(Number.isFinite(midPose.headRoll)).toBe(true);
      expect(Number.isFinite(midPose.torsoPitch)).toBe(true);
      expect(Number.isFinite(midPose.bodyJumpY)).toBe(true);
      expect(Number.isFinite(midPose.bodyYaw)).toBe(true);
    }
  });

  it("produces hops, 360 spin, and firework bursts during celebrate", () => {
    const emote = createRobotEmote("celebrate");
    emote.elapsed = emote.duration * 0.56;
    const pose = evaluateRobotEmotePose(emote);
    expect(pose.celebrationBurst).toBe(true);
    expect(pose.bodyYaw).toBeGreaterThan(0.5);
    expect(pose.coreSpinMultiplier).toBeGreaterThan(5);
  });

  it("selects over-the-top celebration on checkmate and distinct reactions on other moves", () => {
    expect(
      choosePostMoveEmote({ isCheckmate: true, isCheck: true, moveCount: 10 }).kind,
    ).toBe("celebrate");
    expect(
      choosePostMoveEmote({ isCheckmate: false, isCheck: true, moveCount: 4 }).kind,
    ).toBe("glare");
    expect(
      choosePostMoveEmote({ isCheckmate: false, isCheck: false, captured: "q", moveCount: 5 }).kind,
    ).toBe("glare");
    expect(
      choosePostMoveEmote({ isCheckmate: false, isCheck: false, captured: "p", moveCount: 6 }).kind,
    ).toBe("shake");
    expect(
      choosePostMoveEmote({ isCheckmate: false, isCheck: false, moveCount: 3 }).kind,
    ).toBe("nod");
  });

  it("selects hand, telepathy, or laser capture styles appropriately", () => {
    expect(
      chooseRobotMoveStyle({ preference: "auto", isCapture: true, isCastle: false, moveCount: 4 }),
    ).toBe("laser");
    expect(
      chooseRobotMoveStyle({ preference: "auto", isCapture: false, isCastle: false, moveCount: 4 }),
    ).toBe("telepathy");
    expect(
      chooseRobotMoveStyle({ preference: "auto", isCapture: false, isCastle: true, moveCount: 4 }),
    ).toBe("hand");
    expect(
      chooseRobotMoveStyle({ preference: "auto", isCapture: true, isCastle: false, moveCount: 4, isE2ETest: true }),
    ).toBe("hand");
    expect(
      chooseRobotMoveStyle({ preference: "telepathy", isCapture: false, isCastle: false, moveCount: 2 }),
    ).toBe("telepathy");
    expect(
      chooseRobotMoveStyle({ preference: "laser", isCapture: true, isCastle: false, moveCount: 3 }),
    ).toBe("laser");
  });
});
