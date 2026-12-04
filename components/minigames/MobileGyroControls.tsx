"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { playUiClick, playUiConfirm } from "@/lib/audio";
import {
  needsGyroPermissionPrompt,
  requestMobileGyroPermission,
  type MobileGyroPermissionResult,
} from "@/lib/mobileDevice";
import type { RaceControl } from "@/lib/racing";
import {
  getGyroSensitivity,
  gyroSensitivityToDegrees,
  subscribeGyroSensitivity,
} from "@/lib/racingSettings";
import {
  tiltAxisForOrientation,
  tiltSignForOrientation,
  tiltToSteer,
} from "@/lib/tiltSteering";

type MobileGyroControlsProps = {
  /** Called whenever steer/throttle/brake/boost updates (and on a 30 Hz tick while active). */
  onControl: (control: RaceControl) => void;
  /** True if gyro permission was already granted in the lobby screen. */
  initialGyroActive?: boolean;
  /** Disable input emission when the race is finished. */
  disabled?: boolean;
};

/**
 * Native mobile racing HUD: uses the device's built-in gyroscope for tilt
 * steering (with 1-tap calibration & touch steer fallback) plus bottom-corner
 * BRAKE, R2 NITRO, and GAS pedals so mobile players drive directly on their
 * phone without scanning a QR code.
 */
export default function MobileGyroControls({
  onControl,
  initialGyroActive = false,
  disabled = false,
}: MobileGyroControlsProps) {
  const onControlRef = useRef(onControl);
  useEffect(() => {
    onControlRef.current = onControl;
  }, [onControl]);

  const [gyroActive, setGyroActive] = useState<boolean>(
    () => initialGyroActive || !needsGyroPermissionPrompt(),
  );
  const [gyroStatus, setGyroStatus] = useState<
    "idle" | "active" | "denied" | "insecure" | "unsupported" | "error"
  >("idle");
  const [gyroInvert, setGyroInvert] = useState(false);
  const [steerUi, setSteerUi] = useState(0);
  const [pedals, setPedals] = useState({
    throttle: 0,
    brake: false,
    boost: false,
    left: false,
    right: false,
  });

  const pedalsRef = useRef(pedals);
  const gyroRawRef = useRef<number | null>(null);
  const gyroNeutralRef = useRef<number | null>(null);
  const gyroSteerRef = useRef(0);
  const gyroInvertRef = useRef(false);
  const sensitivityRef = useRef<number>(getGyroSensitivity());
  const uiTickRef = useRef(0);

  useEffect(() => {
    gyroInvertRef.current = gyroInvert;
  }, [gyroInvert]);

  useEffect(() => {
    return subscribeGyroSensitivity((next) => {
      sensitivityRef.current = next;
    });
  }, []);

  const emitNow = useCallback(() => {
    if (disabled) return;
    const p = pedalsRef.current;
    const touchSteer = (p.right ? 1 : 0) - (p.left ? 1 : 0);
    const steer = touchSteer !== 0 ? touchSteer : gyroSteerRef.current;
    onControlRef.current({
      steer,
      throttle: p.throttle,
      brake: p.brake,
      boost: p.boost,
      at: performance.now(),
    });
  }, [disabled]);

  // Listen to device orientation for tilt steering when gyro is active.
  useEffect(() => {
    if (!gyroActive || disabled) return;
    let seen = false;
    let hasRelative = false;
    let disposed = false;
    let rateBeta = 0;
    let rateGamma = 0;

    const orientationAngle = () =>
      screen.orientation?.angle ??
      (window as Window & { orientation?: number }).orientation ??
      0;

    const onMotion = (event: DeviceMotionEvent) => {
      const rot = event.rotationRate;
      if (!rot) return;
      if (typeof rot.beta === "number" && Number.isFinite(rot.beta)) {
        rateBeta = rot.beta;
      }
      if (typeof rot.gamma === "number" && Number.isFinite(rot.gamma)) {
        rateGamma = rot.gamma;
      }
    };

    const handleOrientation = (
      event: DeviceOrientationEvent,
      isAbsolute: boolean,
    ) => {
      // Prefer the fast relative IMU stream; ignore compass-fused
      // deviceorientationabsolute once relative events are arriving.
      if (isAbsolute && hasRelative) return;
      const angle = orientationAngle();
      const axis = tiltAxisForOrientation(angle);
      const orientationFlip = tiltSignForOrientation(angle) < 0;
      const raw = axis === "beta" ? event.beta : event.gamma;
      if (raw === null || !Number.isFinite(raw)) return;
      if (!isAbsolute) hasRelative = true;
      if (!seen) {
        seen = true;
        setGyroStatus("active");
      }
      gyroRawRef.current = raw;
      if (gyroNeutralRef.current === null) {
        gyroNeutralRef.current = raw;
      }
      const rate = axis === "beta" ? rateBeta : rateGamma;
      const lead = Math.max(-6, Math.min(6, rate * 0.025));
      gyroSteerRef.current = tiltToSteer(raw + lead, gyroNeutralRef.current, {
        sensitivity: gyroSensitivityToDegrees(sensitivityRef.current),
        invert: gyroInvertRef.current !== orientationFlip,
      });
      emitNow();
      const now = performance.now();
      if (now - uiTickRef.current > 32) {
        uiTickRef.current = now;
        setSteerUi(gyroSteerRef.current);
      }
    };

    const onRelative = (event: DeviceOrientationEvent) =>
      handleOrientation(event, false);
    const onAbsolute = (event: Event) =>
      handleOrientation(event as DeviceOrientationEvent, true);

    const recalibrateOnRotate = () => {
      gyroNeutralRef.current = null;
      gyroSteerRef.current = 0;
      rateBeta = 0;
      rateGamma = 0;
    };

    window.addEventListener("devicemotion", onMotion, true);
    window.addEventListener("deviceorientation", onRelative, true);
    window.addEventListener("deviceorientationabsolute", onAbsolute, true);
    window.addEventListener("orientationchange", recalibrateOnRotate);
    screen.orientation?.addEventListener?.("change", recalibrateOnRotate);

    const timeout = window.setTimeout(() => {
      if (!disposed && !seen) {
        setGyroStatus("unsupported");
        setGyroActive(false);
      }
    }, 2000);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      window.removeEventListener("devicemotion", onMotion, true);
      window.removeEventListener("deviceorientation", onRelative, true);
      window.removeEventListener("deviceorientationabsolute", onAbsolute, true);
      window.removeEventListener("orientationchange", recalibrateOnRotate);
      screen.orientation?.removeEventListener?.("change", recalibrateOnRotate);
    };
  }, [disabled, emitNow, gyroActive]);

  // Keep control timestamps fresh while pedals or gyro are active.
  useEffect(() => {
    if (disabled) return;
    const timer = window.setInterval(() => {
      emitNow();
    }, 33);
    return () => window.clearInterval(timer);
  }, [disabled, emitNow]);

  async function handleEnableGyro(): Promise<void> {
    playUiClick();
    const res: MobileGyroPermissionResult = await requestMobileGyroPermission();
    if (res === "granted") {
      gyroNeutralRef.current = null;
      gyroSteerRef.current = 0;
      setGyroStatus("idle");
      setGyroActive(true);
    } else {
      setGyroStatus(res);
      setGyroActive(false);
    }
  }

  function handleCalibrate(): void {
    if (gyroRawRef.current !== null) {
      gyroNeutralRef.current = gyroRawRef.current;
    } else {
      gyroNeutralRef.current = null;
    }
    gyroSteerRef.current = 0;
    setSteerUi(0);
    playUiConfirm();
    emitNow();
  }

  function setPedalState(
    patch: Partial<typeof pedals>,
    event?: React.PointerEvent<HTMLButtonElement>,
    capture?: boolean,
  ) {
    if (event) {
      try {
        if (capture) event.currentTarget.setPointerCapture(event.pointerId);
        else event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore capture errors on synthetic pointers.
      }
    }
    const next = { ...pedalsRef.current, ...patch };
    pedalsRef.current = next;
    setPedals(next);
    emitNow();
  }

  if (disabled) return null;

  const showTouchSteer = !gyroActive || gyroStatus === "unsupported" || gyroStatus === "denied" || gyroStatus === "insecure";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] select-none touch-none">
      {/* Compact gyro status & quick calibrate bar */}
      <div className="pointer-events-auto mx-auto flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 backdrop-blur-md">
        {gyroActive ? (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-200">
              Gyro
            </span>
            <div className="relative mx-1 h-1.5 w-16 rounded-full bg-white/15">
              <div
                className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-300"
                style={{ left: `${50 + steerUi * 44}%` }}
              />
            </div>
            <button
              type="button"
              onClick={handleCalibrate}
              className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.14em] text-white/85"
            >
              Center
            </button>
            <button
              type="button"
              onClick={() => setGyroInvert((v) => !v)}
              className={`rounded-full border px-2 py-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.14em] ${
                gyroInvert
                  ? "border-amber-300/60 bg-amber-400/20 text-amber-200"
                  : "border-white/15 bg-white/5 text-white/65"
              }`}
            >
              Inv
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void handleEnableGyro()}
            className="rounded-full border border-cyan-300/45 bg-cyan-400/20 px-3 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-100"
          >
            {gyroStatus === "insecure"
              ? "Gyro needs HTTPS · Touch steer on"
              : gyroStatus === "denied"
                ? "Gyro denied · Tap to retry"
                : "Tap to enable gyro"}
          </button>
        )}
      </div>

      {/* Bottom pedals row */}
      <div className="flex items-end justify-between gap-2">
        {/* Left cluster: Brake (+ fallback touch steer if gyro off) */}
        <div className="pointer-events-auto flex items-end gap-2">
          {showTouchSteer && (
            <>
              <button
                type="button"
                aria-label="Steer left"
                onPointerDown={(e) => setPedalState({ left: true }, e, true)}
                onPointerUp={(e) => setPedalState({ left: false }, e, false)}
                onPointerCancel={(e) => setPedalState({ left: false }, e, false)}
                onLostPointerCapture={() => setPedalState({ left: false })}
                className={`h-16 w-14 rounded-2xl border text-lg font-black transition active:scale-95 ${
                  pedals.left
                    ? "border-cyan-200 bg-cyan-400/80 text-[#041016]"
                    : "border-white/20 bg-black/55 text-white/85 backdrop-blur-md"
                }`}
              >
                ◀
              </button>
              <button
                type="button"
                aria-label="Steer right"
                onPointerDown={(e) => setPedalState({ right: true }, e, true)}
                onPointerUp={(e) => setPedalState({ right: false }, e, false)}
                onPointerCancel={(e) => setPedalState({ right: false }, e, false)}
                onLostPointerCapture={() => setPedalState({ right: false })}
                className={`h-16 w-14 rounded-2xl border text-lg font-black transition active:scale-95 ${
                  pedals.right
                    ? "border-cyan-200 bg-cyan-400/80 text-[#041016]"
                    : "border-white/20 bg-black/55 text-white/85 backdrop-blur-md"
                }`}
              >
                ▶
              </button>
            </>
          )}
          <button
            type="button"
            aria-label="Brake"
            onPointerDown={(e) => {
              playUiClick();
              setPedalState({ brake: true }, e, true);
            }}
            onPointerUp={(e) => setPedalState({ brake: false }, e, false)}
            onPointerCancel={(e) => setPedalState({ brake: false }, e, false)}
            onLostPointerCapture={() => setPedalState({ brake: false })}
            className={`h-20 w-24 rounded-2xl border font-mono text-xs font-black uppercase tracking-[0.2em] backdrop-blur-md transition active:scale-95 ${
              pedals.brake
                ? "border-rose-200 bg-rose-500/85 text-white shadow-[0_0_30px_rgba(244,63,94,0.55)]"
                : "border-rose-400/40 bg-rose-500/20 text-rose-100"
            }`}
          >
            Brake
          </button>
        </div>

        {/* Right cluster: R2 Nitro + Gas */}
        <div className="pointer-events-auto flex items-end gap-2">
          <button
            type="button"
            aria-label="Nitro boost"
            onPointerDown={(e) => {
              playUiClick();
              setPedalState({ boost: true }, e, true);
            }}
            onPointerUp={(e) => setPedalState({ boost: false }, e, false)}
            onPointerCancel={(e) => setPedalState({ boost: false }, e, false)}
            onLostPointerCapture={() => setPedalState({ boost: false })}
            className={`flex h-20 w-18 flex-col items-center justify-center gap-0.5 rounded-2xl border backdrop-blur-md transition active:scale-95 ${
              pedals.boost
                ? "border-sky-200 bg-[#0b8ce8] text-white shadow-[0_0_32px_rgba(56,189,248,0.65)]"
                : "border-sky-300/40 bg-[#0070d1]/25 text-sky-100"
            }`}
          >
            <span className="grid h-6 w-6 place-items-center rounded-full border border-white/35 bg-[#0070d1] font-mono text-[8px] font-black text-white">
              R2
            </span>
            <span className="font-mono text-[8px] font-black uppercase tracking-[0.16em]">
              Nitro
            </span>
          </button>
          <button
            type="button"
            aria-label="Accelerate"
            onPointerDown={(e) => {
              playUiClick();
              setPedalState({ throttle: 1 }, e, true);
            }}
            onPointerUp={(e) => setPedalState({ throttle: 0 }, e, false)}
            onPointerCancel={(e) => setPedalState({ throttle: 0 }, e, false)}
            onLostPointerCapture={() => setPedalState({ throttle: 0 })}
            className={`h-20 w-28 rounded-2xl border font-mono text-sm font-black uppercase tracking-[0.22em] backdrop-blur-md transition active:scale-95 ${
              pedals.throttle > 0
                ? "border-cyan-200 bg-cyan-400/90 text-[#041016] shadow-[0_0_34px_rgba(34,211,238,0.65)]"
                : "border-cyan-300/40 bg-cyan-400/20 text-cyan-100"
            }`}
          >
            Gas
          </button>
        </div>
      </div>
    </div>
  );
}
