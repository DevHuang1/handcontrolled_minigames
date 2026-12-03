export type RaceCarId =
  | "apex-f1"
  | "gt-viper"
  | "rally-turbo"
  | "hyper-cyber";

export type RaceCarBodyStyle = "formula" | "gt" | "rally" | "prototype";

export type RaceCarSpec = {
  id: RaceCarId;
  name: string;
  classLabel: string;
  tagline: string;
  bodyStyle: RaceCarBodyStyle;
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

export const DEFAULT_PLAYER_CAR: RaceCarId = "apex-f1";
export const DEFAULT_RIVAL_CAR: RaceCarId = "gt-viper";

export const RACE_CARS: Record<RaceCarId, RaceCarSpec> = {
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
    speedMul: 1.0,
    accelMul: 1.0,
    steerMul: 1.02,
    stats: { speed: 4, accel: 4, grip: 5 },
  },
  "gt-viper": {
    id: "gt-viper",
    name: "Viper GT",
    classLabel: "Supercar",
    tagline: "Blistering straight-line punch with wide-body poise",
    bodyStyle: "gt",
    primaryHex: 0xf43f5e,
    rivalHex: 0xfb7185,
    accentHex: 0x18181b,
    swatch: ["#f43f5e", "#be123c"],
    speedMul: 1.06,
    accelMul: 0.97,
    steerMul: 0.96,
    stats: { speed: 5, accel: 4, grip: 3 },
  },
  "rally-turbo": {
    id: "rally-turbo",
    name: "Drift Rally",
    classLabel: "Rally Spec",
    tagline: "Explosive corner-exit launch & nimble hairpin agility",
    bodyStyle: "rally",
    primaryHex: 0xf59e0b,
    rivalHex: 0xfbbf24,
    accentHex: 0x1e293b,
    swatch: ["#f59e0b", "#ea580c"],
    speedMul: 0.96,
    accelMul: 1.08,
    steerMul: 1.08,
    stats: { speed: 3, accel: 5, grip: 5 },
  },
  "hyper-cyber": {
    id: "hyper-cyber",
    name: "Hyper Prototype",
    classLabel: "Le Mans",
    tagline: "Low-drag canopy & high-speed downforce stability",
    bodyStyle: "prototype",
    primaryHex: 0xa855f7,
    rivalHex: 0xc084fc,
    accentHex: 0x09090b,
    swatch: ["#a855f7", "#6366f1"],
    speedMul: 1.04,
    accelMul: 1.02,
    steerMul: 1.01,
    stats: { speed: 5, accel: 4, grip: 4 },
  },
};

export const RACE_CAR_LIST: RaceCarSpec[] = Object.values(RACE_CARS);

export function isRaceCarId(raw: unknown): raw is RaceCarId {
  return typeof raw === "string" && raw in RACE_CARS;
}

export function resolveRaceCar(
  raw: unknown,
  fallback: RaceCarId = DEFAULT_PLAYER_CAR,
): RaceCarSpec {
  return isRaceCarId(raw) ? RACE_CARS[raw] : RACE_CARS[fallback];
}
