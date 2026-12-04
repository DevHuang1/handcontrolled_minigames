import { isMobileOptimized } from "./mobileDevice";
import {
  getResolutionPreset,
  type ResolutionPreset,
} from "./racingSettings";

/**
 * Shared render budget for the WebGL scenes.
 *
 * Honors the user's chosen ResolutionPreset ("auto" | "low" | "medium" | "high" | "ultra")
 * and falls back to device-aware defaults in "auto" mode.
 */
export type RenderQuality = {
  pixelRatio: number;
  frameIntervalMs: number;
  shadows: boolean;
  antialias: boolean;
  lowPower: boolean;
};

export function getRenderQuality(
  maxPixelRatio = 1.5,
  presetOverride?: ResolutionPreset,
): RenderQuality {
  const preset = presetOverride ?? getResolutionPreset();
  if (typeof window === "undefined") {
    return {
      pixelRatio: 1,
      frameIntervalMs: 1000 / 60,
      shadows: true,
      antialias: true,
      lowPower: false,
    };
  }

  const dpr = window.devicePixelRatio || 1;
  if (preset === "low") {
    return {
      pixelRatio: 0.65,
      frameIntervalMs: 1000 / 60,
      shadows: false,
      antialias: false,
      lowPower: true,
    };
  }
  if (preset === "medium") {
    return {
      pixelRatio: 1.0,
      frameIntervalMs: 1000 / 60,
      shadows: true,
      antialias: false,
      lowPower: false,
    };
  }
  if (preset === "high") {
    return {
      pixelRatio: Math.min(Math.max(dpr, 1.25), 1.5),
      frameIntervalMs: 1000 / 60,
      shadows: true,
      antialias: true,
      lowPower: false,
    };
  }
  if (preset === "ultra") {
    return {
      pixelRatio: Math.min(Math.max(dpr, 1.5), 2.0),
      frameIntervalMs: 1000 / 60,
      shadows: true,
      antialias: true,
      lowPower: false,
    };
  }

  // Mobile optimization profile: skip shadow maps & MSAA, cap render scale at
  // 0.9x, enable lightweight VFX, and keep a full 60 FPS target for low lag.
  if (isMobileOptimized()) {
    return {
      pixelRatio: Math.min(dpr, 0.9),
      frameIntervalMs: 1000 / 60,
      shadows: false,
      antialias: false,
      lowPower: true,
    };
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  const lowPower = cores <= 4 || memory <= 4 || reducedMotion;

  return {
    pixelRatio: Math.min(dpr, lowPower ? 1 : maxPixelRatio),
    frameIntervalMs: lowPower ? 1000 / 30 : 1000 / 60,
    shadows: !lowPower,
    antialias: !lowPower,
    lowPower,
  };
}

/**
 * Keeps ProMotion/120 Hz displays from rendering the same game twice per
 * frame. The 0.9 factor avoids skipping a frame simply because the browser's
 * 60 Hz timer lands a fraction of a millisecond early.
 */
export function shouldRenderFrame(
  lastRenderedAt: number,
  quality: RenderQuality,
  now: number,
): boolean {
  if (document.visibilityState === "hidden") return false;
  return now - lastRenderedAt >= quality.frameIntervalMs * 0.9;
}
