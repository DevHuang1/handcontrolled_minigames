export type ResolutionPreset = "auto" | "low" | "medium" | "high" | "ultra";

export const RESOLUTION_PRESETS: readonly {
  id: ResolutionPreset;
  label: string;
  shortLabel: string;
  detail: string;
}[] = [
  { id: "auto", label: "Auto", shortLabel: "AUTO", detail: "Matches your device" },
  { id: "low", label: "Low", shortLabel: "LOW", detail: "0.65× · max FPS" },
  { id: "medium", label: "Medium", shortLabel: "MED", detail: "1.0× · balanced" },
  { id: "high", label: "High", shortLabel: "HIGH", detail: "1.5× · crisp & shadows" },
  { id: "ultra", label: "Ultra", shortLabel: "ULTRA", detail: "2.0× · native Retina" },
];

export const GYRO_SENSITIVITY_MIN = 0.5;
export const GYRO_SENSITIVITY_MAX = 2.0;
export const GYRO_SENSITIVITY_DEFAULT = 1.0;

const RESOLUTION_STORAGE_KEY = "sentio:raceResolution";
const GYRO_SENSITIVITY_STORAGE_KEY = "sentio:gyroSensitivity";

const resolutionListeners = new Set<(preset: ResolutionPreset) => void>();
const gyroListeners = new Set<(value: number) => void>();

export function isResolutionPreset(raw: unknown): raw is ResolutionPreset {
  return (
    raw === "auto" ||
    raw === "low" ||
    raw === "medium" ||
    raw === "high" ||
    raw === "ultra"
  );
}

export function clampGyroSensitivity(value: number): number {
  if (!Number.isFinite(value)) return GYRO_SENSITIVITY_DEFAULT;
  return Math.round(
    Math.min(GYRO_SENSITIVITY_MAX, Math.max(GYRO_SENSITIVITY_MIN, value)) * 10,
  ) / 10;
}

/**
 * Converts a user-facing gyro sensitivity multiplier (0.5x..2.0x) into the
 * full-lock tilt angle in degrees consumed by `tiltToSteer`.
 * 1.0x = 30°, 2.0x = 15° (faster turn), 0.5x = 60° (gentler turn).
 */
export function gyroSensitivityToDegrees(multiplier: number): number {
  const safe = clampGyroSensitivity(multiplier);
  return Math.max(10, Math.round((30 / safe) * 10) / 10);
}

export function getResolutionPreset(): ResolutionPreset {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(RESOLUTION_STORAGE_KEY);
    return isResolutionPreset(raw) ? raw : "auto";
  } catch {
    return "auto";
  }
}

export function setResolutionPreset(preset: ResolutionPreset): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(RESOLUTION_STORAGE_KEY, preset);
    } catch {
      // Ignore storage errors
    }
  }
  for (const listener of resolutionListeners) listener(preset);
}

export function subscribeResolutionPreset(
  listener: (preset: ResolutionPreset) => void,
): () => void {
  resolutionListeners.add(listener);
  return () => {
    resolutionListeners.delete(listener);
  };
}

export function nextResolutionPreset(current: ResolutionPreset): ResolutionPreset {
  const order: ResolutionPreset[] = ["auto", "low", "medium", "high", "ultra"];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function getGyroSensitivity(): number {
  if (typeof window === "undefined") return GYRO_SENSITIVITY_DEFAULT;
  try {
    const raw = window.localStorage.getItem(GYRO_SENSITIVITY_STORAGE_KEY);
    if (!raw) return GYRO_SENSITIVITY_DEFAULT;
    return clampGyroSensitivity(Number(raw));
  } catch {
    return GYRO_SENSITIVITY_DEFAULT;
  }
}

export function setGyroSensitivity(value: number): number {
  const clamped = clampGyroSensitivity(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(GYRO_SENSITIVITY_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  }
  for (const listener of gyroListeners) listener(clamped);
  return clamped;
}

export function subscribeGyroSensitivity(
  listener: (value: number) => void,
): () => void {
  gyroListeners.add(listener);
  return () => {
    gyroListeners.delete(listener);
  };
}
