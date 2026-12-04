"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { makeRaceRoomCode } from "@/lib/raceRoomCode";
import {
  DEFAULT_RACE_TRACK,
  isRaceTrackId,
  type RaceControl,
  type RaceTrackId,
} from "@/lib/racing";
import {
  DEFAULT_RACE_ENV,
  isRaceEnvId,
  type RaceEnvId,
} from "@/lib/racingEnvironments";
import {
  parseSixRaceSnapshot,
  type SixRaceSnapshot,
} from "@/lib/sixRace";
import type { RaceCarId } from "@/lib/racingCars";

export type SixOnlineSeat = {
  seat: number;
  name: string;
  kind: "phone" | "browser";
  connected: boolean;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
  carId?: string;
  input?: {
    steer: number;
    throttle: number;
    brake: boolean;
    boost: boolean;
  };
  inputAt?: number;
};

export type SixOnlineConfig = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
};

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `six-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

export function useSixOnlineRoom({
  enabled,
  role,
  joinCode,
  playerName,
  carId,
  ready,
  gyro = false,
  gyroReady = false,
  config,
  onInput,
}: {
  enabled: boolean;
  role: "host" | "guest";
  joinCode: string | null;
  playerName: string;
  carId: RaceCarId;
  ready: boolean;
  gyro?: boolean;
  gyroReady?: boolean;
  config: SixOnlineConfig;
  onInput?: (seat: number, payload: Record<string, unknown>) => void;
}) {
  const clientIdRef = useRef<string>(makeClientId());
  const [code, setCode] = useState<string | null>(null);
  const [seat, setSeat] = useState<number | null>(null);
  const [seats, setSeats] = useState<SixOnlineSeat[]>([]);
  const [started, setStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [hostConnected, setHostConnected] = useState(false);
  const [roomConfig, setRoomConfig] = useState<SixOnlineConfig>(config);
  const [snapshot, setSnapshot] = useState<SixRaceSnapshot | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastPingUiAtRef = useRef(0);
  const smoothPingRef = useRef<number | null>(null);

  const onInputRef = useRef(onInput);
  const lastInputAtRef = useRef(new Map<number, number>());
  const latestSnapshotRef = useRef<SixRaceSnapshot | null>(null);
  const latestGuestInputRef = useRef<RaceControl | null>(null);
  const playerNameRef = useRef(playerName);
  const carIdRef = useRef(carId);
  const readyRef = useRef(ready);
  const gyroRef = useRef(gyro);
  const gyroReadyRef = useRef(gyroReady);
  const configRef = useRef(config);
  const seatRef = useRef<number | null>(null);
  const codeRef = useRef<string | null>(null);

  useEffect(() => {
    onInputRef.current = onInput;
  }, [onInput]);
  useEffect(() => {
    playerNameRef.current = playerName;
  }, [playerName]);
  useEffect(() => {
    carIdRef.current = carId;
  }, [carId]);
  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);
  useEffect(() => {
    gyroRef.current = gyro;
  }, [gyro]);
  useEffect(() => {
    gyroReadyRef.current = gyroReady;
  }, [gyroReady]);
  useEffect(() => {
    configRef.current = config;
    if (role === "host") setRoomConfig(config);
  }, [config, role]);
  useEffect(() => {
    seatRef.current = seat;
  }, [seat]);
  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const applyServerState = useCallback(
    (data: Record<string, unknown>) => {
      if (typeof data.hostConnected === "boolean") {
        setHostConnected(data.hostConnected);
      }
      if (typeof data.started === "boolean") {
        setStarted(data.started);
      }
      if (typeof data.raceKey === "number" && Number.isFinite(data.raceKey)) {
        setRaceKey(data.raceKey);
      }
      if (data.config && typeof data.config === "object") {
        const cfg = data.config as Record<string, unknown>;
        setRoomConfig({
          trackId: isRaceTrackId(cfg.trackId) ? cfg.trackId : DEFAULT_RACE_TRACK,
          envId: isRaceEnvId(cfg.envId) ? cfg.envId : DEFAULT_RACE_ENV,
          targetLaps:
            typeof cfg.targetLaps === "number" && Number.isFinite(cfg.targetLaps)
              ? cfg.targetLaps
              : 10,
        });
      }
      if (Array.isArray(data.seats)) {
        const active = (data.seats as SixOnlineSeat[]).filter(
          (entry) => entry && Number.isInteger(entry.seat),
        );
        if (role === "host") {
          for (const entry of active) {
            if (entry.seat === 0 || !entry.input || !entry.inputAt) continue;
            const prev = lastInputAtRef.current.get(entry.seat) ?? 0;
            if (entry.inputAt > prev) {
              lastInputAtRef.current.set(entry.seat, entry.inputAt);
              onInputRef.current?.(entry.seat, {
                t: "race-input",
                steer: entry.input.steer,
                throttle: entry.input.throttle,
                brake: entry.input.brake,
                boost: entry.input.boost,
              });
            }
          }
        }
        setSeats((prev) => {
          const prevSig = prev
            .map(
              (s) =>
                `${s.seat}:${s.name}:${s.ready}:${s.gyro}:${s.gyroReady}:${s.carId ?? ""}:${s.kind}`,
            )
            .join("|");
          const nextSig = active
            .map(
              (s) =>
                `${s.seat}:${s.name}:${s.ready}:${s.gyro}:${s.gyroReady}:${s.carId ?? ""}:${s.kind}`,
            )
            .join("|");
          return prevSig === nextSig ? prev : active;
        });
      }
      if (role === "guest" && data.snapshot) {
        const parsed = parseSixRaceSnapshot(data.snapshot);
        if (parsed) setSnapshot(parsed);
      }
    },
    [role],
  );

  // Initialize room code (host generates, guest uses joinCode)
  useEffect(() => {
    if (!enabled) {
      lastInputAtRef.current.clear();
      latestSnapshotRef.current = null;
      latestGuestInputRef.current = null;
      const frame = window.requestAnimationFrame(() => {
        setCode(null);
        setSeat(null);
        setSeats([]);
        setStarted(false);
        setSnapshot(null);
        setPingMs(null);
        smoothPingRef.current = null;
        setError(null);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const frame = window.requestAnimationFrame(() => {
      setError(null);
      if (role === "host") {
        setSeat(0);
        setHostConnected(true);
        setCode((current) => current ?? makeRaceRoomCode());
      } else if (joinCode) {
        setCode(joinCode.trim().toUpperCase());
      } else {
        setCode(null);
        setSeat(null);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [enabled, role, joinCode]);

  // Polling / sync loop
  useEffect(() => {
    if (!enabled || !code) return;
    let cancelled = false;
    let timer = 0;

    const recordPing = (startedAt: number) => {
      const rtt = Math.max(1, Math.round(performance.now() - startedAt));
      const smoothed =
        smoothPingRef.current === null
          ? rtt
          : Math.round(smoothPingRef.current * 0.72 + rtt * 0.28);
      smoothPingRef.current = smoothed;
      const now = performance.now();
      if (now - lastPingUiAtRef.current > 400) {
        lastPingUiAtRef.current = now;
        setPingMs(smoothed);
      }
    };

    const tick = async () => {
      try {
        if (role === "host") {
          const t0 = performance.now();
          const snapToSend = latestSnapshotRef.current;
          const res = await fetch("/api/race-six-relay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              room: code,
              role: "host",
              mode: "online",
              config: configRef.current,
              hostSeat: {
                clientId: clientIdRef.current,
                name: playerNameRef.current,
                carId: carIdRef.current,
                ready: readyRef.current,
                gyro: gyroRef.current,
                gyroReady: gyroReadyRef.current,
              },
              ...(snapToSend ? { snapshot: snapToSend } : {}),
            }),
          });
          if (!res.ok) throw new Error("Could not sync online room.");
          const data = (await res.json()) as Record<string, unknown>;
          if (cancelled) return;
          recordPing(t0);
          setError(null);
          applyServerState(data);
        } else {
          // Guest: register first if no seat yet, otherwise send status/input & pull snapshot
          if (seatRef.current === null) {
            const res = await fetch("/api/race-six-relay", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                room: code,
                role: "guest",
                kind: "browser",
                action: "register",
                clientId: clientIdRef.current,
                name: playerNameRef.current,
                carId: carIdRef.current,
              }),
            });
            const data = (await res.json()) as Record<string, unknown>;
            if (cancelled) return;
            if (!res.ok) {
              setError(
                typeof data.error === "string"
                  ? data.error
                  : "Could not join that 6-player room.",
              );
              timer = window.setTimeout(tick, 1200);
              return;
            }
            if (typeof data.seat === "number") {
              seatRef.current = data.seat;
              setSeat(data.seat);
            }
            setError(null);
            applyServerState(data);
          } else {
            const t0 = performance.now();
            const pendingInput = latestGuestInputRef.current;
            const res = await fetch("/api/race-six-relay", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                room: code,
                role: "guest",
                kind: "browser",
                clientId: clientIdRef.current,
                seat: seatRef.current,
                status: {
                  ready: readyRef.current,
                  gyro: gyroRef.current,
                  gyroReady: gyroReadyRef.current,
                  carId: carIdRef.current,
                  name: playerNameRef.current,
                },
                ...(pendingInput
                  ? {
                      input: {
                        steer: pendingInput.steer,
                        throttle: pendingInput.throttle,
                        brake: pendingInput.brake,
                        boost: pendingInput.boost === true,
                      },
                    }
                  : {}),
              }),
            });
            const data = (await res.json()) as Record<string, unknown>;
            if (cancelled) return;
            if (!res.ok) {
              if (res.status === 409) {
                seatRef.current = null;
                setSeat(null);
              }
              setError(
                typeof data.error === "string"
                  ? data.error
                  : "Connection to the 6-player room was lost.",
              );
            } else {
              recordPing(t0);
              setError(null);
              applyServerState(data);
            }
          }
        }
      } catch {
        if (!cancelled) {
          setError("Could not reach the 6-player online relay.");
        }
      }

      if (!cancelled) {
        const interval = started ? 42 : 180;
        timer = window.setTimeout(tick, interval);
      }
    };

    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, code, role, started, applyServerState]);

  const sendHostAction = useCallback(
    async (action: "start" | "rematch" | "lobby" | "leave") => {
      if (role !== "host" || !codeRef.current) return;
      try {
        const res = await fetch("/api/race-six-relay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room: codeRef.current,
            role: "host",
            mode: "online",
            action,
            config: configRef.current,
            hostSeat: {
              clientId: clientIdRef.current,
              name: playerNameRef.current,
              carId: carIdRef.current,
              ready: readyRef.current,
              gyro: gyroRef.current,
              gyroReady: gyroReadyRef.current,
            },
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as Record<string, unknown>;
        applyServerState(data);
      } catch {
        // Handled by poll loop
      }
    },
    [role, applyServerState],
  );

  const sendSnapshot = useCallback((next: SixRaceSnapshot) => {
    latestSnapshotRef.current = next;
  }, []);

  const sendGuestInput = useCallback((control: RaceControl) => {
    latestGuestInputRef.current = control;
  }, []);

  const leave = useCallback(() => {
    const activeCode = codeRef.current;
    const activeSeat = seatRef.current;
    if (!activeCode) return;
    if (role === "host") {
      void sendHostAction("leave");
    } else if (activeSeat !== null) {
      void fetch("/api/race-six-relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room: activeCode,
          role: "guest",
          kind: "browser",
          action: "leave",
          clientId: clientIdRef.current,
          seat: activeSeat,
        }),
      }).catch(() => {});
    }
    seatRef.current = null;
    setSeat(null);
    setStarted(false);
    setSnapshot(null);
  }, [role, sendHostAction]);

  const reset = useCallback(() => {
    if (role === "host") {
      setCode(enabled ? makeRaceRoomCode() : null);
      setSeats([]);
      setStarted(false);
      setSnapshot(null);
      setError(null);
      lastInputAtRef.current.clear();
    }
  }, [enabled, role]);

  return {
    code,
    seat,
    seats,
    started,
    raceKey,
    hostConnected,
    roomConfig,
    snapshot,
    pingMs,
    error,
    startRace: () => void sendHostAction("start"),
    rematch: () => void sendHostAction("rematch"),
    returnToLobby: () => void sendHostAction("lobby"),
    sendSnapshot,
    sendGuestInput,
    leave,
    reset,
  };
}
