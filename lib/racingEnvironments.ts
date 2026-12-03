export type RaceEnvId =
  | "alpine-day"
  | "sunset-canyon"
  | "coastal-circuit"
  | "neon-night";

export type RaceEnvPropKind = "mountains" | "mesas" | "palms" | "towers";

export type RaceEnvTheme = {
  id: RaceEnvId;
  name: string;
  tagline: string;
  outdoor: boolean;
  swatch: [string, string];
  skyTopCss: string;
  skyHorizonCss: string;
  sunCss: string;
  sunPosition: [number, number, number];
  fogHex: number;
  fogNear: number;
  fogFar: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  sunHex: number;
  sunIntensity: number;
  rimHex: number;
  rimIntensity: number;
  groundBaseCss: string;
  groundAccentCss: string;
  groundFallbackHex: number;
  asphaltHex: number;
  curbPrimaryHex: number;
  curbSecondaryHex: number;
  outerRailHex: number;
  innerRailHex: number;
  dashHex: number;
  dashOpacity: number;
  particleHex: number;
  clouds: boolean;
  stars: boolean;
  waterRing: boolean;
  propKind: RaceEnvPropKind;
};

export const DEFAULT_RACE_ENV: RaceEnvId = "alpine-day";

export const RACE_ENVIRONMENTS: Record<RaceEnvId, RaceEnvTheme> = {
  "alpine-day": {
    id: "alpine-day",
    name: "Alpine Valley",
    tagline: "Blue skies, sunlit pine hills & crisp tarmac shadows",
    outdoor: true,
    swatch: ["#38bdf8", "#4ade80"],
    skyTopCss: "#1d6fa5",
    skyHorizonCss: "#bfe6ff",
    sunCss: "#fffbeb",
    sunPosition: [-55, 62, 34],
    fogHex: 0xaedcf7,
    fogNear: 95,
    fogFar: 255,
    hemiSkyHex: 0xcbeafe,
    hemiGroundHex: 0x355c2e,
    hemiIntensity: 1.05,
    sunHex: 0xfff7e6,
    sunIntensity: 2.55,
    rimHex: 0x7dd3fc,
    rimIntensity: 0.7,
    groundBaseCss: "#376630",
    groundAccentCss: "#2a4f25",
    groundFallbackHex: 0x35612e,
    asphaltHex: 0x262b34,
    curbPrimaryHex: 0xdc2626,
    curbSecondaryHex: 0xf8fafc,
    outerRailHex: 0xcbd5e1,
    innerRailHex: 0xef4444,
    dashHex: 0xf8fafc,
    dashOpacity: 0.55,
    particleHex: 0xf8fafc,
    clouds: true,
    stars: false,
    waterRing: false,
    propKind: "mountains",
  },
  "sunset-canyon": {
    id: "sunset-canyon",
    name: "Sunset Canyon",
    tagline: "Golden hour sandstone mesas & long canyon shadows",
    outdoor: true,
    swatch: ["#f59e0b", "#fb7185"],
    skyTopCss: "#311642",
    skyHorizonCss: "#fb923c",
    sunCss: "#fde68a",
    sunPosition: [-68, 28, -42],
    fogHex: 0xc2694d,
    fogNear: 88,
    fogFar: 245,
    hemiSkyHex: 0xfdba74,
    hemiGroundHex: 0x54291a,
    hemiIntensity: 1.0,
    sunHex: 0xffb366,
    sunIntensity: 2.75,
    rimHex: 0xf472b6,
    rimIntensity: 0.75,
    groundBaseCss: "#8c4a2b",
    groundAccentCss: "#69331c",
    groundFallbackHex: 0x824327,
    asphaltHex: 0x29232c,
    curbPrimaryHex: 0xf59e0b,
    curbSecondaryHex: 0xfef3c7,
    outerRailHex: 0xf59e0b,
    innerRailHex: 0xfb7185,
    dashHex: 0xfde68a,
    dashOpacity: 0.5,
    particleHex: 0xfdba74,
    clouds: true,
    stars: false,
    waterRing: false,
    propKind: "mesas",
  },
  "coastal-circuit": {
    id: "coastal-circuit",
    name: "Emerald Coast",
    tagline: "Sunlit tropical bay, palm groves & ocean horizon",
    outdoor: true,
    swatch: ["#0ea5e9", "#facc15"],
    skyTopCss: "#0284c7",
    skyHorizonCss: "#bae6fd",
    sunCss: "#fef9c3",
    sunPosition: [46, 58, -48],
    fogHex: 0x99d9f2,
    fogNear: 95,
    fogFar: 255,
    hemiSkyHex: 0xe0f2fe,
    hemiGroundHex: 0x2d6a4f,
    hemiIntensity: 1.1,
    sunHex: 0xfffbeb,
    sunIntensity: 2.5,
    rimHex: 0x38bdf8,
    rimIntensity: 0.75,
    groundBaseCss: "#3a7d44",
    groundAccentCss: "#2b6134",
    groundFallbackHex: 0x35743e,
    asphaltHex: 0x27303a,
    curbPrimaryHex: 0x0ea5e9,
    curbSecondaryHex: 0xfef9c3,
    outerRailHex: 0x38bdf8,
    innerRailHex: 0xfacc15,
    dashHex: 0xf8fafc,
    dashOpacity: 0.52,
    particleHex: 0xe0f2fe,
    clouds: true,
    stars: false,
    waterRing: true,
    propKind: "palms",
  },
  "neon-night": {
    id: "neon-night",
    name: "Midnight Neon",
    tagline: "Floodlit midnight circuit with cyan & rose rails",
    outdoor: false,
    swatch: ["#22d3ee", "#f43f5e"],
    skyTopCss: "#03050b",
    skyHorizonCss: "#0c1428",
    sunCss: "#93c5fd",
    sunPosition: [-35, 52, 26],
    fogHex: 0x050812,
    fogNear: 75,
    fogFar: 225,
    hemiSkyHex: 0x9ddcff,
    hemiGroundHex: 0x07120d,
    hemiIntensity: 1.15,
    sunHex: 0xe0f2fe,
    sunIntensity: 2.2,
    rimHex: 0xf43f5e,
    rimIntensity: 1.1,
    groundBaseCss: "#07110f",
    groundAccentCss: "#14352b",
    groundFallbackHex: 0x07110f,
    asphaltHex: 0x141b2b,
    curbPrimaryHex: 0x334155,
    curbSecondaryHex: 0x475569,
    outerRailHex: 0x22d3ee,
    innerRailHex: 0xf43f5e,
    dashHex: 0xe2e8f0,
    dashOpacity: 0.24,
    particleHex: 0x93c5fd,
    clouds: false,
    stars: true,
    waterRing: false,
    propKind: "towers",
  },
};

export const RACE_ENV_LIST: RaceEnvTheme[] = Object.values(RACE_ENVIRONMENTS);

export function isRaceEnvId(raw: unknown): raw is RaceEnvId {
  return typeof raw === "string" && raw in RACE_ENVIRONMENTS;
}

export function resolveRaceEnv(raw: unknown): RaceEnvTheme {
  return isRaceEnvId(raw)
    ? RACE_ENVIRONMENTS[raw]
    : RACE_ENVIRONMENTS[DEFAULT_RACE_ENV];
}
