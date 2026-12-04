"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeRoomCode(): string {
  const values = new Uint8Array(5);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(values);
  } else {
    for (let index = 0; index < values.length; index += 1) {
      values[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(values, (value) => CODE_ALPHABET[value % CODE_ALPHABET.length]).join("");
}

/**
 * Host side of the same-origin practice relay. Solo racing does not need the
 * authoritative multiplayer WebSocket just to use a phone as a wheel.
 */
export function useLocalRaceRelay({
  enabled,
  onInput,
}: {
  enabled: boolean;
  onInput: (payload: Record<string, unknown>) => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputHandlerRef = useRef(onInput);

  useEffect(() => {
    inputHandlerRef.current = onInput;
  }, [onInput]);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }
    setCode((current) => current ?? makeRoomCode());
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !code) return;
    let cancelled = false;
    let timer = 0;
    let eventSource: EventSource | null = null;
    let polling = false;

    const applyPayload = (data: {
      phoneConnected?: boolean;
      input?: {
        steer?: number;
        throttle?: number;
        brake?: boolean;
        boost?: boolean;
      } | null;
    }) => {
      if (cancelled) return;
      setConnected(Boolean(data.phoneConnected));
      setError(null);
      if (data.input) {
        inputHandlerRef.current({
          t: "race-input",
          steer: data.input.steer ?? 0,
          throttle: data.input.throttle ?? 0,
          brake: data.input.brake === true,
          boost: data.input.boost === true,
        });
      }
    };

    const poll = async () => {
      try {
        const response = await fetch(
          `/api/race-relay?room=${encodeURIComponent(code)}&role=host`,
          { cache: "no-store" },
        );
        if (!response.ok) throw new Error("relay unavailable");
        const data = (await response.json()) as {
          phoneConnected?: boolean;
          input?: {
            steer?: number;
            throttle?: number;
            brake?: boolean;
            boost?: boolean;
          } | null;
        };
        applyPayload(data);
      } catch {
        if (!cancelled) {
          setConnected(false);
          setError("Could not reach the local phone-wheel relay.");
        }
      }
      if (!cancelled && polling) timer = window.setTimeout(poll, 12);
    };

    if (typeof EventSource !== "undefined") {
      eventSource = new EventSource(
        `/api/race-relay?room=${encodeURIComponent(code)}&role=host&stream=1`,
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
    setCode(enabled ? makeRoomCode() : null);
    setConnected(false);
    setError(null);
  }, [enabled]);

  return { code, connected, error, reset };
}
