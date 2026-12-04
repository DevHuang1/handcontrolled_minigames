"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SoundToggleButton from "@/components/SoundToggleButton";
import CarShowroom3D from "@/components/minigames/CarShowroom3D";
import { useMultiplayer } from "@/hooks/useMultiplayer";
import { playConnectSound, playUiClick, playUiConfirm } from "@/lib/audio";
import { resolveRaceCar, type RaceCarId } from "@/lib/racingCars";
import { SIX_RACE_CAR_IDS } from "@/lib/sixRace";
import {
  tiltAxisForOrientation,
  tiltSignForOrientation,
  tiltToSteer,
} from "@/lib/tiltSteering";
import {
  GYRO_SENSITIVITY_MAX,
  GYRO_SENSITIVITY_MIN,
  getGyroSensitivity,
  gyroSensitivityToDegrees,
  setGyroSensitivity,
} from "@/lib/racingSettings";

type WheelInput = {
  steer: number;
  throttle: number;
  brake: boolean;
  boost: boolean;
};

const EMPTY_INPUT: WheelInput = {
  steer: 0,
  throttle: 0,
  brake: false,
  boost: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Phone steering wheel for split-screen racing.
 *
 * Opened from one of the two QR codes on the desktop. It joins the shared relay
 * room, then streams steer/throttle/brake at 20 Hz. No camera or WebRTC is
 * needed, so this page is intentionally tiny and touch-first.
 */
export default function RaceWheelPage() {
  const multiplayer = useMultiplayer({
    localStream: null,
    dataRelay: true,
    persistName: false,
  });
  const { phase, error, joinRoom, sendRelay } = multiplayer;
  const [code, setCode] = useState<string | null>(null);
  const [player, setPlayer] = useState(1);
  const [localMode, setLocalMode] = useState(false);
  const [localHostConnected, setLocalHostConnected] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localRetry, setLocalRetry] = useState(0);
  const [input, setInput] = useState<WheelInput>(EMPTY_INPUT);
  const inputRef = useRef<WheelInput>(EMPTY_INPUT);
  const inputSeqRef = useRef(0);
  const joinAttempted = useRef(false);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [sixMode, setSixMode] = useState(false);
  const [sixSeat, setSixSeat] = useState<number | null>(null);
  const [sixCarId, setSixCarId] = useState<RaceCarId | null>(null);
  const [carPickerOpen, setCarPickerOpen] = useState(false);
  const previousCarRef = useRef<RaceCarId | null>(null);
  const [sixConnected, setSixConnected] = useState(false);
  const [sixHostConnected, setSixHostConnected] = useState(false);
  const [sixError, setSixError] = useState<string | null>(null);
  const sixSeatRef = useRef<number | null>(null);
  const sixClientIdRef = useRef("");
  const sixConnectedRef = useRef(false);
  const sixHostRef = useRef(false);
  const [gyroStatus, setGyroStatus] = useState<
    "idle" | "denied" | "unsupported" | "insecure" | "error"
  >("idle");
  const [secureContext, setSecureContext] = useState(true);
  const [gyroInvert, setGyroInvert] = useState(false);
  const [gyroAxis, setGyroAxis] = useState<"auto" | "beta" | "gamma">("auto");
  const [gyroSensitivity, setGyroSensitivityState] = useState<number>(() =>
    getGyroSensitivity(),
  );
  const [gyroCalibrated, setGyroCalibrated] = useState(false);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const gyroRawRef = useRef<number | null>(null);
  const gyroNeutralRef = useRef<number | null>(null);
  const gyroSmoothRef = useRef(0);
  const gyroInvertRef = useRef(false);
  const gyroAxisRef = useRef<"auto" | "beta" | "gamma">("auto");
  const gyroSensitivityRef = useRef<number>(getGyroSensitivity());
  const gyroUiAtRef = useRef(0);
  const notifyInputRef = useRef<() => void>(() => {});
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startSteer: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const updateInput = useCallback((next: Partial<WheelInput>) => {
    const value = { ...inputRef.current, ...next };
    inputRef.current = value;
    setInput(value);
    notifyInputRef.current();
  }, []);

  useEffect(() => {
    gyroInvertRef.current = gyroInvert;
  }, [gyroInvert]);

  useEffect(() => {
    gyroSensitivityRef.current = gyroSensitivity;
  }, [gyroSensitivity]);

  useEffect(() => {
    gyroAxisRef.current = gyroAxis;
    gyroNeutralRef.current = null;
    gyroSmoothRef.current = 0;
    readyRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      setGyroCalibrated(false);
      setReady(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [gyroAxis]);

  useEffect(() => {
    if (!gyroEnabled) {
      gyroSmoothRef.current = 0;
      inputRef.current = { ...inputRef.current, steer: 0 };
      notifyInputRef.current();
      const frame = window.requestAnimationFrame(() =>
        setInput((current) =>
          current.steer === 0 ? current : { ...current, steer: 0 },
        ),
      );
      return () => window.cancelAnimationFrame(frame);
    }

    let seen = false;
    let hasRelative = false;
    let disposed = false;
    let timeout = 0;
    let rateBeta = 0;
    let rateGamma = 0;
    const orientationAngle = () =>
      screen.orientation?.angle ??
      (window as Window & { orientation?: number }).orientation ??
      0;

    // Raw hardware gyro rotationRate (deg/s) arrives ~25ms ahead of OS-fused
    // deviceorientation, letting us cancel sensor-fusion lag with a tiny lead.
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
      // Prefer the low-latency relative IMU stream; ignore compass-fused
      // deviceorientationabsolute once relative events are arriving.
      if (isAbsolute && hasRelative) return;
      const angle = orientationAngle();
      const axis =
        gyroAxisRef.current === "auto"
          ? tiltAxisForOrientation(angle)
          : gyroAxisRef.current;
      const orientationFlip =
        gyroAxisRef.current === "auto" && tiltSignForOrientation(angle) < 0;
      const raw = axis === "beta" ? event.beta : event.gamma;
      if (raw === null || !Number.isFinite(raw)) return;
      if (!isAbsolute) hasRelative = true;
      seen = true;
      gyroRawRef.current = raw;
      if (gyroNeutralRef.current === null) {
        gyroNeutralRef.current = raw;
        setGyroCalibrated(true);
      }
      const rate = axis === "beta" ? rateBeta : rateGamma;
      const lead = clamp(rate * 0.025, -6, 6);
      const steer = tiltToSteer(raw + lead, gyroNeutralRef.current, {
        sensitivity: gyroSensitivityToDegrees(gyroSensitivityRef.current),
        invert: gyroInvertRef.current !== orientationFlip,
      });
      gyroSmoothRef.current = steer;
      inputRef.current = { ...inputRef.current, steer };
      notifyInputRef.current();
      const now = performance.now();
      if (now - gyroUiAtRef.current > 32) {
        gyroUiAtRef.current = now;
        setInput((current) => ({ ...current, steer }));
      }
    };

    const onRelative = (event: DeviceOrientationEvent) =>
      handleOrientation(event, false);
    const onAbsolute = (event: Event) =>
      handleOrientation(event as DeviceOrientationEvent, true);

    const recalibrateOnRotate = () => {
      gyroNeutralRef.current = null;
      gyroSmoothRef.current = 0;
      rateBeta = 0;
      rateGamma = 0;
    };

    window.addEventListener("devicemotion", onMotion, true);
    window.addEventListener("deviceorientation", onRelative, true);
    window.addEventListener("deviceorientationabsolute", onAbsolute, true);
    window.addEventListener("orientationchange", recalibrateOnRotate);
    screen.orientation?.addEventListener?.("change", recalibrateOnRotate);
    timeout = window.setTimeout(() => {
      if (!disposed && !seen) {
        setGyroStatus("unsupported");
        setGyroEnabled(false);
      }
    }, 1800);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      window.removeEventListener("devicemotion", onMotion, true);
      window.removeEventListener("deviceorientation", onRelative, true);
      window.removeEventListener("deviceorientationabsolute", onAbsolute, true);
      window.removeEventListener("orientationchange", recalibrateOnRotate);
      screen.orientation?.removeEventListener?.("change", recalibrateOnRotate);
    };
  }, [gyroEnabled]);

  async function enableGyro(): Promise<void> {
    setGyroStatus("idle");
    const isIOS =
      /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIOS && !window.isSecureContext) {
      setGyroStatus("insecure");
      return;
    }
    try {
      const orientationEvent = window.DeviceOrientationEvent as
        | (typeof DeviceOrientationEvent & {
            requestPermission?: () => Promise<"granted" | "denied">;
          })
        | undefined;
      if (typeof orientationEvent?.requestPermission === "function") {
        const permission = await orientationEvent.requestPermission();
        if (permission !== "granted") {
          setGyroStatus("denied");
          return;
        }
      }
      gyroNeutralRef.current = null;
      gyroSmoothRef.current = 0;
      setGyroCalibrated(false);
      readyRef.current = false;
      setReady(false);
      setGyroEnabled(true);
    } catch {
      setGyroStatus("error");
    }
  }

  function calibrateGyro(): void {
    if (gyroRawRef.current === null) return;
    playUiConfirm();
    gyroNeutralRef.current = gyroRawRef.current;
    gyroSmoothRef.current = 0;
    setGyroCalibrated(true);
    inputRef.current = { ...inputRef.current, steer: 0 };
    notifyInputRef.current();
    setInput((current) => ({ ...current, steer: 0 }));
  }

  const gyroReady = !gyroEnabled || gyroCalibrated;
  const selectedSixCar: RaceCarId =
    sixCarId ??
    (sixSeat !== null
      ? (SIX_RACE_CAR_IDS[sixSeat] ?? SIX_RACE_CAR_IDS[0])
      : SIX_RACE_CAR_IDS[0]);
  const selectedSixCarSpec = resolveRaceCar(selectedSixCar);

  function openCarPicker(): void {
    previousCarRef.current = selectedSixCar;
    markNotReady();
    playUiClick();
    setCarPickerOpen(true);
  }

  function closeCarPicker(confirm: boolean): void {
    if (!confirm && previousCarRef.current) {
      setSixCarId(previousCarRef.current);
    }
    previousCarRef.current = null;
    setCarPickerOpen(false);
    if (confirm) markNotReady();
  }

  function markReady(): void {
    if (!gyroReady) return;
    if (
      gyroEnabled &&
      gyroRawRef.current !== null &&
      gyroNeutralRef.current === null
    ) {
      gyroNeutralRef.current = gyroRawRef.current;
      setGyroCalibrated(true);
    }
    readyRef.current = true;
    setReady(true);
  }

  function markNotReady(): void {
    readyRef.current = false;
    setReady(false);
  }

  useEffect(() => {
    if (sixMode || phase !== "ready" || localMode) return;
    const payload = {
      t: "race-controller-status",
      ready: readyRef.current,
      gyro: gyroEnabled,
      gyroReady,
    };
    sendRelay(payload);
    // Repeat the readiness heartbeat so a desktop that joins late still sees
    // the phone's calibrated/ready state.
    const timer = window.setInterval(() => sendRelay(payload), 2000);
    return () => window.clearInterval(timer);
  }, [gyroEnabled, gyroReady, localMode, phase, ready, sendRelay, sixMode]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      const room = (params.get("room") ?? "").toUpperCase();
      const six = params.get("six") === "1";
      setCode(room);
      setSixMode(six);
      const playerNumber = Number(params.get("player"));
      setPlayer(
        !six && Number.isInteger(playerNumber) && playerNumber >= 1 && playerNumber <= 6
          ? playerNumber
          : 1,
      );
      setLocalMode(!six && params.get("local") === "1");
      if (six && room) {
        const key = `sentio-six-client-${room}`;
        let clientId: string | null = null;
        try {
          clientId = window.localStorage.getItem(key);
          if (!clientId) {
            clientId =
              window.crypto?.randomUUID?.() ??
              `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            window.localStorage.setItem(key, clientId);
          }
        } catch {
          clientId =
            window.crypto?.randomUUID?.() ??
            `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }
        sixClientIdRef.current = clientId;
      }
      setSecureContext(window.isSecureContext);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!code || joinAttempted.current || localMode || sixMode) return;
    if (phase !== "idle") return;
    joinAttempted.current = true;
    joinRoom(code, `Wheel ${player}`);
  }, [code, joinRoom, phase, player, localMode, sixMode]);

  useEffect(() => {
    if (sixMode || phase !== "ready" || localMode) return;
    let lastSentAt = 0;
    let lastSent: WheelInput = {
      steer: 0,
      throttle: 0,
      brake: false,
      boost: false,
    };
    let flushTimer: number | null = null;

    const transmit = () => {
      const cur = inputRef.current;
      lastSentAt = performance.now();
      lastSent = { ...cur };
      sendRelay({
        t: "race-input",
        seq: ++inputSeqRef.current,
        steer: cur.steer,
        throttle: cur.throttle,
        brake: cur.brake,
        boost: cur.boost,
      });
    };

    const scheduleEmit = () => {
      const now = performance.now();
      const cur = inputRef.current;
      const discreteChanged =
        cur.throttle !== lastSent.throttle ||
        cur.brake !== lastSent.brake ||
        cur.boost !== lastSent.boost;
      const steerDelta = Math.abs(cur.steer - lastSent.steer);
      const elapsed = now - lastSentAt;

      if (discreteChanged || (steerDelta >= 0.002 && elapsed >= 8)) {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        transmit();
        return;
      }

      if (steerDelta > 0.001 && flushTimer === null) {
        flushTimer = window.setTimeout(() => {
          flushTimer = null;
          transmit();
        }, Math.max(1, 8 - elapsed));
      }
    };

    notifyInputRef.current = scheduleEmit;
    transmit();
    const heartbeat = window.setInterval(() => {
      if (performance.now() - lastSentAt >= 160) {
        transmit();
      }
    }, 160);

    return () => {
      notifyInputRef.current = () => {};
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      window.clearInterval(heartbeat);
    };
  }, [phase, sendRelay, localMode, sixMode]);

  useEffect(() => {
    if (sixMode || !localMode || !code) return;
    let cancelled = false;
    let timer = 0;
    let inFlight = false;
    let dirty = false;

    const send = async () => {
      if (inFlight || cancelled) {
        dirty = true;
        return;
      }
      inFlight = true;
      dirty = false;
      window.clearTimeout(timer);
      try {
        const response = await fetch("/api/race-relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: code,
            role: "phone",
            input: inputRef.current,
            status: {
              ready: readyRef.current,
              gyro: gyroEnabled,
              gyroReady,
            },
          }),
          cache: "no-store",
        });
        if (!response.ok) throw new Error("relay unavailable");
        const data = (await response.json()) as { hostConnected?: boolean };
        if (!cancelled) {
          setLocalHostConnected(Boolean(data.hostConnected));
          setLocalError(null);
        }
      } catch {
        if (!cancelled) {
          setLocalHostConnected(false);
          setLocalError("Could not reach the race host. Keep this page open.");
        }
      } finally {
        inFlight = false;
      }
      if (!cancelled) {
        if (dirty) {
          void send();
        } else {
          timer = window.setTimeout(send, 120);
        }
      }
    };

    notifyInputRef.current = () => {
      void send();
    };
    void send();
    return () => {
      cancelled = true;
      notifyInputRef.current = () => {};
      window.clearTimeout(timer);
    };
  }, [sixMode, localMode, code, localRetry, ready, gyroEnabled, gyroReady]);

  // Six-player rooms: one shared code, and the relay assigns the phone a seat.
  useEffect(() => {
    if (!sixMode || !code) return;
    let cancelled = false;
    let timer = 0;
    sixSeatRef.current = null;
    sixConnectedRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      setSixSeat(null);
      setSixConnected(false);
      setSixError(null);
    });

    const register = async () => {
      try {
        const response = await fetch("/api/race-six-relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: code,
            role: "phone",
            action: "register",
            clientId: sixClientIdRef.current,
          }),
          cache: "no-store",
        });
        const data = (await response.json()) as {
          seat?: number;
          error?: string;
          hostConnected?: boolean;
        };
        if (!response.ok || !Number.isInteger(data.seat)) {
          if (!cancelled) {
            setSixError(data.error ?? "Could not join the six-player room.");
            timer = window.setTimeout(register, 1500);
          }
          return;
        }
        if (cancelled) return;
        // The reset above is deferred one frame; cancel it if registration
        // finished first, otherwise it would wipe the assigned seat.
        window.cancelAnimationFrame(frame);
        const seat = Number(data.seat);
        sixSeatRef.current = seat;
        setSixSeat(seat);
        setPlayer(seat + 1);
        sixConnectedRef.current = true;
        setSixConnected(true);
        const host = data.hostConnected === true;
        sixHostRef.current = host;
        setSixHostConnected(host);
        setSixError(null);
      } catch {
        if (!cancelled) {
          setSixError("Could not join the six-player room.");
          timer = window.setTimeout(register, 1500);
        }
      }
    };

    void register();
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [sixMode, code]);

  useEffect(() => {
    if (!sixMode || sixSeat === null || !code) return;
    let cancelled = false;
    const send = async () => {
      try {
        const response = await fetch("/api/race-six-relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: code,
            role: "phone",
            seat: sixSeat,
            clientId: sixClientIdRef.current,
            status: {
              ready: readyRef.current,
              gyro: gyroEnabled,
              gyroReady,
              carId: selectedSixCar,
            },
          }),
          cache: "no-store",
        });
        const data = (await response.json()) as { hostConnected?: boolean };
        if (!cancelled && response.ok) {
          const host = data.hostConnected === true;
          if (host !== sixHostRef.current) {
            sixHostRef.current = host;
            setSixHostConnected(host);
          }
          setSixError(null);
        }
      } catch {
        // The input heartbeat retries and surfaces the error.
      }
    };
    void send();
    return () => {
      cancelled = true;
    };
  }, [
    sixMode,
    sixSeat,
    code,
    ready,
    gyroEnabled,
    gyroReady,
    selectedSixCar,
  ]);

  useEffect(() => {
    if (!sixMode || sixSeat === null || !code) return;
    let cancelled = false;
    let timer = 0;
    let inFlight = false;
    let dirty = false;
    const transmit = async () => {
      if (inFlight || cancelled) {
        dirty = true;
        return;
      }
      inFlight = true;
      dirty = false;
      window.clearTimeout(timer);
      try {
        const response = await fetch("/api/race-six-relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: code,
            role: "phone",
            seat: sixSeat,
            clientId: sixClientIdRef.current,
            input: inputRef.current,
          }),
          cache: "no-store",
        });
        if (!response.ok) throw new Error("relay unavailable");
        const data = (await response.json()) as { hostConnected?: boolean };
        if (!cancelled) {
          if (!sixConnectedRef.current) {
            sixConnectedRef.current = true;
            setSixConnected(true);
          }
          const host = data.hostConnected === true;
          if (host !== sixHostRef.current) {
            sixHostRef.current = host;
            setSixHostConnected(host);
          }
          setSixError(null);
        }
      } catch {
        if (!cancelled) {
          sixConnectedRef.current = false;
          setSixConnected(false);
          setSixError("Lost the six-player host. Keep this page open.");
        }
      } finally {
        inFlight = false;
      }
      if (!cancelled) {
        if (dirty) {
          void transmit();
        } else {
          timer = window.setTimeout(transmit, 100);
        }
      }
    };
    notifyInputRef.current = () => {
      void transmit();
    };
    void transmit();
    return () => {
      cancelled = true;
      notifyInputRef.current = () => {};
      window.clearTimeout(timer);
    };
  }, [sixMode, sixSeat, code]);

  function retryJoin(): void {
    if (!code) return;
    if (localMode) {
      setLocalRetry((value) => value + 1);
      return;
    }
    joinAttempted.current = true;
    joinRoom(code, `Wheel ${player}`);
  }

  function onWheelDown(event: React.PointerEvent<HTMLDivElement>): void {
    if (gyroEnabled) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic/withdrawn pointers may not support capture.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startSteer: inputRef.current.steer,
    };
    setDragging(true);
  }

  function onWheelMove(event: React.PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = wheelRef.current?.getBoundingClientRect();
    const span = Math.max(120, (rect?.width ?? 280) * 0.34);
    const steer = clamp(
      drag.startSteer + (event.clientX - drag.startX) / span,
      -1,
      1,
    );
    updateInput({ steer });
  }

  function endWheel(event: React.PointerEvent<HTMLDivElement>): void {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    updateInput({ steer: 0 });
  }

  function holdPedal(
    event: React.PointerEvent<HTMLButtonElement>,
    kind: "throttle" | "brake" | "boost",
  ): void {
    playUiClick();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic/withdrawn pointers may not support capture.
    }
    updateInput(
      kind === "throttle"
        ? { throttle: 1 }
        : kind === "brake"
          ? { brake: true }
          : { boost: true },
    );
  }

  function releasePedal(
    event: React.PointerEvent<HTMLButtonElement>,
    kind: "throttle" | "brake" | "boost",
  ): void {
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer already released.
    }
    updateInput(
      kind === "throttle"
        ? { throttle: 0 }
        : kind === "brake"
          ? { brake: false }
          : { boost: false },
    );
  }

  const connected = sixMode
    ? sixConnected
    : localMode
      ? localHostConnected
      : phase === "ready";
  const prevConnectedRef = useRef(false);
  useEffect(() => {
    if (connected && !prevConnectedRef.current) {
      playConnectSound();
    }
    prevConnectedRef.current = connected;
  }, [connected]);
  const status = sixMode
    ? sixError
      ? sixError
      : !code
        ? "Missing room code. Scan the shared QR again."
        : sixSeat === null
          ? "Joining the six-player room…"
          : sixHostConnected
            ? `Connected — Player ${sixSeat + 1}. Hold GAS, steer, tap R2 for nitro.`
            : "Seat assigned — waiting for the host…"
    : localMode
      ? localError
        ? localError
        : connected
          ? "Connected — hold GAS, steer, tap R2 for nitro."
          : code
            ? "Connecting to the race host…"
            : "Missing room code. Scan the QR code again."
      : phase === "error"
        ? error ?? "Could not reach the race host."
        : connected
          ? "Connected — hold GAS, steer, tap R2 for nitro."
          : code
            ? "Connecting to the race…"
            : "Missing room code. Scan the QR code again.";

  return (
    <main className="fixed inset-0 flex touch-none select-none flex-col overflow-hidden bg-[#05070f] text-white [padding:env(safe-area-inset-top)_env(safe-area-inset-right)_env(safe-area-inset-bottom)_env(safe-area-inset-left)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(34,211,238,0.14),transparent_45%),radial-gradient(circle_at_50%_100%,rgba(244,63,94,0.16),transparent_45%)]" />

      <header className="relative z-10 flex items-start justify-between gap-3 px-5 pt-5">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-300/70">
            Sentio Race Wheel
          </div>
          <div className="mt-1 text-2xl font-black tracking-tight">
            Player {player}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-right font-mono text-[10px] uppercase tracking-[0.2em]">
          <div className="flex items-center gap-2">
            <SoundToggleButton variant="outline" size="icon" className="h-7 w-7 border-white/20 bg-white/5" />
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                connected
                  ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                  : "border-amber-400/40 bg-amber-400/10 text-amber-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? "bg-emerald-400" : "animate-pulse bg-amber-400"
                }`}
              />
              {connected ? "Connected" : "Waiting"}
            </div>
          </div>
          <div className="text-white/45">Room {code || "—"}</div>
        </div>
      </header>

      <div className="absolute inset-x-4 top-[5.4rem] z-20 mx-auto max-w-sm rounded-2xl border border-cyan-400/25 bg-black/65 p-3 text-center backdrop-blur-md">
        {gyroEnabled ? (
          <>
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-200">
              <span>Tilt steering active</span>
              <span className="text-emerald-300">Gyro</span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-white/55">
              Hold the phone sideways and tilt it left/right. Keep it level, then
              calibrate.
            </p>
            <div className="relative mt-2 h-2 rounded-full bg-white/10">
              <div
                className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.8)]"
                style={{ left: `${50 + input.steer * 45}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center gap-2 px-1">
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.16em] text-white/50">
                Sens
              </span>
              <input
                type="range"
                min={GYRO_SENSITIVITY_MIN}
                max={GYRO_SENSITIVITY_MAX}
                step={0.1}
                value={gyroSensitivity}
                onChange={(event) => {
                  const next = setGyroSensitivity(Number(event.target.value));
                  setGyroSensitivityState(next);
                }}
                aria-label="Gyro steering sensitivity"
                className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
              />
              <span className="w-9 text-right font-mono text-[10px] font-bold tabular-nums text-cyan-200">
                {gyroSensitivity.toFixed(1)}×
              </span>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              <button
                type="button"
                onClick={calibrateGyro}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/75"
              >
                Calibrate
              </button>
              <button
                type="button"
                onClick={() => setGyroInvert((value) => !value)}
                className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${
                  gyroInvert
                    ? "border-amber-300/60 bg-amber-300/15 text-amber-200"
                    : "border-white/15 bg-white/5 text-white/75"
                }`}
              >
                Invert
              </button>
              <button
                type="button"
                onClick={() =>
                  setGyroAxis((value) =>
                    value === "auto"
                      ? "gamma"
                      : value === "gamma"
                        ? "beta"
                        : "auto",
                  )
                }
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/75"
              >
                Axis {gyroAxis === "auto" ? "Auto" : gyroAxis === "beta" ? "β" : "γ"}
              </button>
              <button
                type="button"
                onClick={() => setGyroEnabled(false)}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/75"
              >
                Wheel
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void enableGyro()}
              className="w-full rounded-xl border border-cyan-300/40 bg-cyan-400/15 px-4 py-2 text-sm font-bold text-cyan-100"
            >
              Use tilt / gyro steering
            </button>
            <p className="mt-1.5 text-[10px] leading-snug text-white/45">
              Turn the phone sideways. Steering uses the motion sensor; GAS and
              BRAKE stay on screen.
            </p>
            {!secureContext && (
              <p className="mt-1 text-[10px] text-amber-200">
                iPhone motion usually requires HTTPS. This page is on HTTP — use
                the wheel or the HTTPS deployment.
              </p>
            )}
            {gyroStatus === "denied" && (
              <p className="mt-1 text-[10px] text-rose-300">
                Motion permission denied. Allow motion or use the wheel.
              </p>
            )}
            {gyroStatus === "unsupported" && (
              <p className="mt-1 text-[10px] text-amber-200">
                No motion sensor detected. Use the wheel.
              </p>
            )}
            {gyroStatus === "insecure" && (
              <p className="mt-1 text-[10px] text-amber-200">
                iPhone motion requires HTTPS. Open the HTTPS deployment or use
                the wheel.
              </p>
            )}
            {gyroStatus === "error" && (
              <p className="mt-1 text-[10px] text-rose-300">
                Motion sensor unavailable. Use the wheel.
              </p>
            )}
          </>
        )}

        {sixMode && sixSeat !== null && (
          <div className="mt-2 border-t border-white/10 pt-2">
            <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.16em]">
              <span className="text-white/40">Your car</span>
              <button
                type="button"
                onClick={openCarPicker}
                className="text-emerald-300 transition hover:text-emerald-200"
              >
                Change in 3D →
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] p-2">
              <span
                className="h-6 w-9 shrink-0 rounded border border-white/15"
                style={{
                  background: `linear-gradient(135deg, ${selectedSixCarSpec.swatch[0]}, ${selectedSixCarSpec.swatch[1]})`,
                }}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11px] font-bold text-white/90">
                  {selectedSixCarSpec.name}
                </div>
                <div className="mt-1 grid grid-cols-3 gap-1.5">
                  {[
                    ["SPD", selectedSixCarSpec.stats.speed],
                    ["ACC", selectedSixCarSpec.stats.accel],
                    ["GRP", selectedSixCarSpec.stats.grip],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div className="flex justify-between font-mono text-[7px] uppercase text-white/35">
                        <span>{label}</span>
                        <span>{value}</span>
                      </div>
                      <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${(Number(value) / 5) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={openCarPicker}
                className="shrink-0 rounded-full border border-emerald-300/35 bg-emerald-400/15 px-2 py-1 font-mono text-[8px] font-bold uppercase tracking-[0.12em] text-emerald-200"
              >
                3D
              </button>
            </div>
          </div>
        )}

        <div className="mt-2 flex items-center justify-center gap-2 border-t border-white/10 pt-2">
          <button
            type="button"
            onClick={ready ? markNotReady : markReady}
            disabled={!ready && !gyroReady}
            className={`rounded-full border px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              ready
                ? "border-emerald-300/60 bg-emerald-400/20 text-emerald-200"
                : gyroReady
                  ? "border-cyan-300/40 bg-cyan-400/15 text-cyan-100"
                  : "border-white/10 bg-white/5 text-white/35"
            }`}
          >
            {ready
              ? "✓ Ready — tap to undo"
              : gyroReady
                ? "Ready for race"
                : "Calibrate gyro first"}
          </button>
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
            {gyroEnabled
              ? gyroCalibrated
                ? "Gyro ready"
                : "Calibrating"
              : "Wheel mode"}
          </span>
        </div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-4">
        <div
          ref={wheelRef}
          role="slider"
          aria-label="Steering wheel"
          aria-valuemin={-1}
          aria-valuemax={1}
          aria-valuenow={Number(input.steer.toFixed(2))}
          tabIndex={0}
          onPointerDown={onWheelDown}
          onPointerMove={onWheelMove}
          onPointerUp={endWheel}
          onPointerCancel={endWheel}
          className="relative flex h-[clamp(15rem,52vh,24rem)] w-[clamp(15rem,52vh,24rem)] items-center justify-center rounded-full border border-white/15 bg-[radial-gradient(circle_at_35%_25%,#27272a,#09090b_65%)] shadow-[inset_0_0_40px_rgba(0,0,0,0.9),0_30px_80px_rgba(0,0,0,0.55)]"
          style={{ touchAction: "none" }}
        >
          <div className="absolute inset-4 rounded-full border border-white/10" />
          {Array.from({ length: 24 }).map((_, index) => (
            <span
              key={index}
              className="absolute left-1/2 top-1/2 h-1.5 w-2.5 rounded-full bg-white/20"
              style={{
                transform: `rotate(${index * 15}deg) translateY(calc(clamp(15rem, 52vh, 24rem) / -2 + 0.9rem))`,
              }}
            />
          ))}
          <div
            className={`relative flex h-[86%] w-[86%] items-center justify-center rounded-full border transition-transform ${
              dragging || gyroEnabled ? "duration-0" : "duration-200"
            } ${
              connected
                ? "border-cyan-300/30 shadow-[0_0_50px_rgba(34,211,238,0.16)]"
                : "border-white/10"
            }`}
            style={{
              transform: `rotate(${input.steer * 125}deg)`,
              background:
                "radial-gradient(circle at 50% 42%, #18181b 0%, #09090b 62%, #030305 100%)",
            }}
          >
            <div className="absolute top-[8%] h-[26%] w-[14%] rounded-full bg-cyan-300/80 shadow-[0_0_24px_rgba(34,211,238,0.65)]" />
            <div className="absolute left-[10%] top-1/2 h-[18%] w-[26%] -translate-y-1/2 rounded-full bg-white/10" />
            <div className="absolute right-[10%] top-1/2 h-[18%] w-[26%] -translate-y-1/2 rounded-full bg-white/10" />
            <div className="flex h-[32%] w-[32%] items-center justify-center rounded-full border border-white/15 bg-black/60">
              <span
                className="font-mono text-lg font-bold text-white/70"
                style={{ transform: `rotate(${-input.steer * 125}deg)` }}
              >
                {input.steer > 0.05 ? "R" : input.steer < -0.05 ? "L" : "·"}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-4 max-w-[19rem] text-center text-[11px] leading-relaxed text-white/45">
          {gyroEnabled
            ? "Tilt the sideways phone to steer. Calibrate while level; use Invert or Axis if the response feels wrong."
            : "Drag left/right on the wheel to steer. Hold GAS with your other thumb. Release and it centers itself."}
        </p>
      </div>

      <div className="relative z-10 grid grid-cols-[1fr_0.82fr_1.25fr] gap-2.5 px-5 pb-6 pt-2">
        <button
          type="button"
          aria-label="Brake"
          onPointerDown={(event) => holdPedal(event, "brake")}
          onPointerUp={(event) => releasePedal(event, "brake")}
          onPointerCancel={(event) => releasePedal(event, "brake")}
          onLostPointerCapture={() => updateInput({ brake: false })}
          className={`h-24 rounded-2xl border text-sm font-black uppercase tracking-[0.22em] transition active:scale-[0.98] ${
            input.brake
              ? "border-rose-300 bg-rose-500/80 text-white shadow-[0_0_40px_rgba(244,63,94,0.55)]"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          Brake
        </button>
        <button
          type="button"
          aria-label="Nitrogen boost"
          onPointerDown={(event) => holdPedal(event, "boost")}
          onPointerUp={(event) => releasePedal(event, "boost")}
          onPointerCancel={(event) => releasePedal(event, "boost")}
          onLostPointerCapture={() => updateInput({ boost: false })}
          className={`flex h-24 flex-col items-center justify-center gap-1 rounded-2xl border transition active:scale-[0.98] ${
            input.boost
              ? "border-sky-200 bg-[#0b8ce8] text-white shadow-[0_0_46px_rgba(56,189,248,0.7)]"
              : "border-sky-300/35 bg-[#0070d1]/15 text-sky-100"
          }`}
        >
          <span className="grid h-8 w-8 place-items-center rounded-full border border-white/35 bg-[#0070d1] font-mono text-[9px] font-black text-white">
            R2
          </span>
          <span className="font-mono text-[9px] font-black uppercase tracking-[0.18em]">
            Nitro
          </span>
        </button>
        <button
          type="button"
          aria-label="Accelerate"
          onPointerDown={(event) => holdPedal(event, "throttle")}
          onPointerUp={(event) => releasePedal(event, "throttle")}
          onPointerCancel={(event) => releasePedal(event, "throttle")}
          onLostPointerCapture={() => updateInput({ throttle: 0 })}
          className={`h-24 rounded-2xl border text-base font-black uppercase tracking-[0.25em] transition active:scale-[0.98] ${
            input.throttle > 0
              ? "border-cyan-200 bg-cyan-400/90 text-[#041016] shadow-[0_0_50px_rgba(34,211,238,0.65)]"
              : "border-cyan-300/35 bg-cyan-400/10 text-cyan-100"
          }`}
        >
          Gas
        </button>
      </div>

      <div className="relative z-10 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
        {status}
      </div>

      {phase === "error" && (
        <button
          type="button"
          onClick={retryJoin}
          className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/20 bg-white/10 px-5 py-2 text-xs font-semibold text-white"
        >
          Retry connection
        </button>
      )}

      {carPickerOpen && sixMode && (
        <div className="fixed inset-0 z-[160]">
          <CarShowroom3D
            carW={selectedSixCar}
            carB={selectedSixCar}
            onCarWChange={(carId) => setSixCarId(carId)}
            onCarBChange={() => {}}
            onContinue={() => closeCarPicker(true)}
            onExit={() => closeCarPicker(false)}
            onCancel={() => closeCarPicker(false)}
            pickerMode
            pickerLabel={`Choose your car · P${sixSeat !== null ? sixSeat + 1 : 1}`}
          />
        </div>
      )}
    </main>
  );
}
