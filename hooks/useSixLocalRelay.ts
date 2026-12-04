"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { makeRaceRoomCode } from "@/lib/raceRoomCode";

export type SixRelaySeat = {
  seat: number;
  connected: boolean;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
  carId?: string;
  input: {
    steer: number;
    throttle: number;
    brake: boolean;
    boost: boolean;
  };
  inputAt: number;
};

/**
 * Host side of the single-code six-player relay. One room code carries all six
 * phones; the relay assigns each phone a seat and the host polls every seat's
 * input/status in one request.
 */
export function useSixLocalRelay({
  enabled,
  onInput,
  onStatus,
}: {
  enabled: boolean;
  onInput: (seat: number, payload: Record<string, unknown>) => void;
  onStatus: (seat: number, payload: Record<string, unknown>) => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [seats, setSeats] = useState<SixRelaySeat[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputHandlerRef = useRef(onInput);
  const statusHandlerRef = useRef(onStatus);
  const lastInputAtRef = useRef(new Map<number, number>());
  const lastStatusKeyRef = useRef("");

  useEffect(() => {
    inputHandlerRef.current = onInput;
    statusHandlerRef.current = onStatus;
  }, [onInput, onStatus]);

  useEffect(() => {
    if (!enabled) {
      lastInputAtRef.current.clear();
      lastStatusKeyRef.current = "";
    }
    const frame = window.requestAnimationFrame(() => {
      if (!enabled) {
        setSeats([]);
        setCode(null);
        setError(null);
        return;
      }
      setCode((current) => current ?? makeRaceRoomCode());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !code) return;
    let cancelled = false;
    let timer = 0;
    let eventSource: EventSource | null = null;
    let polling = false;

    const applyPayload = (data: { seats?: SixRelaySeat[] }) => {
      if (cancelled) return;
      const active = (data.seats ?? []).filter(
        (seat) => seat && Number.isInteger(seat.seat),
      );
      setError(null);

      for (const seat of active) {
        const previous = lastInputAtRef.current.get(seat.seat) ?? 0;
        if (seat.inputAt > previous) {
          lastInputAtRef.current.set(seat.seat, seat.inputAt);
          inputHandlerRef.current(seat.seat, {
            t: "race-input",
            steer: seat.input?.steer ?? 0,
            throttle: seat.input?.throttle ?? 0,
            brake: seat.input?.brake === true,
            boost: seat.input?.boost === true,
          });
        }
      }

      const signature = active
        .map(
          (seat) =>
            `${seat.seat}:${seat.ready}:${seat.gyro}:${seat.gyroReady}:${seat.carId ?? ""}`,
        )
        .join("|");
      if (signature !== lastStatusKeyRef.current) {
        lastStatusKeyRef.current = signature;
        for (const seat of active) {
          statusHandlerRef.current(seat.seat, {
            t: "race-controller-status",
            ready: seat.ready,
            gyro: seat.gyro,
            gyroReady: seat.gyroReady,
            carId: seat.carId,
          });
        }
      }

      setSeats((previous) => {
        const previousSignature = previous
          .map(
            (seat) =>
              `${seat.seat}:${seat.ready}:${seat.gyro}:${seat.gyroReady}:${seat.carId ?? ""}`,
          )
          .join("|");
        return previousSignature === signature ? previous : active;
      });
    };

    const poll = async () => {
      try {
        const response = await fetch(
          `/api/race-six-relay?room=${encodeURIComponent(code)}&role=host`,
          { cache: "no-store" },
        );
        if (!response.ok) throw new Error("relay unavailable");
        const data = (await response.json()) as { seats?: SixRelaySeat[] };
        applyPayload(data);
      } catch {
        if (!cancelled) {
          setError("Could not reach the six-player controller relay.");
          setSeats([]);
        }
      }
      if (!cancelled && polling) timer = window.setTimeout(poll, 16);
    };

    if (typeof EventSource !== "undefined") {
      eventSource = new EventSource(
        `/api/race-six-relay?room=${encodeURIComponent(code)}&role=host&stream=1`,
      );
      eventSource.onmessage = (event) => {
        try {
          applyPayload(JSON.parse(event.data));
        } catch {
          // Ignore malformed SSE frames.
        }
      };
      eventSource.onerror = () => {
        if (cancelled) return;
        eventSource?.close();
        eventSource = null;
        if (!polling) {
          polling = true;
          void poll();
        }
      };
    } else {
      polling = true;
      void poll();
    }

    return () => {
      cancelled = true;
      polling = false;
      eventSource?.close();
      window.clearTimeout(timer);
    };
  }, [enabled, code]);

  const reset = useCallback(() => {
    setCode(enabled ? makeRaceRoomCode() : null);
    setSeats([]);
    setError(null);
    lastInputAtRef.current.clear();
    lastStatusKeyRef.current = "";
  }, [enabled]);

  return { code, seats, error, reset };
}
