"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SixRaceArena from "@/components/minigames/SixRaceArena";
import { useSixLocalRelay } from "@/hooks/useSixLocalRelay";
import {
  RACE_TRACKS,
  emptyRaceControl,
  sanitizeRaceControl,
  type RaceControl,
  type RaceTrackId,
} from "@/lib/racing";
import type { RaceEnvId } from "@/lib/racingEnvironments";
import {
  SIX_RACE_CAR_IDS,
  SIX_RACE_PALETTE,
  SIX_RACE_PLAYER_COUNT,
} from "@/lib/sixRace";
import {
  isRaceCarId,
  resolveRaceCar,
  type RaceCarId,
} from "@/lib/racingCars";

type SixRacePageProps = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  onExit: () => void;
};

const QR_OPTIONS = {
  margin: 1,
  width: 320,
  errorCorrectionLevel: "M" as const,
  color: { dark: "#05070f", light: "#f8fafc" },
};

async function createQrDataUrl(value: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(value, QR_OPTIONS);
}

export default function SixRacePage({
  trackId,
  envId,
  targetLaps,
  onExit,
}: SixRacePageProps) {
  const [hostOrigin, setHostOrigin] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [roomUrl, setRoomUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [startedCarIds, setStartedCarIds] =
    useState<readonly RaceCarId[]>(SIX_RACE_CAR_IDS);
  const controlsRef = useRef<Record<number, RaceControl>>({});

  const onInput = useCallback((seat: number, payload: Record<string, unknown>) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[seat] = { ...control, at: performance.now() };
  }, []);

  const onStatus = useCallback(() => {}, []);

  const relay = useSixLocalRelay({
    enabled: true,
    onInput,
    onStatus,
  });

  const seats = relay.seats;
  const connectedSeats = new Set(seats.map((seat) => seat.seat));
  const connectedCount = seats.length;
  const readyCount = seats.filter((seat) => seat.ready).length;
  const readySeats = Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) =>
    seats.some((entry) => entry.seat === seat && entry.ready),
  );
  const seatCarIds = useMemo(
    () =>
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) => {
        const chosen = seats.find((entry) => entry.seat === seat)?.carId;
        return isRaceCarId(chosen) ? chosen : SIX_RACE_CAR_IDS[seat];
      }),
    [seats],
  );
  const seatCars = seatCarIds.map((id) => resolveRaceCar(id));
  const canStart = connectedCount === 0 || readyCount === connectedCount;
  const error = qrError ?? relay.error;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/race-host", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { origin?: string } | null) => {
        if (!cancelled && data?.origin) setHostOrigin(data.origin);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!hostOrigin || !relay.code) return;
    const url = `${hostOrigin}/race/wheel?room=${relay.code}&local=1&six=1`;
    const frame = window.requestAnimationFrame(() => {
      setQr(null);
      setRoomUrl(url);
      setCopied(false);
      setQrError(null);
    });
    createQrDataUrl(url)
      .then((value) => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
          setQr(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
          setQrError("Could not generate the controller QR.");
        }
      });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [hostOrigin, relay.code]);

  async function copyRoomLink(): Promise<void> {
    if (!roomUrl) return;
    try {
      await navigator.clipboard.writeText(roomUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      return;
    } catch {
      // LAN HTTP pages may not expose the async clipboard API.
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = roomUrl;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const okay = document.execCommand("copy");
      textarea.remove();
      if (okay) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      } else {
        setQrError("Could not copy the link. Select the room code or scan the QR.");
      }
    } catch {
      setQrError("Could not copy the link. Select the room code or scan the QR.");
    }
  }

  function resetControls(): void {
    const now = performance.now();
    const next: Record<number, RaceControl> = {};
    for (let seat = 0; seat < SIX_RACE_PLAYER_COUNT; seat += 1) {
      next[seat] = emptyRaceControl(now);
    }
    controlsRef.current = next;
  }

  function beginRace(): void {
    if (!canStart) return;
    resetControls();
    setStartedCarIds([...seatCarIds]);
    setStarted(true);
    setRaceKey((value) => value + 1);
  }

  function rematch(): void {
    resetControls();
    setStartedCarIds([...seatCarIds]);
    setRaceKey((value) => value + 1);
  }

  function retryRooms(): void {
    setQr(null);
    setQrError(null);
    relay.reset();
  }

  if (started) {
    return (
      <SixRaceArena
        key={`six-${raceKey}`}
        trackId={trackId}
        envId={envId}
        targetLaps={targetLaps}
        carIds={startedCarIds}
        controlsRef={controlsRef}
        remoteSeats={readySeats}
        onExit={onExit}
        onRematch={rematch}
      />
    );
  }

  return (
    <div className="min-h-full sentio-bg px-4 py-6 text-zinc-100 light:text-foreground sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={onExit}>
            ← Racing Modes
          </Button>
          <Badge variant="accent" className="font-mono text-[10px]">
            6-Player Party · {RACE_TRACKS[trackId].name}
          </Badge>
        </div>

        <div className="mt-6 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-amber-300/80">
            One code · six phones
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-tight text-white lg:text-5xl light:text-stone-900">
            Scan once. Pick a seat.
          </h1>
          <p className="mx-auto mt-3 max-w-3xl text-sm leading-relaxed text-white/55 light:text-stone-600">
            Every phone scans the same QR and is assigned the next free seat.
            Pick a car, enable tilt steering, and tap{" "}
            <span className="text-white/80">Ready for race</span> on each phone.
            The host starts only when every connected phone is ready. Empty
            seats are filled by the AI.
          </p>
        </div>

        <div className="mx-auto mt-6 max-w-3xl rounded-2xl border border-amber-400/30 bg-amber-400/[0.04] p-4 sm:p-5">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-7">
            <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white p-2 shadow-2xl">
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qr}
                  alt="QR code for the six-player room"
                  className="h-full w-full rounded-lg"
                />
              ) : (
                <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                  {relay.code ? "Building QR…" : "Creating room…"}
                </span>
              )}
            </div>
            <div className="text-center sm:text-left">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-white/40">
                Shared room code
              </div>
              <div className="font-mono text-4xl font-black tracking-[0.24em] text-white">
                {relay.code ?? "—"}
              </div>
              <button
                type="button"
                onClick={() => void copyRoomLink()}
                disabled={!roomUrl}
                className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                  copied
                    ? "border-emerald-300/50 bg-emerald-400/15 text-emerald-200"
                    : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:bg-white/10 hover:text-white"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {copied ? "✓ Link copied" : "Copy room link"}
              </button>
              <div className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start">
                <Badge variant={connectedCount > 0 ? "success" : "warning"}>
                  {connectedCount}/6 phones connected
                </Badge>
                <Badge variant={readyCount > 0 ? "success" : "outline"}>
                  {readyCount} ready
                </Badge>
              </div>
              <p className="mt-2 max-w-xs text-[11px] leading-relaxed text-white/45">
                One QR for everyone. Phones register in order as P1–P6; no
                separate codes to juggle.
              </p>
            </div>
          </div>
          {error && (
            <div className="mt-3 text-center text-xs text-rose-300">
              {error}
              <button
                type="button"
                onClick={retryRooms}
                className="ml-2 underline decoration-dotted"
              >
                New code
              </button>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {seatCars.map((spec, seat) => {
            const status = seats.find((entry) => entry.seat === seat);
            const isConnected = connectedSeats.has(seat);
            const isReady = Boolean(isConnected && status?.ready);
            return (
              <div
                key={spec.id}
                className={`rounded-2xl border p-4 transition ${
                  isReady
                    ? "border-emerald-400/50 bg-emerald-400/[0.05]"
                    : isConnected
                      ? "border-amber-400/40 bg-amber-400/[0.04]"
                      : "border-white/12 bg-white/[0.03]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: SIX_RACE_PALETTE[seat] }}
                    />
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
                        Player {seat + 1}
                      </div>
                      <div className="text-sm font-bold text-white">
                        {spec.name}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant={
                      isReady ? "success" : isConnected ? "warning" : "outline"
                    }
                  >
                    {isReady
                      ? status?.gyro
                        ? "Gyro ready"
                        : "Wheel ready"
                      : isConnected
                        ? "Pick car & Ready"
                        : "Waiting"}
                  </Badge>
                </div>
                <div className="mt-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em]">
                  <span className="text-white/35">
                    {seat === 0
                      ? "Keyboard or phone"
                      : isConnected
                        ? "Phone connected"
                        : "AI if empty"}
                  </span>
                  <span className="text-white/50">
                    {isConnected ? "Assigned" : "Open"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button
            variant="accent"
            onClick={beginRace}
            disabled={!canStart}
            className="min-w-48"
          >
            Start 6-player race
          </Button>
          {connectedCount === 0 && (
            <Button variant="outline" onClick={beginRace}>
              Start with keyboard only
            </Button>
          )}
        </div>
        <p className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
          {connectedCount === 0
            ? "No phones connected — P1 keyboard, five AI cars"
            : `${readyCount}/${connectedCount} connected phones ready · ${SIX_RACE_PLAYER_COUNT - connectedCount} AI seat(s)`}
        </p>
        <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-[0.18em] text-white/25">
          One same-origin room code. iPhone gyro still needs the HTTPS
          deployment.
        </p>
      </div>
    </div>
  );
}
