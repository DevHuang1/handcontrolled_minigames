/**
 * Shared render budget for the WebGL scenes.
 *
 * Phones, tablets and low-core laptops pay a large fill-rate cost for a
 * Retina-resolution canvas with MSAA and soft shadows. These games are
 * stylised and read fine at 1x with a single-pass shadow map, so cap the
 * pixel ratio and frame rate based on the device instead of always asking
 * for the maximum.
 */
export type RenderQuality = {
  pixelRatio: number;
  frameIntervalMs: number;
  shadows: boolean;
  antialias: boolean;
  lowPower: boolean;
};

export function getRenderQuality(maxPixelRatio = 1.5): RenderQuality {
  if (typeof window === "undefined") {
    return {
      pixelRatio: 1,
      frameIntervalMs: 1000 / 60,
      shadows: true,
      antialias: true,
      lowPower: false,
    };
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  const lowPower = cores <= 4 || memory <= 4 || reducedMotion;
  const dpr = window.devicePixelRatio || 1;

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
