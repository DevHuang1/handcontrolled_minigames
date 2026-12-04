/**
 * Shared types, rules and AI helpers for the 3D badminton minigame.
 *
 * World space: White defends +Z, Black defends -Z. Rackets live on the planes
 * at ±BAD_RACKET_Z and move in X/Y; the shuttle flies in full 3D with gravity,
 * drag and a net crossing check. The host owns the simulation and snapshots.
 */

export type BadColor = "w" | "b";

export type BadScores = { w: number; b: number };

export type BadRacket = { x: number; y: number };

export type BadSnapshot = {
  shuttle: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
  rackets: { w: BadRacket; b: BadRacket };
  scores: BadScores;
  server: BadColor;
  winner: BadColor | null;
  rallyKey: number;
};

export const BAD_WIN_SCORE = 7;
export const BAD_COURT_HALF_WIDTH = 2.55;
export const BAD_COURT_HALF_LENGTH = 3.25;
export const BAD_NET_HEIGHT = 1.35;
export const BAD_RACKET_Z = 2.35;
export const BAD_RACKET_HALF = 0.62;
export const BAD_RACKET_MAX_X = BAD_COURT_HALF_WIDTH - 0.25;
export const BAD_RACKET_MIN_Y = 0.7;
export const BAD_RACKET_MAX_Y = 2.65;
export const BAD_SHUTTLE_FLOOR = 0.12;
export const BAD_GRAVITY = 7.2;
export const BAD_DRAG = 0.095;
export const BAD_MAX_VX = 5.2;

export type BadShuttleState = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function advanceShuttle(shuttle: BadShuttleState, dt: number): void {
  shuttle.vy -= BAD_GRAVITY * dt;
  const speed = Math.hypot(shuttle.vx, shuttle.vy, shuttle.vz);
  const drag = 1 / (1 + BAD_DRAG * speed * dt);
  shuttle.vx *= drag;
  shuttle.vy *= drag;
  shuttle.vz *= drag;
  shuttle.x += shuttle.vx * dt;
  shuttle.y += shuttle.vy * dt;
  shuttle.z += shuttle.vz * dt;
}

type ShotFlightSummary = {
  clearedNet: boolean;
  netY: number;
  landX: number;
  landZ: number;
  flightTime: number;
};

function simulateBadmintonShot(
  start: { x: number; y: number; z: number },
  vel: { vx: number; vy: number; vz: number },
): ShotFlightSummary {
  const s: BadShuttleState = { ...start, ...vel };
  const dt = 1 / 120;
  let clearedNet = false;
  let netY = 0;
  let flightTime = 0;

  for (let step = 0; step < 480; step += 1) {
    const prevZ = s.z;
    advanceShuttle(s, dt);
    flightTime += dt;

    if ((prevZ > 0 && s.z <= 0) || (prevZ < 0 && s.z >= 0)) {
      netY = s.y;
      if (s.y < BAD_NET_HEIGHT) {
        return {
          clearedNet: false,
          netY: s.y,
          landX: s.x,
          landZ: s.z,
          flightTime,
        };
      }
      clearedNet = true;
    }

    if (s.y <= BAD_SHUTTLE_FLOOR) {
      return {
        clearedNet,
        netY,
        landX: s.x,
        landZ: s.z,
        flightTime,
      };
    }
  }

  return {
    clearedNet,
    netY,
    landX: s.x,
    landZ: s.z,
    flightTime,
  };
}

/**
 * Computes a drag- and gravity-compensated AI return shot that reliably clears
 * the badminton net, wrong-foots moving opponents, mixes smashes/drops/clears,
 * and lands inside the opponent's wide court.
 */
export function computeBadmintonAiReturn(
  shuttle: BadShuttleState,
  racket: BadRacket,
  opponentX: number,
  aiColor: BadColor = "b",
  opponentVelX = 0,
  rallyShotCount = 0,
): { vx: number; vy: number; vz: number } {
  const targetSign = aiColor === "b" ? 1 : -1;
  const maxSafeX = BAD_COURT_HALF_WIDTH - 0.28;

  // Project opponent movement to wrong-foot sprints or target the largest open side.
  const projectedOppX = clamp(
    opponentX + clamp(opponentVelX, -4, 4) * 0.25,
    -BAD_RACKET_MAX_X,
    BAD_RACKET_MAX_X,
  );
  const cornerInset = 0.12 + (rallyShotCount % 3) * 0.07;
  const sprinting = Math.abs(opponentVelX) > 1.2;
  const centered = Math.abs(projectedOppX) < 0.5 && !sprinting;

  let targetX: number;
  if (sprinting) {
    targetX =
      opponentVelX > 0
        ? clamp(-maxSafeX + cornerInset, -maxSafeX, -0.75)
        : clamp(maxSafeX - cornerInset, 0.75, maxSafeX);
  } else if (centered && rallyShotCount % 4 === 3) {
    // Occasional body jam keeps the player from camping on the corners.
    targetX = clamp(
      projectedOppX + (shuttle.x >= 0 ? 0.32 : -0.32),
      -maxSafeX,
      maxSafeX,
    );
  } else {
    const leftGap = projectedOppX - -maxSafeX;
    const rightGap = maxSafeX - projectedOppX;
    if (Math.abs(leftGap - rightGap) > 0.25) {
      targetX =
        leftGap > rightGap
          ? clamp(
              -maxSafeX + cornerInset - (shuttle.x - racket.x) * 0.15,
              -maxSafeX,
              -0.65,
            )
          : clamp(
              maxSafeX - cornerInset - (shuttle.x - racket.x) * 0.15,
              0.65,
              maxSafeX,
            );
    } else {
      const lane = 0.18 + (rallyShotCount % 3) * 0.06;
      targetX = shuttle.x >= 0 ? -(maxSafeX - lane) : maxSafeX - lane;
    }
  }

  // Choose target depth and vertical arc based on shuttle height & rally mix.
  const highAttack = shuttle.y >= 1.78;
  const deceptiveDrop =
    !highAttack && shuttle.y >= 1.22 && rallyShotCount % 4 === 2;
  const flatDrive =
    !highAttack && !deceptiveDrop && shuttle.y >= 1.42 && rallyShotCount % 5 === 3;

  let targetZMag: number;
  let desiredVy: number;
  if (highAttack) {
    // High contact: steep smash or a deep, flat drive into the back corner.
    targetZMag = rallyShotCount % 3 === 0 ? 1.95 : 2.4;
    desiredVy = 0.9;
  } else if (deceptiveDrop) {
    // Tight cross-court net drop to pull the player forward off balance.
    targetZMag = 1.0 + (rallyShotCount % 2) * 0.2;
    desiredVy = 2.6;
  } else if (flatDrive) {
    // Mid-height attacking drive to the deep corner.
    targetZMag = 2.82;
    desiredVy = 1.85;
  } else if (shuttle.y >= 1.28) {
    // Medium-height push to the deep corner.
    targetZMag = 2.65;
    desiredVy = 2.85;
  } else {
    // Low scramble: high defensive clear into the back corner.
    targetZMag = 2.75;
    desiredVy = 4.85;
  }

  const start = { x: shuttle.x, y: shuttle.y, z: shuttle.z };
  const minNetY = BAD_NET_HEIGHT + (highAttack ? 0.12 : 0.18);

  let vy = desiredVy;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const check = simulateBadmintonShot(start, {
      vx: 0,
      vy,
      vz: targetSign * 4.8,
    });
    if (check.netY >= minNetY) break;
    vy += 0.45;
  }

  // Binary search vz magnitude so the shuttle lands near targetZMag in bounds.
  let lowVz = 2.0;
  let highVz = 8.0;
  let bestVzMag = 5.0;
  for (let iter = 0; iter < 12; iter += 1) {
    const mid = (lowVz + highVz) * 0.5;
    const sim = simulateBadmintonShot(start, {
      vx: 0,
      vy,
      vz: targetSign * mid,
    });
    if (!sim.clearedNet || sim.netY < BAD_NET_HEIGHT + 0.12) {
      highVz = mid;
      continue;
    }
    bestVzMag = mid;
    if (targetSign * sim.landZ < targetZMag) {
      lowVz = mid;
    } else {
      highVz = mid;
    }
  }

  let finalSim = simulateBadmintonShot(start, {
    vx: 0,
    vy,
    vz: targetSign * bestVzMag,
  });
  while (
    (!finalSim.clearedNet || finalSim.netY < BAD_NET_HEIGHT + 0.12) &&
    vy < 7.4
  ) {
    vy += 0.35;
    finalSim = simulateBadmintonShot(start, {
      vx: 0,
      vy,
      vz: targetSign * bestVzMag,
    });
  }

  let vx = clamp(
    (targetX - shuttle.x) / Math.max(0.25, finalSim.flightTime * 0.88),
    -BAD_MAX_VX,
    BAD_MAX_VX,
  );
  const refined = simulateBadmintonShot(start, {
    vx,
    vy,
    vz: targetSign * bestVzMag,
  });
  if (Math.abs(refined.landX) > BAD_COURT_HALF_WIDTH - 0.15) {
    const ratio =
      (BAD_COURT_HALF_WIDTH - 0.22) / Math.max(0.2, Math.abs(refined.landX));
    vx = clamp(vx * ratio, -BAD_MAX_VX, BAD_MAX_VX);
  }

  return { vx, vy, vz: targetSign * bestVzMag };
}

/**
 * Simulates the shuttle's gravity and drag forward to the AI racket plane.
 * Returns null when it will hit the floor or net first, so the AI can reset
 * instead of chasing an unreachable shuttle.
 */
export function badmintonAiTarget(
  shuttle: BadShuttleState,
  planeZ: number,
): { x: number; y: number } | null {
  const aiSign = planeZ < 0 ? -1 : 1;
  if (shuttle.vz * aiSign <= 0.01) return null;
  const s: BadShuttleState = { ...shuttle };
  const dt = 1 / 120;
  for (let step = 0; step < 360; step += 1) {
    const previousZ = s.z;
    advanceShuttle(s, dt);
    const crossedNet = (previousZ > 0 && s.z <= 0) || (previousZ < 0 && s.z >= 0);
    if (crossedNet && s.y < BAD_NET_HEIGHT) return null;
    if (s.y <= BAD_SHUTTLE_FLOOR) return null;
    if (s.vz * aiSign > 0 && (aiSign < 0 ? s.z <= planeZ : s.z >= planeZ)) {
      return { x: s.x, y: s.y };
    }
  }
  return null;
}

/**
 * Predicts whether the AI should intercept an incoming shuttle, returning null
 * if it will hit the net, fall short of the racket plane, or land clearly out
 * of bounds (so the AI lets opponent faults drop for a free point).
 */
export function badmintonAiIntercept(
  shuttle: BadShuttleState,
  planeZ: number,
): { x: number; y: number; eta: number } | null {
  const aiSign = planeZ < 0 ? -1 : 1;
  if (shuttle.vz * aiSign <= 0.01) return null;
  const s: BadShuttleState = { ...shuttle };
  const dt = 1 / 120;
  let atPlane: { x: number; y: number; eta: number } | null = null;

  for (let step = 0; step < 420; step += 1) {
    const previousZ = s.z;
    advanceShuttle(s, dt);
    const crossedNet = (previousZ > 0 && s.z <= 0) || (previousZ < 0 && s.z >= 0);
    if (crossedNet && s.y < BAD_NET_HEIGHT) return null;

    if (!atPlane && s.vz * aiSign > 0 && (aiSign < 0 ? s.z <= planeZ : s.z >= planeZ)) {
      if (
        s.y < 0.45 ||
        s.y > 2.95 ||
        Math.abs(s.x) > BAD_COURT_HALF_WIDTH + 0.4
      ) {
        return null;
      }
      atPlane = { x: s.x, y: s.y, eta: (step + 1) * dt };
    }

    if (s.y <= BAD_SHUTTLE_FLOOR) {
      if (!atPlane) return null;
      const inBounds =
        Math.abs(s.x) <= BAD_COURT_HALF_WIDTH + 0.25 &&
        Math.abs(s.z) <= BAD_COURT_HALF_LENGTH + 0.25;
      return inBounds ? atPlane : null;
    }

    if (
      Math.abs(s.x) > BAD_COURT_HALF_WIDTH + 0.9 ||
      Math.abs(s.z) > BAD_COURT_HALF_LENGTH + 1.2
    ) {
      return null;
    }
  }
  return atPlane;
}


/**
 * Projects where an in-flight shuttlecock will land on the court floor so the
 * arena can display a subtle depth-perception target ring.
 */
export function predictBadmintonLanding(
  shuttle: BadShuttleState,
): { x: number; z: number; eta: number } | null {
  if (Math.hypot(shuttle.vx, shuttle.vy, shuttle.vz) < 0.05) return null;
  const s: BadShuttleState = { ...shuttle };
  const dt = 1 / 90;
  for (let step = 0; step < 360; step += 1) {
    const prevZ = s.z;
    advanceShuttle(s, dt);
    const crossedNet = (prevZ > 0 && s.z <= 0) || (prevZ < 0 && s.z >= 0);
    if (crossedNet && s.y < BAD_NET_HEIGHT) return null;
    if (s.y <= BAD_SHUTTLE_FLOOR) {
      if (
        Math.abs(s.x) > BAD_COURT_HALF_WIDTH + 0.5 ||
        Math.abs(s.z) > BAD_COURT_HALF_LENGTH + 0.6
      ) {
        return null;
      }
      return { x: s.x, z: s.z, eta: (step + 1) * dt };
    }
  }
  return null;
}

export function initialBadScores(): BadScores {
  return { w: 0, b: 0 };
}

export function badOpponent(color: BadColor): BadColor {
  return color === "w" ? "b" : "w";
}

export function badMatchWinner(scores: BadScores): BadColor | null {
  if (scores.w >= BAD_WIN_SCORE) return "w";
  if (scores.b >= BAD_WIN_SCORE) return "b";
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseRacket(raw: unknown): BadRacket | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!isNumber(value.x) || !isNumber(value.y)) return null;
  return { x: value.x, y: value.y };
}

export function parseBadSnapshot(raw: unknown): BadSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const shuttle = value.shuttle as Record<string, unknown> | undefined;
  const rackets = value.rackets as Record<string, unknown> | undefined;
  const scores = value.scores as Record<string, unknown> | undefined;
  if (
    !shuttle ||
    !["x", "y", "z", "vx", "vy", "vz"].every((key) => isNumber(shuttle[key])) ||
    !rackets ||
    !scores ||
    !isNumber(scores.w) ||
    !isNumber(scores.b)
  ) {
    return null;
  }
  const w = parseRacket(rackets.w);
  const b = parseRacket(rackets.b);
  if (!w || !b) return null;
  if (value.server !== "w" && value.server !== "b") return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  return {
    shuttle: {
      x: shuttle.x as number,
      y: shuttle.y as number,
      z: shuttle.z as number,
      vx: shuttle.vx as number,
      vy: shuttle.vy as number,
      vz: shuttle.vz as number,
    },
    rackets: { w, b },
    scores: {
      w: Math.max(0, Math.floor(scores.w)),
      b: Math.max(0, Math.floor(scores.b)),
    },
    server: value.server,
    winner,
    rallyKey: isNumber(value.rallyKey) ? Math.floor(value.rallyKey) : 0,
  };
}
