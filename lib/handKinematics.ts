export type Vec3Tuple = [number, number, number];

export type NaturalHandMoveSample = {
  /** World-space target position for the hand */
  handPos: Vec3Tuple;
  /** World-space position for the carried piece (valid when carrying is true) */
  piecePos: Vec3Tuple;
  /** Whether the hand is currently gripping/carrying the piece */
  carrying: boolean;
  /** Target finger grip amount (0 = open palm, 1 = closed pinch/fist) */
  grip: number;
  /** Natural wrist pitch (X) and roll (Z) accents */
  wristPitch: number;
  wristRoll: number;
  /** Normalized progress of castling secondary rook glide (0..1) */
  castleProgress: number;
  /** Legacy segment index (0..6) and segment progress (0..1) for diagnostics */
  segment: number;
  segmentT: number;
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Quintic minimum-jerk easing (Flash & Hogan biological arm movement model):
 * zero velocity AND zero acceleration at both ends of a reach, producing
 * fluid, organic human-like starts and stops instead of mechanical snaps.
 */
export function minimumJerk(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * u * (10 + u * (-15 + 6 * u));
}

/**
 * Evaluates a quadratic Bézier curve at parameter `t` in [0, 1].
 */
function quadBezier(
  p0: Vec3Tuple,
  p1: Vec3Tuple,
  p2: Vec3Tuple,
  t: number,
): Vec3Tuple {
  const u = clamp(t, 0, 1);
  const inv = 1 - u;
  return [
    inv * inv * p0[0] + 2 * inv * u * p1[0] + u * u * p2[0],
    inv * inv * p0[1] + 2 * inv * u * p1[1] + u * u * p2[1],
    inv * inv * p0[2] + 2 * inv * u * p1[2] + u * u * p2[2],
  ];
}

/**
 * Evaluates a smooth, 5-phase biological chess hand move trajectory:
 * 1. Approach & finger pre-shaping along a curved Bézier arc
 * 2. Tactile grasp settle around the piece
 * 3. Minimum-jerk parabolic carry arc scaled by travel distance
 * 4. Soft touchdown & finger release
 * 5. Relaxed curved return to resting pose
 */
export function evaluateNaturalHandMove(
  restPos: Vec3Tuple,
  fromPos: Vec3Tuple,
  toPos: Vec3Tuple,
  normT: number,
): NaturalHandMoveSample {
  const t = clamp(normT, 0, 1);
  const graspHeight = 0.88;
  const boardDist = Math.hypot(toPos[0] - fromPos[0], toPos[2] - fromPos[2]);
  // Short pawn pushes stay low & graceful; long moves arc smoothly over pieces
  const carryArcHeight = clamp(0.62 + boardDist * 0.16, 0.72, 1.52);

  const pickPoint: Vec3Tuple = [fromPos[0], graspHeight, fromPos[2]];

  // Curved approach control point (lifts gently and curves slightly outward)
  const approachMid: Vec3Tuple = [
    lerp(restPos[0], fromPos[0], 0.52) + 0.16,
    Math.max(restPos[1], graspHeight) + 0.58,
    lerp(restPos[2], fromPos[2], 0.45),
  ];
  const returnMid: Vec3Tuple = [
    lerp(toPos[0], restPos[0], 0.48) + 0.14,
    Math.max(restPos[1], graspHeight) + 0.52,
    lerp(toPos[2], restPos[2], 0.55),
  ];

  // Lateral travel direction for subtle wrist banking during the carry arc
  const travelDx = toPos[0] - fromPos[0];

  // Phase 1: Approach & pre-shape fingers (0.00 .. 0.25)
  if (t < 0.25) {
    const u = minimumJerk(t / 0.25);
    const handPos = quadBezier(restPos, approachMid, pickPoint, u);
    // Open fingers slightly wider right before grasping
    const preOpen = Math.sin(u * Math.PI);
    return {
      handPos,
      piecePos: [fromPos[0], fromPos[1], fromPos[2]],
      carrying: false,
      grip: lerp(0.18, 0.05, preOpen),
      wristPitch: -0.18 * u,
      wristRoll: -0.08 * preOpen,
      castleProgress: 0,
      segment: u < 0.5 ? 0 : 1,
      segmentT: (u * 2) % 1,
    };
  }

  // Phase 2: Tactile grasp beat (0.25 .. 0.34)
  if (t < 0.34) {
    const u = minimumJerk((t - 0.25) / 0.09);
    const settleDip = Math.sin(u * Math.PI) * 0.04;
    return {
      handPos: [fromPos[0], graspHeight - settleDip, fromPos[2]],
      piecePos: [fromPos[0], fromPos[1], fromPos[2]],
      carrying: u > 0.45,
      grip: lerp(0.06, 0.94, u),
      wristPitch: lerp(-0.18, -0.06, u),
      wristRoll: lerp(-0.04, 0.08, u),
      castleProgress: 0,
      segment: 2,
      segmentT: u,
    };
  }

  // Phase 3: Minimum-jerk parabolic carry arc (0.34 .. 0.68)
  if (t < 0.68) {
    const rawU = (t - 0.34) / 0.34;
    const u = minimumJerk(rawU);
    const arcLift = Math.sin(u * Math.PI) * carryArcHeight;
    const hx = lerp(fromPos[0], toPos[0], u);
    const hz = lerp(fromPos[2], toPos[2], u);
    const hy = graspHeight + arcLift;
    const pieceY = fromPos[1] + arcLift * 0.92;
    const bank = clamp(-travelDx * 0.055, -0.22, 0.22) * Math.sin(u * Math.PI);
    return {
      handPos: [hx, hy, hz],
      piecePos: [hx, pieceY, hz],
      carrying: true,
      grip: 0.94,
      wristPitch: -0.06 + Math.cos(u * Math.PI) * 0.1,
      wristRoll: 0.08 + bank,
      castleProgress: clamp((rawU - 0.15) / 0.75, 0, 1),
      segment: rawU < 0.5 ? 3 : 4,
      segmentT: (rawU * 2) % 1,
    };
  }

  // Phase 4: Soft placement & release (0.68 .. 0.78)
  if (t < 0.78) {
    const u = minimumJerk((t - 0.68) / 0.1);
    const releaseLift = u * 0.14;
    return {
      handPos: [toPos[0], graspHeight + releaseLift, toPos[2]],
      piecePos: [toPos[0], toPos[1], toPos[2]],
      carrying: u < 0.28,
      grip: lerp(0.94, 0.1, u),
      wristPitch: lerp(-0.12, 0.08, u),
      wristRoll: lerp(0.08, -0.05, u),
      castleProgress: 1,
      segment: 5,
      segmentT: u,
    };
  }

  // Phase 5: Relaxed curved return to rest (0.78 .. 1.00)
  const u = minimumJerk((t - 0.78) / 0.22);
  const releaseStart: Vec3Tuple = [toPos[0], graspHeight + 0.14, toPos[2]];
  const handPos = quadBezier(releaseStart, returnMid, restPos, u);
  return {
    handPos,
    piecePos: [toPos[0], toPos[1], toPos[2]],
    carrying: false,
    grip: lerp(0.1, 0.2, u),
    wristPitch: lerp(0.08, 0, u),
    wristRoll: lerp(-0.05, 0, u),
    castleProgress: 1,
    segment: 6,
    segmentT: u,
  };
}

/**
 * Computes natural wrist yaw (forearm alignment) and subtle velocity-driven
 * wrist banking/pitch so the hand aligns organically with the reaching arm.
 *
 * `facingSign`: +1 for robot (faces +Z), -1 for human (faces -Z).
 */
export function computeNaturalWristOrientation(opts: {
  shoulderLocal: Vec3Tuple;
  handLocal: Vec3Tuple;
  velocityLocal: Vec3Tuple;
  facingSign: 1 | -1;
}): { yaw: number; bankRoll: number; velPitch: number } {
  const dx = opts.handLocal[0] - opts.shoulderLocal[0];
  const dz = opts.handLocal[2] - opts.shoulderLocal[2];
  // Hand geometry fingers extend along local -Z:
  // - Human (facingSign = -1, faces -Z): base yaw is 0; yaw = atan2(-dx, -dz) points -Z toward forearm.
  // - Robot (facingSign = +1, faces +Z): base yaw is Math.PI; yaw = Math.PI + atan2(dx, dz) points -Z toward +Z forearm.
  const baseYaw = opts.facingSign === 1 ? Math.PI : 0;
  const rawDeltaYaw =
    opts.facingSign === 1
      ? Math.atan2(dx, Math.max(0.25, dz))
      : Math.atan2(-dx, Math.max(0.25, -dz));
  const yaw = baseYaw + clamp(rawDeltaYaw * 0.72, -0.58, 0.58);
  const bankRoll = clamp(-opts.velocityLocal[0] * 0.045 * opts.facingSign, -0.24, 0.24);
  const velPitch = clamp(opts.velocityLocal[1] * 0.035, -0.18, 0.18);
  return { yaw, bankRoll, velPitch };
}
