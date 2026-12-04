"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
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
  onOpenMapGallery: () => void;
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
  onOpenMapGallery,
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
    <RaceConsoleFrame
      eyebrow="6-player party"
      title="Six-Player Grid"
      subtitle="One code, six phones. Pick a car, enable tilt, and tap Ready. Empty seats are filled by the AI."
      accent="#34d399"
      statusLabel={`${connectedCount}/6 phones · ${readyCount} ready`}
      statusTone={canStart ? "success" : "info"}
      backLabel="Racing modes"
      onBack={onExit}
    >
      <div className="grid flex-1 gap-4 lg:grid-cols-[0.85fr_1.35fr]">
        <aside className="flex flex-col items-center justify-center rounded-3xl border border-emerald-400/25 bg-black/45 p-5 text-center shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl">
          <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-emerald-300/70">
            Party controller
          </div>
          <div className="mt-3 flex h-52 w-52 items-center justify-center rounded-2xl border border-white/20 bg-white p-2 shadow-2xl">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qr}
                alt="QR code for the six-player room"
                className="h-full w-full rounded-xl"
              />
            ) : (
              <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                {relay.code ? "Building QR…" : "Creating room…"}
              </span>
            )}
          </div>
          <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
            Shared room code
          </div>
          <div className="font-mono text-4xl font-black tracking-[0.24em] text-white">
            {relay.code ?? "—"}
          </div>
          <button
            type="button"
            onClick={() => void copyRoomLink()}
            disabled={!roomUrl}
            className={`mt-3 inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              copied
                ? "border-emerald-300/50 bg-emerald-400/15 text-emerald-200"
                : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:bg-white/10 hover:text-white"
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            {copied ? "✓ Link copied" : "Copy room link"}
          </button>
          <p className="mt-3 max-w-xs text-[11px] leading-relaxed text-white/45">
            Every phone scans the same QR and takes the next free seat. No
            separate codes to juggle.
          </p>
          {error && (
            <div className="mt-3 text-center text-[11px] text-rose-300">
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

          <div className="mt-4 w-full rounded-2xl border border-white/10 bg-black/30 p-3">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="accent"
                onClick={beginRace}
                disabled={!canStart}
                className="h-12 min-w-44 rounded-xl text-xs font-black uppercase tracking-[0.16em]"
              >
                Start 6-player race
              </Button>
              {connectedCount === 0 && (
                <Button
                  variant="outline"
                  onClick={beginRace}
                  className="h-12 rounded-xl"
                >
                  Keyboard only
                </Button>
              )}
            </div>
            <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
              {connectedCount === 0
                ? "No phones — P1 keyboard, five AI cars"
                : `${readyCount}/${connectedCount} phones ready · ${SIX_RACE_PLAYER_COUNT - connectedCount} AI seat(s)`}
            </p>
          </div>
        </aside>

        <div className="flex min-h-0 flex-col">
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-400/[0.045] px-3 py-2">
            <div>
              <div className="font-mono text-[8px] uppercase tracking-[0.2em] text-cyan-200/70">
                Sprint map
              </div>
              <div className="text-xs font-bold text-white">
                {RACE_TRACKS[trackId]?.name ?? trackId}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                playUiClick();
                onOpenMapGallery();
              }}
              className="border-cyan-300/30 bg-cyan-400/10 font-mono text-[9px] uppercase tracking-[0.14em] text-cyan-100"
            >
              3D map gallery →
            </Button>
          </div>
          <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {seatCars.map((spec, seat) => {
              const status = seats.find((entry) => entry.seat === seat);
              const isConnected = connectedSeats.has(seat);
              const isReady = Boolean(isConnected && status?.ready);
              return (
                <div
                  key={`${spec.id}-${seat}`}
                  className={`relative overflow-hidden rounded-2xl border p-4 transition ${
                    isReady
                      ? "border-emerald-400/50 bg-emerald-400/[0.07]"
                      : isConnected
                        ? "border-amber-400/40 bg-amber-400/[0.05]"
                        : "border-white/12 bg-black/30"
                  }`}
                >
                  <div
                    className="pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full blur-2xl"
                    style={{
                      backgroundColor: SIX_RACE_PALETTE[seat],
                      opacity: isConnected ? 0.22 : 0.06,
                    }}
                  />
                  <div className="relative flex items-center justify-between gap-2">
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
                          : "Open"}
                    </Badge>
                  </div>
                  <div className="relative mt-3 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.16em]">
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

          <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-[0.18em] text-white/25">
            One same-origin room code · P1 keyboard Space/Shift = nitro · iPhone
            gyro needs the HTTPS deployment.
          </p>
        </div>
      </div>
    </RaceConsoleFrame>
  );
}
