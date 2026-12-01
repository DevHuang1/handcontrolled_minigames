export type RobotEmoteKind =
  | "nod"
  | "shake"
  | "beckon"
  | "glare"
  | "salute"
  | "shrug"
  | "celebrate";

export type RobotMoveStyle = "hand" | "telepathy" | "laser";
export type RobotMoveStylePreference = "auto" | "hand" | "telepathy" | "laser";

export type RobotEmoteState = {
  kind: RobotEmoteKind;
  elapsed: number;
  duration: number;
  quip: string;
};

export type RobotEmotePose = {
  /** 0..1 blend weight for turning head directly toward the viewer's camera/screen */
  lookAtCamera: number;
  /** Additive head pitch (+ tilts chin down, - tilts chin up) */
  headPitch: number;
  /** Additive head yaw (+ turns left, - turns right) */
  headYaw: number;
  /** Additive head roll (side tilt) */
  headRoll: number;
  /** Additive torso forward/back lean (+ leans forward toward board/player) */
  torsoPitch: number;
  /** Additive torso twist */
  torsoYaw: number;
  /** Additive torso side sway */
  torsoRoll: number;
  /** Whole-robot vertical hop offset for over-the-top victory celebrations */
  bodyJumpY: number;
  /** Whole-robot Y-axis spin (radians) for victory 360° spins */
  bodyYaw: number;
  /** True while celebration fireworks/confetti particles should burst around the robot */
  celebrationBurst: boolean;
  /** Optional local-space offset added to robot right-hand rest position (only used when not moving a piece) */
  handOffset: [number, number, number];
  /** Optional hand rotation [x, y, z] override weight (0..1) */
  handBlend: number;
  handRot: [number, number, number];
  /** Optional finger grip override (0 = open palm, 1 = fist), null to keep default */
  gripOverride: number | null;
  /** Visor emissive color hex tint (blended by visorTintWeight) */
  visorColorHex: number;
  visorTintWeight: number;
  /** Extra visor emissive intensity boost */
  visorIntensityBoost: number;
  /** Multiplier for chest core ring spin speed */
  coreSpinMultiplier: number;
};

export const ROBOT_EMOTE_DURATIONS: Record<RobotEmoteKind, number> = {
  nod: 1.9,
  shake: 2.1,
  beckon: 2.4,
  glare: 2.5,
  salute: 2.2,
  shrug: 2.2,
  celebrate: 5.2,
};

export const ROBOT_EMOTE_LABELS: Record<RobotEmoteKind, string> = {
  nod: "Nod",
  shake: "Shake head",
  beckon: "Beckon",
  glare: "Glare",
  salute: "Salute",
  shrug: "Shrug",
  celebrate: "Celebrate",
};

const EMOTE_QUIPS: Record<RobotEmoteKind, string[]> = {
  nod: [
    "Not bad. Let's see what follows.",
    "Respectable move.",
    "Calculated. Your turn.",
  ],
  shake: [
    "Really? You're going with that?",
    "I wouldn't have played that.",
    "Bold… and questionable.",
  ],
  beckon: [
    "Clock's ticking. Show me your best.",
    "Go on—I'm already three moves ahead.",
    "Come on, surprise me.",
  ],
  glare: [
    "Scanning for mercy… none found.",
    "Watch your king closely.",
    "That piece belonged to me anyway.",
  ],
  salute: [
    "Check. Your move, human.",
    "At your service—ready to lose?",
    "Precision over intuition.",
  ],
  shrug: [
    "Is that really all you've got?",
    "Too easy.",
    "Predictable.",
  ],
  celebrate: [
    "VICTORY! Cue the fireworks—silicon supremacy!",
    "GG EZ! Look at those victory moves!",
    "UNDEFEATED! Better luck next century, human!",
  ],
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Picks a short taunt line for an emote (deterministic when seed is provided).
 */
export function pickEmoteQuip(kind: RobotEmoteKind, seed?: number): string {
  const pool = EMOTE_QUIPS[kind];
  const idx =
    seed !== undefined
      ? Math.abs(Math.floor(seed)) % pool.length
      : Math.floor(Math.random() * pool.length);
  return pool[idx];
}

export function createRobotEmote(
  kind: RobotEmoteKind,
  customQuip?: string,
  seed?: number,
): RobotEmoteState {
  return {
    kind,
    elapsed: 0,
    duration: ROBOT_EMOTE_DURATIONS[kind],
    quip: customQuip ?? pickEmoteQuip(kind, seed),
  };
}

/**
 * Computes the robot's head pitch & yaw (in local space, facing +Z) needed to
 * look straight at the viewer's camera, clamped to natural humanoid neck limits.
 */
export function computeLookAtCameraAngles(
  headWorldX: number,
  headWorldY: number,
  headWorldZ: number,
  camX: number,
  camY: number,
  camZ: number,
): { pitch: number; yaw: number } {
  const dx = camX - headWorldX;
  const dy = camY - headWorldY;
  const dz = camZ - headWorldZ;
  const horiz = Math.hypot(dx, dz);
  // Facing +Z: atan2(dx, dz) = 0 when camera is straight ahead on +Z.
  const yaw = clamp(Math.atan2(dx, dz), -0.82, 0.82);
  // Around +X axis, negative rotation pitches +Z upward toward an elevated camera.
  const pitch = clamp(-Math.atan2(dy, Math.max(0.5, horiz)), -0.48, 0.24);
  return { pitch, yaw };
}

/**
 * Evaluates a smooth, expressive pose for the active robot emote at `state.elapsed`.
 */
export function evaluateRobotEmotePose(state: RobotEmoteState): RobotEmotePose {
  const progress = clamp(state.elapsed / Math.max(0.01, state.duration), 0, 1);
  // Smooth fade-in (first 14%) and fade-out (last 16%)
  const env = smoothstep(0, 0.14, progress) * (1 - smoothstep(0.84, 1.0, progress));

  const pose: RobotEmotePose = {
    lookAtCamera: env,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    torsoPitch: 0,
    torsoYaw: 0,
    torsoRoll: 0,
    bodyJumpY: 0,
    bodyYaw: 0,
    celebrationBurst: false,
    handOffset: [0, 0, 0],
    handBlend: 0,
    handRot: [0, 0, 0],
    gripOverride: null,
    visorColorHex: 0x22d3ee,
    visorTintWeight: 0,
    visorIntensityBoost: env * 0.45,
    coreSpinMultiplier: 1,
  };

  switch (state.kind) {
    case "nod": {
      // Confident double nod looking straight at the screen
      const nodWave = Math.sin(progress * Math.PI * 4);
      pose.headPitch = Math.max(0, nodWave) * 0.27 * env;
      pose.torsoPitch = Math.max(0, nodWave) * 0.055 * env;
      pose.visorColorHex = 0x34d399;
      pose.visorTintWeight = env * 0.45;
      pose.coreSpinMultiplier = 1 + env * 1.4;
      break;
    }

    case "shake": {
      // Disapproving side-to-side head shake looking right at the player
      const shakeWave = Math.sin(progress * Math.PI * 5);
      pose.headYaw = shakeWave * 0.34 * env;
      pose.headRoll = -shakeWave * 0.08 * env;
      pose.torsoRoll = -shakeWave * 0.03 * env;
      pose.torsoPitch = -0.04 * env;
      pose.visorColorHex = 0xf59e0b;
      pose.visorTintWeight = env * 0.85;
      pose.visorIntensityBoost = env * 0.75;
      pose.coreSpinMultiplier = 1 + env * 2.2;
      break;
    }

    case "beckon": {
      // Lean forward, look at screen, raise right hand & curl fingers twice ("come at me")
      const curlWave = 0.5 - 0.5 * Math.cos(progress * Math.PI * 4);
      pose.torsoPitch = 0.1 * env;
      pose.headPitch = 0.06 * env;
      pose.headRoll = 0.07 * env;
      pose.handBlend = env;
      pose.handOffset = [-0.14 * env, 0.56 * env + curlWave * 0.07 * env, 0.55 * env];
      pose.handRot = [(-0.75 - curlWave * 0.42) * env, 0.12 * env, 0.15 * env];
      pose.gripOverride = 0.1 + curlWave * 0.78;
      pose.visorColorHex = 0x38bdf8;
      pose.visorTintWeight = env * 0.6;
      pose.visorIntensityBoost = env * 0.65;
      pose.coreSpinMultiplier = 1 + env * 2.5;
      break;
    }

    case "glare": {
      // Slow intimidating lean-in, slight head tilt, crimson visor overdrive
      const pulse = 0.5 + 0.5 * Math.sin(progress * Math.PI * 6);
      pose.torsoPitch = 0.13 * env;
      pose.headPitch = 0.1 * env;
      pose.headRoll = 0.11 * env;
      pose.visorColorHex = 0xff3b5c;
      pose.visorTintWeight = env * 0.95;
      pose.visorIntensityBoost = env * (0.95 + pulse * 0.55);
      pose.coreSpinMultiplier = 1 + env * 4.5;
      break;
    }

    case "salute": {
      // Crisp mocking temple salute while looking at the player
      const holdEnv = smoothstep(0.12, 0.3, progress) * (1 - smoothstep(0.72, 0.92, progress));
      pose.headPitch = -0.04 * env;
      pose.torsoPitch = -0.03 * env;
      pose.handBlend = holdEnv;
      pose.handOffset = [-0.28 * holdEnv, 0.98 * holdEnv, -0.22 * holdEnv];
      pose.handRot = [-1.15 * holdEnv, 0.42 * holdEnv, -0.35 * holdEnv];
      pose.gripOverride = 0.04;
      pose.visorColorHex = 0x22d3ee;
      pose.visorTintWeight = env * 0.7;
      pose.visorIntensityBoost = env * 0.85;
      pose.coreSpinMultiplier = 1 + env * 2.8;
      break;
    }

    case "shrug": {
      // Dismissive "is that all?" head tilt + palm-up outward hand gesture
      const sway = Math.sin(progress * Math.PI * 2);
      pose.headRoll = -0.2 * env;
      pose.headYaw = 0.09 * sway * env;
      pose.torsoRoll = -0.05 * env;
      pose.handBlend = env;
      pose.handOffset = [0.28 * env, 0.24 * env, 0.22 * env];
      pose.handRot = [-0.25 * env, 0.2 * env, 2.35 * env];
      pose.gripOverride = 0.06;
      pose.visorColorHex = 0xa855f7;
      pose.visorTintWeight = env * 0.72;
      pose.visorIntensityBoost = env * 0.55;
      pose.coreSpinMultiplier = 1 + env * 1.6;
      break;
    }

    case "celebrate": {
      // Over-the-top multi-stage victory celebration:
      // 1) Hype jumps + sky-high fist pumps
      // 2) Full 360° showboat victory spin with disco strobe visor
      // 3) Dramatic chest-puffed champion pose + triumphant double-nod
      const hopPhase = Math.abs(Math.sin(progress * Math.PI * 8));
      const pumpWave = Math.sin(progress * Math.PI * 10);
      const swayWave = Math.sin(progress * Math.PI * 6);
      const spinProgress = smoothstep(0.38, 0.74, progress);

      pose.bodyJumpY = hopPhase * 0.36 * env;
      pose.bodyYaw = spinProgress * Math.PI * 2;
      pose.celebrationBurst = env > 0.2;

      pose.torsoPitch = (-0.12 + Math.abs(swayWave) * 0.08) * env;
      pose.torsoRoll = swayWave * 0.16 * env;
      pose.torsoYaw = Math.sin(progress * Math.PI * 5) * 0.24 * env;

      pose.headPitch = (-0.12 + Math.max(0, pumpWave) * 0.22) * env;
      pose.headRoll = -swayWave * 0.2 * env;
      pose.headYaw = Math.sin(progress * Math.PI * 4) * 0.14 * env;

      // Sky-high fist pumping & triumphant waving
      pose.handBlend = env;
      pose.handOffset = [
        (0.24 + swayWave * 0.28) * env,
        (1.08 + Math.max(0, pumpWave) * 0.34) * env,
        (0.18 + Math.cos(progress * Math.PI * 6) * 0.22) * env,
      ];
      pose.handRot = [
        (-1.35 + pumpWave * 0.35) * env,
        swayWave * 0.45 * env,
        (-0.25 + swayWave * 0.4) * env,
      ];
      pose.gripOverride = progress < 0.76 ? 0.98 : 0.12;

      // Rapid party strobe palette (gold -> magenta -> emerald -> cyan)
      const partyColors = [0xfbbf24, 0xf43f5e, 0x34d399, 0x38bdf8, 0xe879f9];
      const colorIdx = Math.floor(progress * 15) % partyColors.length;
      pose.visorColorHex = partyColors[colorIdx];
      pose.visorTintWeight = env * 0.95;
      pose.visorIntensityBoost = env * (1.25 + hopPhase * 0.65);
      pose.coreSpinMultiplier = 1 + env * 8.5;
      break;
    }
  }

  return pose;
}

/**
 * Chooses an automatic bot emote in response to a completed bot move.
 */
export function choosePostMoveEmote(opts: {
  isCheckmate: boolean;
  isCheck: boolean;
  captured?: string;
  moveCount: number;
}): { kind: RobotEmoteKind; quip: string } {
  if (opts.isCheckmate) {
    return {
      kind: "celebrate",
      quip: "CHECKMATE! Bow down to the silicon champion!",
    };
  }
  if (opts.isCheck) {
    return opts.moveCount % 2 === 0
      ? { kind: "glare", quip: "Check. Watch your king." }
      : { kind: "salute", quip: "Check. Your move, human." };
  }
  if (opts.captured) {
    const heavy = opts.captured === "q" || opts.captured === "r";
    if (heavy) {
      return { kind: "glare", quip: "I'll be taking that. Thank you." };
    }
    return opts.moveCount % 2 === 0
      ? { kind: "shake", quip: "You left that undefended?" }
      : { kind: "shrug", quip: "Free material. Too easy." };
  }
  const cycle: RobotEmoteKind[] = ["nod", "shrug", "beckon"];
  const kind = cycle[opts.moveCount % cycle.length];
  return { kind, quip: pickEmoteQuip(kind, opts.moveCount) };
}

/**
 * Decides whether the robot executes a move with its physical hand, via
 * hands-free telepathy, or by vaporizing a captured piece with eye lasers.
 */
export function chooseRobotMoveStyle(opts: {
  preference: RobotMoveStylePreference;
  isCapture: boolean;
  isCastle: boolean;
  moveCount: number;
  isE2ETest?: boolean;
}): RobotMoveStyle {
  if (opts.isE2ETest || opts.isCastle) return "hand";
  if (opts.preference === "hand") return "hand";
  if (opts.preference === "telepathy") return "telepathy";
  if (opts.preference === "laser") {
    return opts.isCapture ? "laser" : "telepathy";
  }
  // Auto mix: frequently vaporize captures with eye lasers, and periodically
  // use telepathy on regular moves so the bot feels playfully overpowered.
  if (opts.isCapture) {
    return opts.moveCount % 3 !== 0 ? "laser" : "hand";
  }
  return opts.moveCount % 3 === 1 ? "telepathy" : "hand";
}
