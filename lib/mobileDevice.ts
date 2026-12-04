"use client";

import { useEffect, useState } from "react";

/**
 * Detects phones and touch-first tablets (including iPadOS Safari reporting a
 * Mac user-agent) so mobile players use built-in device gyro & touch pedals
 * directly instead of scanning a secondary phone-wheel QR code.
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

/** SSR-safe hook that resolves to true on phones and touch tablets. */
export function useIsMobileDevice(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setMobile(isMobileDevice());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return mobile;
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
