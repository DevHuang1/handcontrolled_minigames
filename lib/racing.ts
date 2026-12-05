import {
  isRaceBgmTrackId,
  type RaceBgmTrackId,
} from "./audio";
import {
  isRaceEnvId,
  type RaceEnvId,
} from "./racingEnvironments";
import {
  isRaceCarId,
  type RaceCarId,
} from "./racingCars";
import {
  IMPORTED_RACE_TRACKS,
  type ImportedRaceTrackDef,
  type ImportedRaceTrackId,
} from "./racingImportedTracks";

/**
 * Shared rules, track definitions, and arcade physics for 1v1 racing.
 *
 * Each circuit is pre-sampled along a smooth closed loop so cars can drive on
 * complex multi-apex, chicane, and hairpin tracks with exact perpendicular wall
 * containment and continuous lap tracking.
 *
 * The host simulates both cars. Online guests send a RaceControl and render
 * interpolated RaceSnapshot data. Split-screen phones send the same controls
 * through the shared relay room.
 */

export type RaceColor = "w" | "b";

export type RaceTrackId =
  | "neon-ring"
  | "serpent-gp"
  | "chicane-complex"
  | "switchback-canyon"
  | "apex-grand-prix"
  | "titan-endurance"
  | ImportedRaceTrackId;

export type RaceControl = {
  steer: number;
  throttle: number;
  brake: boolean;
  /** Hold the nitro trigger to spend the boost tank. */
  boost?: boolean;
  /** performance.now() of the last update, used to ignore stale inputs. */
  at: number;
};

export type RaceCarState = {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Nitrogen boost tank, 0..RACE_NITRO_MAX. */
  nitro: number;
  /** Unwrapped track angle in radians. */
  angle: number;
  prevAngle: number;
  startAngle: number;
  laps: number;
  progress: number;
  finished: boolean;
  finishAt: number | null;
  /** True when the car is receiving a clean, tactical draft. */
  drafting?: boolean;
};

export type RaceCarSnapshot = {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Optional for backwards compatibility with older relay hosts. */
  nitro?: number;
  angle: number;
  laps: number;
  progress: number;
  finished: boolean;
  finishAt: number | null;
  drafting?: boolean;
};

export type RaceNitroPickupSnapshot = {
  id: number;
  active: boolean;
};

export type RaceNitroPickup = {
  id: number;
  x: number;
  z: number;
  angle: number;
  /** Lateral placement relative to the track centerline. */
  offset: number;
  /** Host timestamp when this pickup becomes available again. */
  respawnAt: number;
  /** Per-car claim cooldown so pickups never disappear for other cars. */
  claimedUntil?: WeakMap<RaceCarState, number>;
};

export type RaceSnapshot = {
  cars: Record<RaceColor, RaceCarSnapshot>;
  winner: RaceColor | null;
  countdownMs: number;
  raceKey: number;
  at: number;
  trackId?: RaceTrackId;
  envId?: RaceEnvId;
  carW?: RaceCarId;
  carB?: RaceCarId;
  targetLaps?: number;
  bgmId?: RaceBgmTrackId;
  nitroPickups?: RaceNitroPickupSnapshot[];
};

export const RACE_LAPS = 3;
export const RACE_WIN_LAPS = RACE_LAPS;
export const RACE_LAP_OPTIONS = [1, 3, 5] as const;
export const RACE_MAX_SPEED = 44;
export const RACE_AI_MAX_SPEED = 43.5;
export const RACE_ACCEL = 26;
export const RACE_BRAKE = 46;
export const RACE_DRAG = 0.48;
export const RACE_STEER_RATE = 1.9;

// Nitrogen boost: drivers fill the tank by driving cleanly and by collecting
// the blue N2O pickups on the racing line. A full tank is worth about three
// seconds of boost, and the pickups respawn for the next lap.
export const RACE_NITRO_MAX = 100;
export const RACE_NITRO_START = 35;
export const RACE_NITRO_BOOST_DRAIN = 30;
export const RACE_NITRO_REGEN_IDLE = 0.6;
export const RACE_NITRO_REGEN_DRIVE = 2.8;
export const RACE_NITRO_BOOST_SPEED_MUL = 1.32;
export const RACE_NITRO_BOOST_ACCEL = 30;
export const RACE_NITRO_PICKUP_AMOUNT = 32;
export const RACE_NITRO_PICKUP_RADIUS = 2.75;
export const RACE_NITRO_PICKUP_RESPAWN_MS = 6500;
export const RACE_DRAFT_RANGE = 13;
export const RACE_DRAFT_MIN_GAP = 2.2;
export const RACE_DRAFT_LATERAL = 4.8;
export const RACE_DRAFT_ACCEL = 7.5;
export const RACE_DRAFT_SPEED_MUL = 1.08;

export const RACE_TRACK_RX = 285;
export const RACE_TRACK_RZ = 195;
export const RACE_TRACK_HALF_WIDTH = 28;
export const RACE_CAR_HALF_WIDTH = 0.78;
export const RACE_WALL_LIMIT = RACE_TRACK_HALF_WIDTH - RACE_CAR_HALF_WIDTH;
export const RACE_START_ANGLE = -0.26;
export const RACE_INTRO_MS = 3200;
export const RACE_COUNTDOWN_MS = 3200;
export const RACE_PRE_RACE_MS = RACE_INTRO_MS + RACE_COUNTDOWN_MS;
export const RACE_CAR_LENGTH = 2.3;
export const RACE_CAR_GAP = 2.6;

export const DEFAULT_RACE_TRACK: RaceTrackId = "neon-ring";

const TWO_PI = Math.PI * 2;
const TRACK_SAMPLES = 1600;

type TrackSample = {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  heading: number;
  curvature: number;
  s: number;
};

export type RaceTrackMeta = {
  id: RaceTrackId;
  name: string;
  tagline: string;
  difficulty: "Fast" | "Technical" | "Hardcore";
  halfWidth: number;
  wallLimit: number;
  totalLength: number;
  /** Actual race distance; equals totalLength except for sprint tracks. */
  raceLength?: number;
  maxExtent: number;
  minCurvatureRadius: number;
  svgPath: string;
  miniMap: RaceMiniMapProjection;
  /** Point-to-point NFS sprint. The engine still samples a closed loop. */
  sprint?: boolean;
  startAngle?: number;
  finishAngle?: number;
  mapUrl?: string;
  mapScale?: number;
  mapOffsetX?: number;
  mapOffsetZ?: number;
  envId?: RaceEnvId;
};

export type RaceMiniMapProjection = {
  minX: number;
  minZ: number;
  scale: number;
  offsetX: number;
  offsetY: number;
};

type CompiledTrack = RaceTrackMeta & {
  samples: TrackSample[];
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > Math.PI) angle -= TWO_PI;
  while (angle < -Math.PI) angle += TWO_PI;
  return angle;
}

function wrapZeroToTwoPi(value: number): number {
  const mod = value % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

function neonRingPoint(angle: number): [number, number] {
  const radius =
    1 +
    0.115 * Math.cos(angle * 3 + 0.6) +
    0.055 * Math.sin(angle * 2 - 0.4) +
    0.038 * Math.cos(angle * 5 - 0.7);
  return [
    Math.cos(angle) * RACE_TRACK_RX * radius,
    Math.sin(angle) * RACE_TRACK_RZ * radius,
  ];
}

function evalClosedBSpline(
  points: readonly (readonly [number, number])[],
  fraction: number,
): [number, number] {
  const count = points.length;
  const u = (((fraction % 1) + 1) % 1) * count;
  const index = Math.floor(u) % count;
  const t = u - Math.floor(u);
  const p0 = points[(index - 1 + count) % count];
  const p1 = points[index];
  const p2 = points[(index + 1) % count];
  const p3 = points[(index + 2) % count];
  const t2 = t * t;
  const t3 = t2 * t;
  const b0 = (1 - 3 * t + 3 * t2 - t3) / 6;
  const b1 = (4 - 6 * t2 + 3 * t3) / 6;
  const b2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6;
  const b3 = t3 / 6;
  return [
    b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
    b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
  ];
}

function buildSvgPath(
  points: readonly [number, number][],
  closed = true,
): { path: string; projection: RaceMiniMapProjection } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const pad = 12;
  const scale = (100 - pad * 2) / span;
  const offsetX = (100 - (maxX - minX) * scale) * 0.5;
  const offsetY = (100 - (maxZ - minZ) * scale) * 0.5;
  const commands: string[] = [];
  for (let i = 0; i < points.length; i += 4) {
    const [x, z] = points[i];
    const px = (offsetX + (x - minX) * scale).toFixed(1);
    const py = (offsetY + (z - minZ) * scale).toFixed(1);
    commands.push(`${i === 0 ? "M" : "L"}${px} ${py}`);
  }
  if (!closed && (points.length - 1) % 4 !== 0) {
    const [x, z] = points[points.length - 1];
    const px = (offsetX + (x - minX) * scale).toFixed(1);
    const py = (offsetY + (z - minZ) * scale).toFixed(1);
    commands.push(`L${px} ${py}`);
  }
  if (closed) commands.push("Z");
  return {
    path: commands.join(" "),
    projection: { minX, minZ, scale, offsetX, offsetY },
  };
}

type TrackCompileSpec = {
  id: RaceTrackId;
  name: string;
  tagline: string;
  difficulty: "Fast" | "Technical" | "Hardcore";
  halfWidth: number;
};

function compileFromRawPoints(
  spec: TrackCompileSpec,
  rawPoints: readonly [number, number][],
  svgPoints: readonly [number, number][],
  closed: boolean,
  extra: Partial<RaceTrackMeta> = {},
): CompiledTrack {
  let cumulativeS = 0;
  let maxRadius = 0;
  const preliminary = rawPoints.map(([x, z], i) => {
    const prev = rawPoints[(i - 1 + rawPoints.length) % rawPoints.length];
    const next = rawPoints[(i + 1) % rawPoints.length];
    if (i > 0) {
      cumulativeS += Math.hypot(x - prev[0], z - prev[1]);
    }
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const length = Math.hypot(dx, dz) || 1;
    const tx = dx / length;
    const tz = dz / length;
    maxRadius = Math.max(maxRadius, Math.hypot(x, z));
    return {
      x,
      z,
      tx,
      tz,
      nx: tz,
      nz: -tx,
      heading: Math.atan2(tx, tz),
      s: cumulativeS,
    };
  });

  const last = rawPoints[rawPoints.length - 1];
  const first = rawPoints[0];
  const totalLength =
    cumulativeS + Math.hypot(first[0] - last[0], first[1] - last[1]);

  let minCurvatureRadius = Infinity;
  const samples: TrackSample[] = preliminary.map((item, i) => {
    const prev = preliminary[(i - 1 + preliminary.length) % preliminary.length];
    const next = preliminary[(i + 1) % preliminary.length];
    const ds =
      Math.hypot(item.x - prev.x, item.z - prev.z) +
      Math.hypot(next.x - item.x, next.z - item.z);
    const dHeading = normalizeAngle(next.heading - prev.heading);
    const curvature = ds > 1e-6 ? dHeading / ds : 0;
    if (Math.abs(curvature) > 1e-6) {
      minCurvatureRadius = Math.min(
        minCurvatureRadius,
        1 / Math.abs(curvature),
      );
    }
    return { ...item, curvature };
  });

  const svg = buildSvgPath(svgPoints, closed);
  return {
    id: spec.id,
    name: spec.name,
    tagline: spec.tagline,
    difficulty: spec.difficulty,
    halfWidth: spec.halfWidth,
    wallLimit: spec.halfWidth - RACE_CAR_HALF_WIDTH,
    totalLength,
    raceLength: extra.raceLength ?? totalLength,
    maxExtent: maxRadius + spec.halfWidth,
    minCurvatureRadius,
    svgPath: svg.path,
    miniMap: svg.projection,
    samples,
    ...extra,
  };
}

function compileTrack(spec: {
  id: RaceTrackId;
  name: string;
  tagline: string;
  difficulty: "Fast" | "Technical" | "Hardcore";
  halfWidth: number;
  pointAt: (angle: number) => [number, number];
}): CompiledTrack {
  const rawPoints: [number, number][] = [];
  for (let i = 0; i < TRACK_SAMPLES; i += 1) {
    rawPoints.push(spec.pointAt((i / TRACK_SAMPLES) * TWO_PI));
  }
  return compileFromRawPoints(spec, rawPoints, rawPoints, true);
}

function compileImportedTrack(
  def: ImportedRaceTrackDef,
): CompiledTrack {
  // Imported sprint routes are authored as uniformly spaced points. Resample
  // to the engine's fixed sample count so angle remains proportional to arc
  // length along the full (hidden-return) loop.
  const closedPoints = def.points as readonly [number, number][];
  const rawPoints: [number, number][] = [];
  const segments = closedPoints.length;
  let cumulative = 0;
  const distances: number[] = [0];
  for (let i = 1; i <= segments; i += 1) {
    const a = closedPoints[i - 1];
    const b = closedPoints[i % segments];
    cumulative += Math.hypot(b[0] - a[0], b[1] - a[1]);
    distances.push(cumulative);
  }
  const loopLength = cumulative;
  for (let i = 0; i < TRACK_SAMPLES; i += 1) {
    const target = (i / TRACK_SAMPLES) * loopLength;
    let low = 0;
    let high = segments;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (distances[mid] <= target) low = mid;
      else high = mid;
    }
    const a = closedPoints[low];
    const b = closedPoints[(low + 1) % segments];
    const span = distances[low + 1] - distances[low] || 1;
    const frac = (target - distances[low]) / span;
    rawPoints.push([
      a[0] + (b[0] - a[0]) * frac,
      a[1] + (b[1] - a[1]) * frac,
    ]);
  }
  return compileFromRawPoints(
    def,
    rawPoints,
    def.route as readonly [number, number][],
    false,
    {
      sprint: true,
      startAngle: def.startAngle,
      finishAngle: def.finishAngle,
      raceLength: def.raceLength,
      mapUrl: def.mapUrl,
      mapScale: def.mapScale,
      mapOffsetX: def.mapOffsetX,
      mapOffsetZ: def.mapOffsetZ,
      envId: def.envId,
    },
  );
}

const SERPENT_POINTS = [
  [440, -210],
  [440, 0],
  [440, 210],
  [370, 360],
  [210, 400],
  [90, 270],
  [-30, 380],
  [-180, 410],
  [-310, 290],
  [-440, 320],
  [-510, 170],
  [-370, 50],
  [-470, -100],
  [-450, -270],
  [-300, -390],
  [-150, -260],
  [-20, -380],
  [140, -390],
  [260, -270],
  [380, -340],
] as const;

const CHICANE_POINTS = [
  [470, -190],
  [470, 0],
  [470, 200],
  [370, 370],
  [210, 360],
  [120, 220],
  [0, 360],
  [-130, 390],
  [-250, 250],
  [-390, 340],
  [-520, 220],
  [-490, 90],
  [-360, 15],
  [-490, -120],
  [-510, -280],
  [-360, -400],
  [-200, -370],
  [-100, -220],
  [30, -360],
  [190, -380],
  [310, -240],
  [420, -330],
] as const;

const SWITCHBACK_POINTS = [
  [520, -220],
  [520, 0],
  [510, 220],
  [410, 410],
  [240, 430],
  [110, 280],
  [-20, 260],
  [-120, 420],
  [-290, 440],
  [-420, 310],
  [-560, 330],
  [-610, 160],
  [-450, 60],
  [-570, -80],
  [-580, -260],
  [-440, -410],
  [-260, -410],
  [-140, -250],
  [0, -240],
  [110, -410],
  [280, -430],
  [420, -340],
] as const;

const APEX_GP_POINTS = [
  [500, -240],
  [500, 0],
  [500, 250],
  [360, 410],
  [180, 340],
  [80, 450],
  [-100, 440],
  [-210, 310],
  [-360, 380],
  [-520, 280],
  [-540, 100],
  [-420, -10],
  [-550, -150],
  [-510, -340],
  [-340, -430],
  [-160, -360],
  [-30, -440],
  [140, -420],
  [230, -270],
  [370, -380],
] as const;

const TITAN_ENDURANCE_POINTS = [
  [560, -240],
  [560, 0],
  [560, 250],
  [460, 440],
  [280, 470],
  [140, 330],
  [10, 460],
  [-160, 470],
  [-290, 330],
  [-430, 430],
  [-590, 330],
  [-630, 150],
  [-480, 40],
  [-610, -90],
  [-620, -280],
  [-470, -440],
  [-290, -450],
  [-170, -300],
  [-30, -440],
  [130, -460],
  [260, -310],
  [390, -420],
  [510, -360],
] as const;

const IMPORTED_COMPILED_TRACKS = Object.fromEntries(
  Object.values(IMPORTED_RACE_TRACKS).map((def) => [
    def.id,
    compileImportedTrack(def),
  ]),
) as Record<ImportedRaceTrackId, CompiledTrack>;

const COMPILED_TRACKS: Record<RaceTrackId, CompiledTrack> = {
  "neon-ring": compileTrack({
    id: "neon-ring",
    name: "Neon Ring",
    tagline: "Expanded high-speed multi-apex sweepers & flat-out overtaking",
    difficulty: "Fast",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: neonRingPoint,
  }),
  "serpent-gp": compileTrack({
    id: "serpent-gp",
    name: "Serpent GP",
    tagline: "Long pit straight, heavy Turn 1 hairpin & flowing rapid S-esses",
    difficulty: "Technical",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: (angle) => evalClosedBSpline(SERPENT_POINTS, angle / TWO_PI),
  }),
  "chicane-complex": compileTrack({
    id: "chicane-complex",
    name: "Chicane Complex",
    tagline: "Twin bus-stop chicanes, inward stadium bends & technical hairpins",
    difficulty: "Technical",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: (angle) => evalClosedBSpline(CHICANE_POINTS, angle / TWO_PI),
  }),
  "switchback-canyon": compileTrack({
    id: "switchback-canyon",
    name: "Switchback Canyon",
    tagline: "Long canyon Grand Prix with deep switchbacks & triple-apex bends",
    difficulty: "Hardcore",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: (angle) => evalClosedBSpline(SWITCHBACK_POINTS, angle / TWO_PI),
  }),
  "apex-grand-prix": compileTrack({
    id: "apex-grand-prix",
    name: "Apex Grand Prix",
    tagline: "Classic F1-style pit straight, sweeping esses & stadium finale",
    difficulty: "Technical",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: (angle) => evalClosedBSpline(APEX_GP_POINTS, angle / TWO_PI),
  }),
  "titan-endurance": compileTrack({
    id: "titan-endurance",
    name: "Titan Endurance",
    tagline: "Marathon GP circuit with linked chicanes, hairpins & parabolic curves",
    difficulty: "Hardcore",
    halfWidth: RACE_TRACK_HALF_WIDTH,
    pointAt: (angle) => evalClosedBSpline(TITAN_ENDURANCE_POINTS, angle / TWO_PI),
  }),
  ...IMPORTED_COMPILED_TRACKS,
};

export const RACE_TRACKS: Record<RaceTrackId, RaceTrackMeta> = {
  ...COMPILED_TRACKS,
};

export const RACE_TRACK_LIST: RaceTrackMeta[] = Object.values(RACE_TRACKS);

export function isRaceTrackId(raw: unknown): raw is RaceTrackId {
  return typeof raw === "string" && raw in COMPILED_TRACKS;
}

function getCompiledTrack(trackId: RaceTrackId = DEFAULT_RACE_TRACK): CompiledTrack {
  return COMPILED_TRACKS[trackId] ?? COMPILED_TRACKS[DEFAULT_RACE_TRACK];
}

function sampleTrackAt(
  angle: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): TrackSample {
  const track = getCompiledTrack(trackId);
  const exact = (wrapZeroToTwoPi(angle) / TWO_PI) * TRACK_SAMPLES;
  const i0 = Math.floor(exact) % TRACK_SAMPLES;
  const i1 = (i0 + 1) % TRACK_SAMPLES;
  const frac = exact - Math.floor(exact);
  const a = track.samples[i0];
  const b = track.samples[i1];
  const tx = a.tx + (b.tx - a.tx) * frac;
  const tz = a.tz + (b.tz - a.tz) * frac;
  const tLen = Math.hypot(tx, tz) || 1;
  const utx = tx / tLen;
  const utz = tz / tLen;
  return {
    x: a.x + (b.x - a.x) * frac,
    z: a.z + (b.z - a.z) * frac,
    tx: utx,
    tz: utz,
    nx: utz,
    nz: -utx,
    heading: Math.atan2(utx, utz),
    curvature: a.curvature + (b.curvature - a.curvature) * frac,
    s: a.s + (b.s - a.s) * frac,
  };
}

type TrackProjection = {
  cx: number;
  cz: number;
  tx: number;
  tz: number;
  offset: number;
  angle: number;
};

function scanSegments(
  x: number,
  z: number,
  samples: TrackSample[],
  startIndex: number,
  count: number,
): { dist2: number; cx: number; cz: number; tx: number; tz: number; angle: number } {
  let bestDist2 = Infinity;
  let bestCx = 0;
  let bestCz = 0;
  let bestTx = 0;
  let bestTz = 1;
  let bestAngle = 0;

  for (let offset = 0; offset < count; offset += 1) {
    const i = ((startIndex + offset) % TRACK_SAMPLES + TRACK_SAMPLES) % TRACK_SAMPLES;
    const a = samples[i];
    const b = samples[(i + 1) % TRACK_SAMPLES];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLen2 = abx * abx + abz * abz;
    const frac =
      abLen2 > 1e-8
        ? clamp(((x - a.x) * abx + (z - a.z) * abz) / abLen2, 0, 1)
        : 0;
    const cx = a.x + abx * frac;
    const cz = a.z + abz * frac;
    const dx = x - cx;
    const dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestCx = cx;
      bestCz = cz;
      const segLen = Math.sqrt(abLen2) || 1;
      bestTx = abx / segLen;
      bestTz = abz / segLen;
      bestAngle = normalizeAngle(((i + frac) / TRACK_SAMPLES) * TWO_PI);
    }
  }

  return {
    dist2: bestDist2,
    cx: bestCx,
    cz: bestCz,
    tx: bestTx,
    tz: bestTz,
    angle: bestAngle,
  };
}

function projectOntoTrack(
  x: number,
  z: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  hintAngle?: number,
): TrackProjection {
  const track = getCompiledTrack(trackId);
  const samples = track.samples;
  if (hintAngle !== undefined && Number.isFinite(hintAngle)) {
    const hintIdx =
      Math.floor((wrapZeroToTwoPi(hintAngle) / TWO_PI) * TRACK_SAMPLES) %
      TRACK_SAMPLES;
    const local = scanSegments(x, z, samples, hintIdx - 40, 81);
    if (local.dist2 <= (track.halfWidth * 1.85) ** 2) {
      return {
        cx: local.cx,
        cz: local.cz,
        tx: local.tx,
        tz: local.tz,
        offset: Math.sqrt(local.dist2),
        angle: local.angle,
      };
    }
  }
  const full = scanSegments(x, z, samples, 0, TRACK_SAMPLES);
  return {
    cx: full.cx,
    cz: full.cz,
    tx: full.tx,
    tz: full.tz,
    offset: Math.sqrt(full.dist2),
    angle: full.angle,
  };
}

export function raceOpponent(color: RaceColor): RaceColor {
  return color === "w" ? "b" : "w";
}

export function trackCenter(
  angle: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): { x: number; z: number } {
  const sample = sampleTrackAt(angle, trackId);
  return { x: sample.x, z: sample.z };
}

export function trackTangent(
  angle: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): { x: number; z: number } {
  const sample = sampleTrackAt(angle, trackId);
  return { x: sample.tx, z: sample.tz };
}

export function trackCurvatureAt(
  angle: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): number {
  return sampleTrackAt(angle, trackId).curvature;
}

export function trackAngleAt(
  x: number,
  z: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): number {
  return projectOntoTrack(x, z, trackId).angle;
}

/** Perpendicular distance from the ideal track centerline. */
export function trackOffset(
  x: number,
  z: number,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): number {
  return projectOntoTrack(x, z, trackId).offset;
}

/** Projects a world-space car position into the 0–100 circuit SVG. */
export function trackToMiniMap(
  trackId: RaceTrackId,
  x: number,
  z: number,
): { x: number; y: number } {
  const projection = getCompiledTrack(trackId).miniMap;
  return {
    x: Math.max(
      0,
      Math.min(
        100,
        projection.offsetX + (x - projection.minX) * projection.scale,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        100,
        projection.offsetY + (z - projection.minZ) * projection.scale,
      ),
    ),
  };
}

export function createRaceCar(
  color: RaceColor,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): RaceCarState {
  const track = getCompiledTrack(trackId);
  const startAngle = track.startAngle ?? RACE_START_ANGLE;
  const sample = sampleTrackAt(startAngle, trackId);
  const lateral = color === "w" ? RACE_CAR_GAP : -RACE_CAR_GAP;
  const x = sample.x + sample.nx * lateral;
  const z = sample.z + sample.nz * lateral;
  return {
    x,
    z,
    heading: sample.heading,
    speed: 0,
    nitro: RACE_NITRO_START,
    angle: startAngle,
    prevAngle: startAngle,
    startAngle,
    laps: 0,
    progress: 0,
    finished: false,
    finishAt: null,
    drafting: false,
  };
}

export function createRaceCars(
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): Record<RaceColor, RaceCarState> {
  return {
    w: createRaceCar("w", trackId),
    b: createRaceCar("b", trackId),
  };
}

export function resetRaceCar(
  car: RaceCarState,
  color: RaceColor,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): void {
  Object.assign(car, createRaceCar(color, trackId));
}

/**
 * Deterministic N2O pickup layout for a circuit. Hosts and guests generate the
 * same world positions; only the active/respawn state travels over the relay.
 */
export function createRaceNitroPickups(
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  respawnAt = 0,
): RaceNitroPickup[] {
  const track = getCompiledTrack(trackId);
  const start = track.startAngle ?? RACE_START_ANGLE;
  const end = track.sprint
    ? track.finishAngle ?? start + Math.PI
    : start + TWO_PI;
  const span = Math.max(0.2, end - start);
  const raceLength = track.raceLength ?? track.totalLength;
  const count = clamp(Math.round(raceLength / 210), 6, 12);
  const lateralPattern = [0, 0.42, -0.42, 0.24, -0.24, 0.58, -0.58];
  const pickups: RaceNitroPickup[] = [];
  for (let index = 0; index < count; index += 1) {
    const fraction = (index + 0.5) / count;
    const angle = start + span * fraction;
    const sample = sampleTrackAt(angle, trackId);
    const offset = lateralPattern[index % lateralPattern.length] * track.wallLimit;
    pickups.push({
      id: index,
      x: sample.x + sample.nx * offset,
      z: sample.z + sample.nz * offset,
      angle,
      offset,
      respawnAt,
    });
  }
  return pickups;
}

/**
 * Collects any available N2O pickups touched by the given cars.
 * Pickups stay active on the track after one car claims them so trailing cars
 * can also grab them, while each individual car has a short per-pickup cooldown.
 */
export function stepRaceNitroPickups(
  pickups: RaceNitroPickup[],
  cars: readonly RaceCarState[],
  now: number,
  onCollect?: (pickup: RaceNitroPickup, car: RaceCarState) => void,
): number {
  let collected = 0;
  const radiusSq = RACE_NITRO_PICKUP_RADIUS * RACE_NITRO_PICKUP_RADIUS;
  for (const pickup of pickups) {
    if (pickup.respawnAt > now) continue;
    for (const car of cars) {
      if (car.finished) continue;
      const readyAt = pickup.claimedUntil?.get(car) ?? 0;
      if (readyAt > now) continue;
      const dx = car.x - pickup.x;
      const dz = car.z - pickup.z;
      if (dx * dx + dz * dz > radiusSq) continue;
      car.nitro = Math.min(
        RACE_NITRO_MAX,
        car.nitro + RACE_NITRO_PICKUP_AMOUNT,
      );
      if (!pickup.claimedUntil) pickup.claimedUntil = new WeakMap();
      pickup.claimedUntil.set(car, now + RACE_NITRO_PICKUP_RESPAWN_MS);
      collected += 1;
      onCollect?.(pickup, car);
    }
  }
  return collected;
}

export function emptyRaceControl(at = 0): RaceControl {
  return { steer: 0, throttle: 0, brake: false, boost: false, at };
}

export function sanitizeRaceControl(raw: unknown): RaceControl | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const steer = value.steer;
  const throttle = value.throttle;
  const at = value.at;
  if (
    typeof steer !== "number" ||
    typeof throttle !== "number" ||
    !Number.isFinite(steer) ||
    !Number.isFinite(throttle)
  ) {
    return null;
  }
  return {
    steer: clamp(steer, -1, 1),
    throttle: clamp(throttle, 0, 1),
    brake: value.brake === true,
    boost: value.boost === true,
    at: typeof at === "number" && Number.isFinite(at) ? at : 0,
  };
}

/** Zero a control if the phone/keyboard has not updated it recently. */
export function freshRaceControl(
  control: RaceControl | undefined,
  now: number,
  timeoutMs = 650,
): RaceControl {
  if (!control || now - control.at > timeoutMs) return emptyRaceControl(now);
  return control;
}

export function stepRaceCar(
  car: RaceCarState,
  control: RaceControl,
  dt: number,
  maxSpeed = RACE_MAX_SPEED,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  handling: {
    accelMul?: number;
    steerMul?: number;
    draftFrom?: RaceCarState;
  } = {},
  targetLaps = RACE_LAPS,
): number {
  if (car.finished) return 0;
  const track = getCompiledTrack(trackId);
  const throttle = clamp(control.throttle, 0, 1);
  const steer = clamp(control.steer, -1, 1);
  const accelMul = handling.accelMul ?? 1;
  const steerMul = handling.steerMul ?? 1;

  let drafting = false;
  const draftFrom = handling.draftFrom;
  if (draftFrom && !draftFrom.finished) {
    const dx = draftFrom.x - car.x;
    const dz = draftFrom.z - car.z;
    const forwardX = Math.sin(car.heading);
    const forwardZ = Math.cos(car.heading);
    const ahead = dx * forwardX + dz * forwardZ;
    const lateral = Math.abs(dx * forwardZ - dz * forwardX);
    drafting =
      ahead >= RACE_DRAFT_MIN_GAP &&
      ahead <= RACE_DRAFT_RANGE &&
      lateral <= RACE_DRAFT_LATERAL &&
      car.speed > 8;
  }
  car.drafting = drafting;

  const boosting =
    control.boost === true && !control.brake && car.nitro > 0.001;
  const speedLimit = boosting
    ? maxSpeed * RACE_NITRO_BOOST_SPEED_MUL
    : maxSpeed * (drafting ? RACE_DRAFT_SPEED_MUL : 1);

  car.speed += throttle * RACE_ACCEL * accelMul * dt;
  if (drafting && !boosting) car.speed += RACE_DRAFT_ACCEL * dt;
  if (boosting) car.speed += RACE_NITRO_BOOST_ACCEL * dt;
  if (control.brake) car.speed -= RACE_BRAKE * dt;
  car.speed -= car.speed * RACE_DRAG * dt;
  car.speed = clamp(car.speed, 0, speedLimit);

  if (boosting) {
    car.nitro = Math.max(0, car.nitro - RACE_NITRO_BOOST_DRAIN * dt);
  } else {
    // Driving recharges the tank. Lifting off still trickles in a little, but
    // holding throttle at speed is the fastest way to refill without pickups.
    const driveFactor = throttle > 0.05 ? 1 : 0.35;
    const speedRatio = clamp(car.speed / maxSpeed, 0, 1);
    const regen =
      (RACE_NITRO_REGEN_IDLE + RACE_NITRO_REGEN_DRIVE * speedRatio) *
      driveFactor;
    car.nitro = Math.min(RACE_NITRO_MAX, car.nitro + regen * dt);
  }

  const grip = clamp(car.speed / 5.5, 0, 1);
  // In Three.js (+Y up, +Z forward at heading=0), screen-right is -X, so
  // turning right decreases heading. Wheel, gyro and keyboard all send +steer
  // for right.
  car.heading -= steer * RACE_STEER_RATE * steerMul * grip * dt;
  car.x += Math.sin(car.heading) * car.speed * dt;
  car.z += Math.cos(car.heading) * car.speed * dt;

  let wallHit = 0;
  const proj = projectOntoTrack(car.x, car.z, trackId, car.angle);
  if (proj.offset > track.wallLimit) {
    const dx = car.x - proj.cx;
    const dz = car.z - proj.cz;
    const nx = proj.offset > 1e-6 ? dx / proj.offset : 1;
    const nz = proj.offset > 1e-6 ? dz / proj.offset : 0;

    // Keep the car pinned to the barrier it hit, never teleport it back to the
    // centerline. Only the outward part of the motion is cancelled.
    car.x = proj.cx + nx * track.wallLimit;
    car.z = proj.cz + nz * track.wallLimit;

    const forwardX = Math.sin(car.heading);
    const forwardZ = Math.cos(car.heading);
    const outward = forwardX * nx + forwardZ * nz;
    if (outward > 0.02) {
      wallHit = clamp((car.speed / Math.max(1, maxSpeed)) * (0.35 + outward), 0.15, 1);
      // Reflect the outward component with a little restitution so shallow hits
      // scrape along the barrier and head-on hits bounce clear of it. The
      // along-wall component is preserved, so the car keeps its momentum and
      // its progress instead of resetting.
      const restitution = 0.22;
      const reflectedX = forwardX - (1 + restitution) * outward * nx;
      const reflectedZ = forwardZ - (1 + restitution) * outward * nz;
      const reflectedLength = Math.hypot(reflectedX, reflectedZ) || 1;
      car.heading = Math.atan2(
        reflectedX / reflectedLength,
        reflectedZ / reflectedLength,
      );
      car.speed *= 1 - Math.min(0.55, outward * 0.8);
    }
  }

  car.prevAngle = proj.angle;
  const delta = normalizeAngle(proj.angle - car.angle);
  car.angle += delta;

  const completed = car.angle - car.startAngle;
  if (track.sprint) {
    const finishAngle = track.finishAngle ?? Math.PI;
    const finishSample = sampleTrackAt(finishAngle, trackId);
    const dx = car.x - finishSample.x;
    const dz = car.z - finishSample.z;
    const along = dx * finishSample.tx + dz * finishSample.tz;
    const lateral = dx * finishSample.nx + dz * finishSample.nz;
    const raceSpan = Math.max(0.0001, finishAngle - car.startAngle);
    car.progress = car.laps + clamp(completed / raceSpan, 0, 0.9999);

    // A sprint lap completes by physically crossing the finish line, not by a
    // projected angle that can run ahead when a car cuts the final corner.
    if (
      along >= 0 &&
      along <= track.halfWidth + 8 &&
      Math.abs(lateral) <= track.halfWidth + 3
    ) {
      car.laps += 1;
      if (car.laps >= targetLaps) {
        car.angle = finishAngle;
        car.progress = targetLaps;
        car.finished = true;
        car.finishAt = car.finishAt ?? performance.now();
      } else {
        // Seamlessly reconnect back to the center of the start line facing
        // straight down the road, preserving speed and nitro.
        const loopStartAngle = track.startAngle ?? car.startAngle;
        const startSample = sampleTrackAt(loopStartAngle, trackId);
        car.x = startSample.x + startSample.tx * 0.5;
        car.z = startSample.z + startSample.tz * 0.5;
        car.heading = startSample.heading;
        car.angle = loopStartAngle;
        car.prevAngle = loopStartAngle;
        car.startAngle = loopStartAngle;
        car.progress = car.laps;
      }
    } else if (car.angle > finishAngle) {
      car.angle = finishAngle;
    }
    return wallHit;
  }

  car.laps = Math.max(0, Math.floor(completed / TWO_PI));
  const fraction = completed / TWO_PI - Math.floor(completed / TWO_PI);
  car.progress = car.laps + clamp(fraction, 0, 0.9999);
  if (car.laps >= targetLaps) {
    car.finished = true;
    car.finishAt = car.finishAt ?? performance.now();
  }
  return wallHit;
}

/**
 * Cars pass through each other (ghosted) rather than colliding or slowing
 * each other down. Kept as a no-op export for API compatibility.
 */
export function resolveCarCollision(
  a: RaceCarState,
  b: RaceCarState,
): number {
  void a;
  void b;
  return 0;
}

export function aiRaceControl(
  car: RaceCarState,
  now: number,
  maxSpeed = RACE_AI_MAX_SPEED,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
  opponent?: RaceCarState,
): RaceControl {
  const track = getCompiledTrack(trackId);
  const sprint = Boolean(track.sprint);
  const raceLength = track.raceLength ?? track.totalLength;
  const parameterSpan = sprint ? Math.PI : TWO_PI;
  const finishAngle = track.finishAngle ?? Math.PI;
  const speed = Math.min(car.speed, maxSpeed);
  const trackScale = sprint
    ? clamp(raceLength / 1400, 0.7, 1.2)
    : clamp(track.totalLength / 520, 1, 2.9);
  const lookAheadMeters = (8 + speed * 0.45) * trackScale;
  const lookAheadAngle = (lookAheadMeters / raceLength) * parameterSpan;
  const sampleAt = (angle: number) =>
    sampleTrackAt(
      sprint ? Math.min(angle, finishAngle - 0.0001) : angle,
      trackId,
    );
  const curSample = sampleAt(car.angle);
  const nearSample = sampleAt(car.angle + lookAheadAngle * 0.32);
  const midSample = sampleAt(car.angle + lookAheadAngle * 0.58);
  const sample = sampleAt(car.angle + lookAheadAngle);
  const farSample = sampleAt(car.angle + lookAheadAngle * 1.5);
  const horizonSample = sampleAt(car.angle + lookAheadAngle * 2.1);

  // Dive toward the true inside apex on widened tracks while opening the exit line.
  const apexCurvature = sample.curvature * 0.58 + farSample.curvature * 0.42;
  const lapFlow =
    Math.sin((car.progress + car.angle / TWO_PI) * TWO_PI) *
    track.wallLimit *
    0.03;
  const lineOffset = clamp(
    apexCurvature * 52 * trackScale + lapFlow,
    -track.wallLimit * 0.66,
    track.wallLimit * 0.66,
  );

  // When approaching a slower car ahead, pick whichever side of the opponent has
  // safe track room rather than driving into a barrier or rear-ending them.
  let overtakeTarget: { x: number; z: number } | null = null;
  let avoidOffset = 0;
  if (opponent && !opponent.finished) {
    const forwardDx = Math.sin(car.heading);
    const forwardDz = Math.cos(car.heading);
    const relX = opponent.x - car.x;
    const relZ = opponent.z - car.z;
    const forwardDist = relX * forwardDx + relZ * forwardDz;
    const lateralDist = relX * forwardDz - relZ * forwardDx;

    // Side-by-side: ease away from the opponent so the AI does not lean on
    // them through a corner or get squeezed into the barrier.
    if (Math.abs(forwardDist) < 6 && Math.abs(lateralDist) < 2.8) {
      const push = (2.8 - Math.abs(lateralDist)) * 0.5;
      avoidOffset += lateralDist >= 0 ? -push : push;
    }

    if (
      forwardDist > 0.5 &&
      forwardDist < track.halfWidth * 0.9 &&
      Math.abs(lateralDist) < track.halfWidth * 0.34
    ) {
      const oppAngle =
        car.angle +
        (Math.max(2.5, forwardDist) / raceLength) * parameterSpan;
      const oppTrack = sampleAt(oppAngle);
      const oppLat =
        (opponent.x - oppTrack.x) * oppTrack.nx +
        (opponent.z - oppTrack.z) * oppTrack.nz;
      const clearance = track.halfWidth * 0.28;
      const roomPlus = track.wallLimit - (oppLat + clearance);
      const roomMinus = (oppLat - clearance) + track.wallLimit;
      const preferredDir = lateralDist >= 0 ? -1 : 1;
      const passDir =
        preferredDir === 1
          ? roomPlus >= 0 || roomPlus >= roomMinus
            ? 1
            : -1
          : roomMinus >= 0 || roomMinus >= roomPlus
            ? -1
            : 1;
      const passAngle =
        car.angle +
        (Math.max(6.5, forwardDist + 3.6) / raceLength) * parameterSpan;
      const passSample = sampleAt(passAngle);
      const desiredPassOffset = oppLat + passDir * clearance;
      const passOffset = clamp(
        desiredPassOffset,
        -track.wallLimit * 0.84,
        track.wallLimit * 0.84,
      );
      overtakeTarget = {
        x: passSample.x + passSample.nx * passOffset,
        z: passSample.z + passSample.nz * passOffset,
      };
    }
  }

  const desiredOffset = clamp(
    lineOffset + avoidOffset,
    -track.wallLimit * 0.86,
    track.wallLimit * 0.86,
  );
  const targetX = overtakeTarget
    ? overtakeTarget.x
    : sample.x + sample.nx * desiredOffset;
  const targetZ = overtakeTarget
    ? overtakeTarget.z
    : sample.z + sample.nz * desiredOffset;
  const desired = Math.atan2(targetX - car.x, targetZ - car.z);
  const difference = normalizeAngle(desired - car.heading);

  // Distance-aware speed profile: brake only as late as needed for each
  // upcoming corner, then get back on the throttle as the exit opens.
  const lateralGrip = 46;
  const brakeDecel = 32;
  const profile = [
    { sample: curSample, distance: 0 },
    { sample: nearSample, distance: lookAheadMeters * 0.32 },
    { sample: midSample, distance: lookAheadMeters * 0.58 },
    { sample, distance: lookAheadMeters },
    { sample: farSample, distance: lookAheadMeters * 1.5 },
    { sample: horizonSample, distance: lookAheadMeters * 2.1 },
  ];
  let targetSpeed = maxSpeed;
  for (const point of profile) {
    const curvature = Math.abs(point.sample.curvature);
    if (curvature < 0.006) continue;
    const cornerSpeed = Math.sqrt(lateralGrip / curvature);
    const brakingDistance = Math.max(0, point.distance - 1.4);
    const allowed = Math.sqrt(
      cornerSpeed * cornerSpeed + 2 * brakeDecel * brakingDistance,
    );
    targetSpeed = Math.min(targetSpeed, allowed);
  }
  const alignedExitBoost =
    Math.abs(difference) < 0.22 &&
    Math.abs(sample.curvature) <= Math.abs(curSample.curvature) * 1.05
      ? 1.4
      : 0;
  targetSpeed = Math.min(maxSpeed, targetSpeed + alignedExitBoost);
  const throttle =
    car.speed < targetSpeed ? 1 : car.speed < targetSpeed + 1.6 ? 0.4 : 0;
  const brake =
    car.speed > targetSpeed + 1.4 ||
    (Math.abs(difference) > 0.42 && car.speed > targetSpeed * 0.75);
  const boost =
    car.nitro > 28 &&
    !brake &&
    targetSpeed >= maxSpeed - 0.5 &&
    car.speed > maxSpeed * 0.55 &&
    Math.abs(difference) < 0.14 &&
    Math.abs(sample.curvature) < 0.004 &&
    Math.abs(farSample.curvature) < 0.006;

  return {
    steer: clamp(-difference * 3.4, -1, 1),
    throttle,
    brake,
    boost,
    at: now,
  };
}

export function raceWinner(
  cars: Record<RaceColor, RaceCarState>,
): RaceColor | null {
  const finished = (["w", "b"] as const)
    .filter((color) => cars[color].finished)
    .sort(
      (a, b) =>
        (cars[a].finishAt ?? Infinity) - (cars[b].finishAt ?? Infinity),
    );
  return finished[0] ?? null;
}

export function raceLeader(
  cars: Record<RaceColor, RaceCarState>,
): RaceColor {
  return cars.w.progress >= cars.b.progress ? "w" : "b";
}

export function carToSnapshot(car: RaceCarState): RaceCarSnapshot {
  return {
    x: car.x,
    z: car.z,
    heading: car.heading,
    speed: car.speed,
    nitro: car.nitro,
    angle: car.angle,
    laps: car.laps,
    progress: car.progress,
    finished: car.finished,
    finishAt: car.finishAt,
    drafting: car.drafting,
  };
}

export function carFromSnapshot(
  snapshot: RaceCarSnapshot,
  color: RaceColor,
  trackId: RaceTrackId = DEFAULT_RACE_TRACK,
): RaceCarState {
  const start = createRaceCar(color, trackId);
  return {
    ...start,
    x: snapshot.x,
    z: snapshot.z,
    heading: snapshot.heading,
    speed: snapshot.speed,
    nitro:
      typeof snapshot.nitro === "number" && Number.isFinite(snapshot.nitro)
        ? clamp(snapshot.nitro, 0, RACE_NITRO_MAX)
        : start.nitro,
    angle: snapshot.angle,
    prevAngle: snapshot.angle,
    laps: snapshot.laps,
    progress: snapshot.progress,
    finished: snapshot.finished,
    finishAt: snapshot.finishAt,
    drafting: snapshot.drafting === true,
  };
}

export function parseRaceSnapshot(raw: unknown): RaceSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const cars = value.cars as Record<string, unknown> | undefined;
  if (!cars) return null;
  const parseCar = (entry: unknown): RaceCarSnapshot | null => {
    if (!entry || typeof entry !== "object") return null;
    const car = entry as Record<string, unknown>;
    const fields = [
      "x",
      "z",
      "heading",
      "speed",
      "angle",
      "laps",
      "progress",
    ] as const;
    if (
      !fields.every(
        (field) =>
          typeof car[field] === "number" && Number.isFinite(car[field]),
      )
    ) {
      return null;
    }
    return {
      x: car.x as number,
      z: car.z as number,
      heading: car.heading as number,
      speed: car.speed as number,
      nitro:
        typeof car.nitro === "number" && Number.isFinite(car.nitro)
          ? clamp(car.nitro as number, 0, RACE_NITRO_MAX)
          : undefined,
      angle: car.angle as number,
      laps: Math.max(0, Math.floor(car.laps as number)),
      progress: car.progress as number,
      finished: car.finished === true,
      finishAt:
        typeof car.finishAt === "number" && Number.isFinite(car.finishAt)
          ? car.finishAt
          : null,
      drafting: car.drafting === true,
    };
  };
  const w = parseCar(cars.w);
  const b = parseCar(cars.b);
  if (!w || !b) return null;
  const winner =
    value.winner === "w" || value.winner === "b" ? value.winner : null;
  const countdownMs =
    typeof value.countdownMs === "number" &&
    Number.isFinite(value.countdownMs)
      ? Math.max(0, Math.round(value.countdownMs))
      : 0;
  const raceKey =
    typeof value.raceKey === "number" && Number.isFinite(value.raceKey)
      ? Math.floor(value.raceKey)
      : 0;
  const at =
    typeof value.at === "number" && Number.isFinite(value.at)
      ? value.at
      : 0;
  const targetLaps =
    typeof value.targetLaps === "number" && Number.isFinite(value.targetLaps)
      ? Math.max(1, Math.min(50, Math.round(value.targetLaps)))
      : undefined;
  const rawPickups = value.nitroPickups;
  const nitroPickups: RaceNitroPickupSnapshot[] | undefined = Array.isArray(
    rawPickups,
  )
    ? rawPickups
        .flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const pickup = entry as Record<string, unknown>;
          const id = Number(pickup.id);
          if (!Number.isFinite(id)) return [];
          return [
            {
              id: Math.max(0, Math.floor(id)),
              active: pickup.active === true,
            },
          ];
        })
        .slice(0, 64)
    : undefined;
  return {
    cars: { w, b },
    winner,
    countdownMs,
    raceKey,
    at,
    trackId: isRaceTrackId(value.trackId) ? value.trackId : undefined,
    envId: isRaceEnvId(value.envId) ? value.envId : undefined,
    carW: isRaceCarId(value.carW) ? value.carW : undefined,
    carB: isRaceCarId(value.carB) ? value.carB : undefined,
    targetLaps,
    bgmId: isRaceBgmTrackId(value.bgmId) ? value.bgmId : undefined,
    nitroPickups,
  };
}
