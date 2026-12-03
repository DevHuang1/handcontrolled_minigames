"use client";

import { useCallback, useEffect, useRef } from "react";
import { useMultiplayer } from "./useMultiplayer";

export type SixRaceController = ReturnType<typeof useMultiplayer>;

type SixRaceControllersOptions = {
  onInput: (seat: number, payload: Record<string, unknown>) => void;
  onStatus: (seat: number, payload: Record<string, unknown>) => void;
};

/**
 * Six independent 1v1 relay rooms, one per phone. The host browser is the
 * common peer in every room, so no backend change is needed for six-player
 * local racing: each room only carries one phone's input and readiness.
 */
export function useSixRaceControllers({
  onInput,
  onStatus,
}: SixRaceControllersOptions): readonly SixRaceController[] {
  const inputRef = useRef(onInput);
  const statusRef = useRef(onStatus);

  useEffect(() => {
    inputRef.current = onInput;
    statusRef.current = onStatus;
  }, [onInput, onStatus]);

  const handle = useCallback(
    (seat: number, payload: Record<string, unknown>) => {
      if (payload.t === "race-input") {
        inputRef.current(seat, payload);
      } else if (payload.t === "race-controller-status") {
        statusRef.current(seat, payload);
      }
    },
    [],
  );

  const s0 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(0, payload),
  });
  const s1 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(1, payload),
  });
  const s2 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(2, payload),
  });
  const s3 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(3, payload),
  });
  const s4 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(4, payload),
  });
  const s5 = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: (payload) => handle(5, payload),
  });

  return [s0, s1, s2, s3, s4, s5];
}
