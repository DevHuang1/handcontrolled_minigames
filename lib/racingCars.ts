export type RaceCarId =
  | "mclaren-w1"
  | "citroen-c5-aircross"
  | "toyota-iq-ev"
  | "toyota-hiace"
  | "ferrari-sf90"
  | "hellcat-srt"
  | "gt-viper"
  | "hyper-cyber"
  | "apex-f1"
  | "rally-turbo"
  | "pontiac-firebird"
  | "kraz-250"
  | "dababy-car";

export type RaceCarBodyStyle =
  | "ferrari"
  | "hellcat"
  | "gt"
  | "prototype"
  | "formula"
  | "rally";

export type RaceCarSpec = {
  id: RaceCarId;
  name: string;
  classLabel: string;
  tagline: string;
  bodyStyle: RaceCarBodyStyle;
  /** Public URL to a 3D GLB model if available. */
  modelUrl?: string;
  /** Y-axis rotation (radians) needed so the GLB car faces +Z forward. */
  modelYawOffset?: number;
  /** Target car length in world units when normalized for the track. */
  targetLength?: number;
  primaryHex: number;
  rivalHex: number;
  accentHex: number;
  swatch: [string, string];
  speedMul: number;
  accelMul: number;
  steerMul: number;
  stats: {
    speed: number;
    accel: number;
    grip: number;
  };
};

export const DEFAULT_PLAYER_CAR: RaceCarId = "mclaren-w1";
export const DEFAULT_RIVAL_CAR: RaceCarId = "citroen-c5-aircross";

/**
 * Every car is normalized to the same race-tuned performance envelope.
 * Body style, sound, and silhouette still differ, but top speed, launch, and
 * steering response are identical so online races are decided by driving.
 */
export const RACE_CAR_BALANCED_STATS = {
  speed: 4,
  accel: 4,
  grip: 4,
} as const;

export const RACE_CAR_BALANCED_MULTIPLIERS = {
  speedMul: 1,
  accelMul: 1,
  steerMul: 1,
} as const;

/** Uniform target length so every car — from micro EVs to dump trucks — fits the streets equally. */
export const RACE_CAR_UNIFORM_LENGTH = 3.35;

export const RACE_CARS: Record<RaceCarId, RaceCarSpec> = {
  "mclaren-w1": {
    id: "mclaren-w1",
    name: "McLaren W1",
    classLabel: "2025 Hypercar",
    tagline: "Active-aero hybrid V8 flagship with razor downforce and blistering top speed",
    bodyStyle: "prototype",
    modelUrl: "/models/cars/2025_mclaren_w1.glb",
    modelYawOffset: 0,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0xf97316,
    rivalHex: 0x38bdf8,
    accentHex: 0x0f172a,
    swatch: ["#f97316", "#ea580c"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "citroen-c5-aircross": {
    id: "citroen-c5-aircross",
    name: "Citroën C5 Aircross",
    classLabel: "Crossover SUV",
    tagline: "Planted wide stance with steady cornering balance and strong mid-range pull",
    bodyStyle: "rally",
    modelUrl: "/models/cars/citroen_c5_aircross.glb",
    // This GLB's headlights/grille are on local -Z; the race forward is +Z.
    modelYawOffset: Math.PI,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0x38bdf8,
    rivalHex: 0xf43f5e,
    accentHex: 0x1e293b,
    swatch: ["#38bdf8", "#0284c7"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "toyota-iq-ev": {
    id: "toyota-iq-ev",
    name: "Toyota iQ EV",
    classLabel: "Electric Micro",
    tagline: "Instant electric torque and featherweight hairpin agility in tight chicanes",
    bodyStyle: "rally",
    modelUrl: "/models/cars/toyota_iq_ev.glb",
    modelYawOffset: 0,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0x34d399,
    rivalHex: 0xa855f7,
    accentHex: 0x0f172a,
    swatch: ["#34d399", "#059669"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "toyota-hiace": {
    id: "toyota-hiace",
    name: "2005 Toyota HiAce",
    classLabel: "Street Van",
    tagline: "Iconic boxy sleeper van with unstoppable momentum and heavy-duty presence",
    bodyStyle: "gt",
    modelUrl: "/models/cars/2005_toyota_hiace.glb",
    // The HiAce is authored along +X; rotate its nose onto race-forward +Z.
    modelYawOffset: -Math.PI / 2,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0xe2e8f0,
    rivalHex: 0xf59e0b,
    accentHex: 0x334155,
    swatch: ["#e2e8f0", "#94a3b8"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "ferrari-sf90": {
    id: "ferrari-sf90",
    name: "Ferrari SF90",
    classLabel: "Italian Supercar",
    tagline: "Mid-engine Rosso Corsa wedge with twin-turbo V8 fury & razor aero",
    bodyStyle: "ferrari",
    primaryHex: 0xdc2626,
    rivalHex: 0xfacc15,
    accentHex: 0x111318,
    swatch: ["#dc2626", "#991b1b"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "hellcat-srt": {
    id: "hellcat-srt",
    name: "SRT Hellcat",
    classLabel: "Widebody Muscle",
    tagline: "Supercharged widebody coupe with quad halo lamps & brutal launch",
    bodyStyle: "hellcat",
    primaryHex: 0x3b4252,
    rivalHex: 0x7e22ce,
    accentHex: 0x090b10,
    swatch: ["#475569", "#1e293b"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "gt-viper": {
    id: "gt-viper",
    name: "Viper GT",
    classLabel: "V10 Supercar",
    tagline: "Blistering straight-line punch with sculpted wide-body poise",
    bodyStyle: "gt",
    primaryHex: 0x0284c7,
    rivalHex: 0xf43f5e,
    accentHex: 0x0f172a,
    swatch: ["#0284c7", "#0369a1"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "hyper-cyber": {
    id: "hyper-cyber",
    name: "Hyper Prototype",
    classLabel: "Le Mans LMH",
    tagline: "Low-drag teardrop canopy & high-speed downforce stability",
    bodyStyle: "prototype",
    primaryHex: 0xa855f7,
    rivalHex: 0xc084fc,
    accentHex: 0x09090b,
    swatch: ["#a855f7", "#6366f1"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "apex-f1": {
    id: "apex-f1",
    name: "Apex Formula",
    classLabel: "Open Wheel",
    tagline: "Crisp turn-in & balanced aero across every bend",
    bodyStyle: "formula",
    primaryHex: 0x22d3ee,
    rivalHex: 0x38bdf8,
    accentHex: 0x0f172a,
    swatch: ["#22d3ee", "#0ea5e9"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "rally-turbo": {
    id: "rally-turbo",
    name: "Drift Rally",
    classLabel: "WRC Turbo",
    tagline: "Explosive corner-exit launch & nimble hairpin agility",
    bodyStyle: "rally",
    primaryHex: 0xf59e0b,
    rivalHex: 0xfbbf24,
    accentHex: 0x1e293b,
    swatch: ["#f59e0b", "#ea580c"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "pontiac-firebird": {
    id: "pontiac-firebird",
    name: "Pontiac Firebird",
    classLabel: "2002 Trans Am",
    tagline: "Black-and-gold muscle with a roaring V8 and planted rear end",
    bodyStyle: "gt",
    modelUrl: "/models/cars/pontiac_firebird_trans_am_2002.glb",
    modelYawOffset: 0,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0x0f172a,
    rivalHex: 0xf59e0b,
    accentHex: 0x334155,
    swatch: ["#111827", "#f59e0b"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "kraz-250": {
    id: "kraz-250",
    name: "KrAZ 250",
    classLabel: "Dump Truck",
    tagline: "A gigantic Soviet dump truck with unstoppable straight-line presence",
    bodyStyle: "rally",
    modelUrl: "/models/cars/kraz_250_dump_truck.glb",
    // Cab windows, mirrors, and hood face +Z; the dump bed sits toward -Z.
    modelYawOffset: 0,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0x6b7f3a,
    rivalHex: 0xf59e0b,
    accentHex: 0x1f2937,
    swatch: ["#84cc16", "#4d7c0f"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
  "dababy-car": {
    id: "dababy-car",
    name: "DaBaby Car",
    classLabel: "Meme GT",
    tagline: "A tiny cartoon cruiser that somehow finds grip everywhere",
    bodyStyle: "gt",
    modelUrl: "/models/cars/dababy_car.glb",
    modelYawOffset: -Math.PI / 2,
    targetLength: RACE_CAR_UNIFORM_LENGTH,
    primaryHex: 0x38bdf8,
    rivalHex: 0xf472b6,
    accentHex: 0x0f172a,
    swatch: ["#38bdf8", "#a855f7"],
    ...RACE_CAR_BALANCED_MULTIPLIERS,
    stats: { ...RACE_CAR_BALANCED_STATS },
  },
};

export const RACE_CAR_LIST: RaceCarSpec[] = Object.values(RACE_CARS);

/** Featured 3D GLB cars shown in the interactive swipe showroom. */
export const SHOWROOM_CAR_LIST: RaceCarSpec[] = RACE_CAR_LIST.filter((car) =>
  Boolean(car.modelUrl),
);

export function isRaceCarId(raw: unknown): raw is RaceCarId {
  return typeof raw === "string" && raw in RACE_CARS;
}

export function resolveRaceCar(
  raw: unknown,
  fallback: RaceCarId = DEFAULT_PLAYER_CAR,
): RaceCarSpec {
  return isRaceCarId(raw) ? RACE_CARS[raw] : RACE_CARS[fallback];
}
