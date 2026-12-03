/**
 * Shared types, constants and AI helpers for the 3D air hockey minigame.
 *
 * World space: White defends +Z, Black defends -Z. The host simulates the
 * puck; the guest sends its mallet position and interpolates snapshots.
 */

export type AirColor = "w" | "b";

export type AirScores = { w: number; b: number };

export type AirMallet = { x: number; z: number };

export type AirPuckState = { x: number; z: number; vx: number; vz: number };

export type AirSnapshot = {
  puck: AirPuckState;
  mallets: { w: AirMallet; b: AirMallet };
  scores: AirScores;
  server: AirColor;
  winner: AirColor | null;
  rallyKey: number;
};

export const AIR_WIN_SCORE = 7;
export const AIR_TABLE_HALF_WIDTH = 2.15;
export const AIR_TABLE_HALF_LENGTH = 2.45;
export const AIR_GOAL_HALF_WIDTH = 0.82;
export const AIR_PUCK_RADIUS = 0.18;
export const AIR_MALLET_RADIUS = 0.32;
export const AIR_MALLET_MIN_Z = 0.44;
export const AIR_MALLET_MAX_Z = 2.14;
export const AIR_MALLET_MAX_X = AIR_TABLE_HALF_WIDTH - AIR_MALLET_RADIUS;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function predictPuckAtRelZ(
  puck: AirPuckState,
  sign: -1 | 1,
  targetRelZ: number,
): number {
  let x = puck.x;
  let relZ = puck.z * sign;
  let vx = puck.vx;
  let relVz = puck.vz * sign;
  const sideLimit = AIR_TABLE_HALF_WIDTH - AIR_PUCK_RADIUS;
  const dt = 1 / 60;

  for (let step = 0; step < 80; step += 1) {
    x += vx * dt;
    relZ += relVz * dt;
    vx *= 0.986;
    relVz *= 0.986;

    if (x > sideLimit) {
      x = sideLimit;
      vx = -Math.abs(vx) * 0.88;
    } else if (x < -sideLimit) {
      x = -sideLimit;
      vx = Math.abs(vx) * 0.88;
    }

    if (relVz > 0 && relZ >= targetRelZ) {
      return x;
    }
    if (Math.hypot(vx, relVz) < 0.05) {
      return x;
    }
  }
  return x;
}

/**
 * Projects a straight or single-bank shot line to the opponent's Z depth to
 * estimate how much lateral clearance it has around the defending mallet.
 */
function shotClearanceAtOppZ(
  startX: number,
  startRelZ: number,
  virtualGoalX: number,
  oppX: number,
  oppRelZ: number,
): number {
  const goalRelZ = -AIR_TABLE_HALF_LENGTH;
  const totalDz = goalRelZ - startRelZ;
  if (Math.abs(totalDz) < 0.05) return 0;
  const frac = clamp((oppRelZ - startRelZ) / totalDz, 0, 1);
  let x = startX + (virtualGoalX - startX) * frac;
  const sideLimit = AIR_TABLE_HALF_WIDTH - AIR_PUCK_RADIUS;
  // Unfold one reflection across sideLimit
  if (x > sideLimit) x = 2 * sideLimit - x;
  else if (x < -sideLimit) x = -2 * sideLimit - x;
  return Math.abs(x - oppX);
}

function chooseBestAttackLine(
  puckX: number,
  relZ: number,
  opponentMallet: AirMallet,
  sign: -1 | 1,
  opponentVelX = 0,
): { ux: number; urZ: number } {
  const oppRelZ = opponentMallet.z * sign;
  const sideLimit = AIR_TABLE_HALF_WIDTH - AIR_PUCK_RADIUS;
  const directOffset = AIR_GOAL_HALF_WIDTH * 0.65;
  const bankTarget = AIR_GOAL_HALF_WIDTH * 0.42;
  // Shoot behind the player's lateral momentum when they are scrambling.
  const wrongFootDir =
    Math.abs(opponentVelX) > 0.8 ? -Math.sign(opponentVelX) : 0;

  const candidates = [
    { virtualX: -directOffset, bonus: 0.2 },
    { virtualX: directOffset, bonus: 0.2 },
    { virtualX: -2 * sideLimit + bankTarget, bonus: 0 },
    { virtualX: 2 * sideLimit - bankTarget, bonus: 0 },
  ];

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const clearance = shotClearanceAtOppZ(
      puckX,
      relZ,
      cand.virtualX,
      opponentMallet.x,
      oppRelZ,
    );
    const wrongFootBonus =
      wrongFootDir !== 0 && Math.sign(cand.virtualX) === wrongFootDir ? 0.55 : 0;
    const score = clearance + cand.bonus + wrongFootBonus;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  const dx = best.virtualX - puckX;
  const drZ = -AIR_TABLE_HALF_LENGTH - relZ;
  const len = Math.hypot(dx, drZ) || 1;
  return { ux: dx / len, urZ: drZ / len };
}

/**
 * Computes the AI mallet's target position and speed:
 *  - predicts incoming shots with side-wall bounces even before center crossing;
 *  - circles safely behind pucks that slip past the mallet to avoid own goals;
 *  - chooses direct corner shots or side-wall bank shots to beat a blocking
 *    opponent mallet;
 *  - guards the goal along the shot-angle bisector when defending.
 */
export function airHockeyAiTarget(
  puck: AirPuckState,
  aiMallet: AirMallet,
  opponentMallet: AirMallet,
  aiColor: AirColor = "b",
  opponentVel: { x: number; z: number } = { x: 0, z: 0 },
): { x: number; z: number; speed: number } {
  const sign: -1 | 1 = aiColor === "b" ? -1 : 1;
  const relZ = puck.z * sign;
  const relVz = puck.vz * sign;
  const relAiZ = aiMallet.z * sign;

  // 1. If the puck is behind (or beside on the goal side of) the AI mallet,
  //    loop wide around it first so we never knock it into our own goal.
  const safeClearance = AIR_MALLET_RADIUS + AIR_PUCK_RADIUS + 0.14;
  if (relZ > 0.15 && relAiZ <= relZ + 0.04) {
    const sideDir =
      Math.abs(puck.x) > 0.25
        ? puck.x >= 0
          ? -1
          : 1
        : aiMallet.x >= puck.x
          ? 1
          : -1;
    let escapeX = puck.x + sideDir * (safeClearance + 0.08);
    if (Math.abs(escapeX) > AIR_MALLET_MAX_X) {
      escapeX = puck.x - sideDir * (safeClearance + 0.08);
    }
    escapeX = clamp(escapeX, -AIR_MALLET_MAX_X, AIR_MALLET_MAX_X);

    const laterallyClear = Math.abs(aiMallet.x - puck.x) >= safeClearance;
    if (!laterallyClear) {
      const clearRelZ = Math.min(
        relAiZ,
        Math.max(AIR_MALLET_MIN_Z, relZ - (safeClearance + 0.06)),
      );
      return { x: escapeX, z: sign * clearRelZ, speed: 7.0 };
    }
    if (
      relAiZ >= AIR_MALLET_MAX_Z - 0.08 &&
      Math.abs(puck.x) > AIR_GOAL_HALF_WIDTH
    ) {
      const clearX = clamp(
        puck.x - Math.sign(puck.x) * 0.15,
        -AIR_MALLET_MAX_X,
        AIR_MALLET_MAX_X,
      );
      return { x: clearX, z: sign * (relZ - 0.2), speed: 6.8 };
    }
    const targetRelZ = clamp(
      relZ + safeClearance,
      AIR_MALLET_MIN_Z,
      AIR_MALLET_MAX_Z,
    );
    return { x: escapeX, z: sign * targetRelZ, speed: 7.0 };
  }

  // 2. Incoming puck: meet it on a defensive line instead of only parking on
  //    the crease. Staying goal-side of the puck keeps deflections safe while
  //    the higher speed lets the AI cut off wide shots before they reach goal.
  if (relVz > 0.45 && relZ < 2.05) {
    const interceptRelZ = clamp(
      Math.max(relZ + 0.34, relZ >= 0.1 ? 1.34 : 1.62),
      AIR_MALLET_MIN_Z + 0.2,
      AIR_MALLET_MAX_Z - 0.02,
    );
    const predX = predictPuckAtRelZ(puck, sign, interceptRelZ);
    const guardX = clamp(
      predX,
      -AIR_GOAL_HALF_WIDTH * 1.35,
      AIR_GOAL_HALF_WIDTH * 1.35,
    );
    return {
      x: guardX,
      z: sign * interceptRelZ,
      speed: relVz > 2.4 ? 8.4 : 7.2,
    };
  }

  // 3. Puck is in AI's half and AI is safely behind it -> line up & strike
  //    via direct corner or wall-bank shot around the opponent mallet.
  if (relZ >= -0.05 && relZ <= 2.08 && relAiZ > relZ + 0.04) {
    const { ux, urZ } = chooseBestAttackLine(
      puck.x,
      relZ,
      opponentMallet,
      sign,
      opponentVel.x,
    );

    // Wind up further behind the puck so the strike arrives with real pace
    // instead of nudging it forward from contact range.
    const windUp = 0.7;
    const approachX = clamp(
      puck.x - ux * windUp,
      -AIR_MALLET_MAX_X,
      AIR_MALLET_MAX_X,
    );
    const approachRelZ = clamp(
      relZ - urZ * windUp,
      AIR_MALLET_MIN_Z,
      AIR_MALLET_MAX_Z,
    );

    const aligned =
      Math.abs(aiMallet.x - approachX) < 0.55 && relAiZ > relZ + 0.04;
    if (!aligned) {
      return { x: approachX, z: sign * approachRelZ, speed: 7.4 };
    }

    const strikeX = clamp(
      puck.x + ux * 0.24,
      -AIR_MALLET_MAX_X,
      AIR_MALLET_MAX_X,
    );
    const strikeRelZ = clamp(
      relZ + urZ * 0.3,
      AIR_MALLET_MIN_Z,
      AIR_MALLET_MAX_Z,
    );
    return { x: strikeX, z: sign * strikeRelZ, speed: 8.6 };
  }

  // 4. No immediate strike: press toward the center line when the puck is far
  //    away, then collapse back to cut the shooting angle.
  const pressing = relZ < 0.05 && Math.abs(relVz) < 0.45;
  const guardRelZ = pressing ? 1.26 : 1.58;
  const distToGoal = Math.max(0.4, AIR_TABLE_HALF_LENGTH - relZ);
  const bisectorFrac = clamp(
    (AIR_TABLE_HALF_LENGTH - guardRelZ) / distToGoal,
    0.15,
    0.78,
  );
  return {
    x: clamp(
      puck.x * bisectorFrac,
      -AIR_GOAL_HALF_WIDTH * 1.15,
      AIR_GOAL_HALF_WIDTH * 1.15,
    ),
    z: sign * guardRelZ,
    speed: pressing ? 6.0 : 5.6,
  };
}

export function initialAirScores(): AirScores {
  return { w: 0, b: 0 };
}

export function airOpponent(color: AirColor): AirColor {
  return color === "w" ? "b" : "w";
}

export function airMatchWinner(scores: AirScores): AirColor | null {
  if (scores.w >= AIR_WIN_SCORE) return "w";
  if (scores.b >= AIR_WIN_SCORE) return "b";
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseMallet(raw: unknown): AirMallet | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!isNumber(value.x) || !isNumber(value.z)) return null;
  return { x: value.x, z: value.z };
}

export function parseAirSnapshot(raw: unknown): AirSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const puck = value.puck as Record<string, unknown> | undefined;
  const mallets = value.mallets as Record<string, unknown> | undefined;
  const scores = value.scores as Record<string, unknown> | undefined;
  if (
    !puck ||
    !isNumber(puck.x) ||
    !isNumber(puck.z) ||
    !isNumber(puck.vx) ||
    !isNumber(puck.vz) ||
    !mallets ||
    !scores
  ) {
    return null;
  }
  const w = parseMallet(mallets.w);
  const b = parseMallet(mallets.b);
  if (!w || !b) return null;
  if (!isNumber(scores.w) || !isNumber(scores.b)) return null;
  if (value.server !== "w" && value.server !== "b") return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    puck: { x: puck.x, z: puck.z, vx: puck.vx, vz: puck.vz },
    mallets: { w, b },
    scores: {
      w: Math.max(0, Math.floor(scores.w)),
      b: Math.max(0, Math.floor(scores.b)),
    },
    server: value.server,
    winner,
    rallyKey: isNumber(value.rallyKey) ? Math.floor(value.rallyKey) : 0,
  };
}
