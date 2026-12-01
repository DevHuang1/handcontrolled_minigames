/**
 * Player emote poses for the human rig.
 *
 * The human's animated right arm normally follows the tracked hand. While an
 * emote plays, Simulation3D bypasses that target and drives the same arm,
 * wrist, grip, head and torso toward these local-space poses. Coordinates are
 * in the human's local frame (facing -Z), so they work for White and for the
 * rotated Black avatar without mirroring.
 */

export type HumanEmoteKind =
  | "wave"
  | "thumbsUp"
  | "bow"
  | "shrug"
  | "flex"
  | "salute";

export type HumanEmoteMeta = {
  id: HumanEmoteKind;
  label: string;
  emoji: string;
  durationMs: number;
};

export const HUMAN_EMOTES: HumanEmoteMeta[] = [
  { id: "wave", label: "Wave", emoji: "👋", durationMs: 2200 },
  { id: "thumbsUp", label: "Nice", emoji: "👍", durationMs: 2000 },
  { id: "bow", label: "Bow", emoji: "🙇", durationMs: 2200 },
  { id: "shrug", label: "Shrug", emoji: "🤷", durationMs: 2000 },
  { id: "flex", label: "Flex", emoji: "💪", durationMs: 2200 },
  { id: "salute", label: "Salute", emoji: "🫡", durationMs: 2000 },
];

const EMOTE_BY_ID = new Map<HumanEmoteKind, HumanEmoteMeta>(
  HUMAN_EMOTES.map((emote) => [emote.id, emote]),
);

export function isHumanEmoteKind(value: unknown): value is HumanEmoteKind {
  return typeof value === "string" && EMOTE_BY_ID.has(value as HumanEmoteKind);
}

export function humanEmoteMeta(kind: string): HumanEmoteMeta | null {
  return isHumanEmoteKind(kind) ? EMOTE_BY_ID.get(kind) ?? null : null;
}

type Vec3 = { x: number; y: number; z: number };

export type HumanEmotePose = {
  /** Local hand target; rest is around (0.5, 1.1, -0.2). */
  hand: Vec3;
  handRot: Vec3;
  head: Vec3;
  torso: Vec3;
  grip: number;
};

const REST_HAND: Vec3 = { x: 0.5, y: 1.1, z: -0.2 };
const REST_GRIP = 0.22;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/**
 * Quick fade in, long hold, gentle fade out. At 0 and 1 this is exactly zero,
 * so the arm returns to the tracked-hand rest pose between emotes.
 */
export function emoteEnvelope(progress: number): number {
  const t = clamp01(progress);
  const fadeIn = smoothstep(t / 0.16);
  const fadeOut = smoothstep((1 - t) / 0.22);
  return Math.min(fadeIn, fadeOut);
}

function mix(from: number, to: number, blend: number): number {
  return from + (to - from) * blend;
}

export function evaluateHumanEmote(
  kind: HumanEmoteKind,
  progress: number,
): HumanEmotePose {
  const t = clamp01(progress);
  const envelope = emoteEnvelope(t);
  const wave = Math.sin(t * Math.PI * 6);

  let hand: Vec3 = { x: 0.55, y: 1.65, z: -0.4 };
  let handRot: Vec3 = { x: 0, y: 0, z: 0 };
  let head: Vec3 = { x: 0, y: 0, z: 0 };
  let torso: Vec3 = { x: 0, y: 0, z: 0 };
  let grip = 0.2;

  switch (kind) {
    case "wave":
      hand = { x: 0.56 + wave * 0.2, y: 1.98, z: -0.44 };
      handRot = { x: -0.1, y: 0, z: wave * 0.55 };
      head = { x: -0.04, y: 0.03, z: 0.05 };
      grip = 0.06;
      break;
    case "thumbsUp":
      hand = { x: 0.52, y: 1.62, z: -0.58 };
      handRot = { x: -0.55, y: 0, z: 0.12 };
      head = { x: -0.02, y: 0.02, z: 0.03 };
      grip = 0.95;
      break;
    case "bow":
      hand = { x: 0.16, y: 1.22, z: -0.5 };
      handRot = { x: -0.3, y: 0, z: 0.15 };
      head = { x: 0.32, y: 0, z: 0 };
      torso = { x: 0.3, y: 0, z: 0 };
      grip = 0.45;
      break;
    case "shrug":
      hand = { x: 0.7, y: 1.48, z: -0.3 };
      handRot = { x: 0.1, y: 0, z: 0.6 };
      head = { x: 0, y: 0.02, z: 0.12 };
      torso = { x: 0, y: 0, z: 0.045 };
      grip = 0.1;
      break;
    case "flex":
      hand = { x: 0.72, y: 1.82, z: -0.28 };
      handRot = { x: -0.15, y: -0.2, z: -0.75 };
      head = { x: -0.04, y: 0.05, z: -0.05 };
      torso = { x: -0.04, y: 0, z: -0.04 };
      grip = 1;
      break;
    case "salute":
      hand = { x: 0.3, y: 2.06, z: -0.44 };
      handRot = { x: -0.8, y: 0.1, z: 0.25 };
      head = { x: -0.06, y: 0, z: 0 };
      torso = { x: -0.02, y: 0, z: 0 };
      grip = 0.12;
      break;
  }

  return {
    hand: {
      x: mix(REST_HAND.x, hand.x, envelope),
      y: mix(REST_HAND.y, hand.y, envelope),
      z: mix(REST_HAND.z, hand.z, envelope),
    },
    handRot: {
      x: handRot.x * envelope,
      y: handRot.y * envelope,
      z: handRot.z * envelope,
    },
    head: {
      x: head.x * envelope,
      y: head.y * envelope,
      z: head.z * envelope,
    },
    torso: {
      x: torso.x * envelope,
      y: torso.y * envelope,
      z: torso.z * envelope,
    },
    grip: mix(REST_GRIP, grip, envelope),
  };
}
