"use client";

import { useCallback, useEffect, useState } from "react";

export type MobileModePreference = "mobile" | "desktop" | null;

const MOBILE_MODE_STORAGE_KEY = "sentio:mobileMode";
const modeListeners = new Set<(pref: MobileModePreference) => void>();

/**
 * Detects phones and touch-first tablets (including iPadOS Safari reporting a
 * Mac user-agent) so mobile players can opt into built-in gyro steering and
 * mobile-optimized 3D graphics instead of scanning a phone-wheel QR code.
 */
export function isMobileDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  if (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
      ua,
    )
  ) {
    return true;
  }
  // iPadOS 13+ desktop-class Safari reports MacIntel with multi-touch.
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) {
    return true;
  }
  const coarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
  const smallViewport = Math.min(window.innerWidth, window.innerHeight) <= 920;
  return coarsePointer && navigator.maxTouchPoints > 0 && smallViewport;
}

export function getMobileModePreference(): MobileModePreference {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MOBILE_MODE_STORAGE_KEY);
    return raw === "mobile" || raw === "desktop" ? raw : null;
  } catch {
    return null;
  }
}

export function setMobileModePreference(pref: "mobile" | "desktop"): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MOBILE_MODE_STORAGE_KEY, pref);
    } catch {
      // Ignore storage failures (e.g. private browsing).
    }
  }
  for (const listener of modeListeners) listener(pref);
}

export function subscribeMobileModePreference(
  listener: (pref: MobileModePreference) => void,
): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

/**
 * True when mobile optimizations (built-in gyro, 60 FPS lightweight 3D graphics,
 * responsive mobile HUD) should be active. Honors explicit user preference first.
 */
export function isMobileOptimized(): boolean {
  const pref = getMobileModePreference();
  if (pref === "mobile") return true;
  if (pref === "desktop") return false;
  return isMobileDevice();
}

/**
 * SSR-safe hook exposing detected mobile status, saved user preference,
 * whether to show the "Are you on mobile?" prompt, and a setter.
 */
export function useMobileMode() {
  const [detectedMobile, setDetectedMobile] = useState(false);
  const [preference, setPreference] = useState<MobileModePreference>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setDetectedMobile(isMobileDevice());
      setPreference(getMobileModePreference());
      setHydrated(true);
    });
    const unsubscribe = subscribeMobileModePreference((next) => {
      setPreference(next);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, []);

  const setMobileMode = useCallback((mode: "mobile" | "desktop") => {
    setMobileModePreference(mode);
  }, []);

  const isMobile =
    preference === "mobile" || (preference === null && detectedMobile);
  const needsPrompt = hydrated && detectedMobile && preference === null;

  return {
    isMobile,
    detectedMobile,
    preference,
    needsPrompt,
    setMobileMode,
  } as const;
}

/** SSR-safe hook that resolves to true when mobile mode is active. */
export function useIsMobileDevice(): boolean {
  return useMobileMode().isMobile;
}

export type MobileGyroPermissionResult =
  | "granted"
  | "denied"
  | "insecure"
  | "error";

/**
 * Requests DeviceOrientation permission when required (iOS 13+ Safari).
 * Must be called from a user tap/click handler on iOS.
 */
export async function requestMobileGyroPermission(): Promise<MobileGyroPermissionResult> {
  if (typeof window === "undefined") return "error";
  const isIOS =
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS && !window.isSecureContext) {
    return "insecure";
  }
  try {
    const orientationEvent = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & {
          requestPermission?: () => Promise<"granted" | "denied">;
        })
      | undefined;
    if (typeof orientationEvent?.requestPermission === "function") {
      const permission = await orientationEvent.requestPermission();
      return permission === "granted" ? "granted" : "denied";
    }
    return "granted";
  } catch {
    return "error";
  }
}

/** True when the browser requires an explicit user gesture to enable gyro. */
export function needsGyroPermissionPrompt(): boolean {
  if (typeof window === "undefined") return false;
  const orientationEvent = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<"granted" | "denied">;
      })
    | undefined;
  return typeof orientationEvent?.requestPermission === "function";
}
