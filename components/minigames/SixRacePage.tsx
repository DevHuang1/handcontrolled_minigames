"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SixRaceArena from "@/components/minigames/SixRaceArena";
import { useSixRaceControllers } from "@/hooks/useSixRaceControllers";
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
import { resolveRaceCar } from "@/lib/racingCars";

type SixRacePageProps = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  onExit: () => void;
};

type SeatStatus = {
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
};

const EMPTY_STATUS: SeatStatus = {
  ready: false,
  gyro: false,
  gyroReady: false,
};

const QR_OPTIONS = {
  margin: 1,
  width: 280,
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
  const [statuses, setStatuses] = useState<SeatStatus[]>(
    Array.from({ length: SIX_RACE_PLAYER_COUNT }, () => EMPTY_STATUS),
  );
  const [qrCodes, setQrCodes] = useState<(string | null)[]>(
    Array.from({ length: SIX_RACE_PLAYER_COUNT }, () => null),
  );
  const [started, setStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [roomError, setRoomError] = useState<string | null>(null);
  const controlsRef = useRef<Record<number, RaceControl>>({});
  const createdRef = useRef(false);
  const carSpecs = SIX_RACE_CAR_IDS.map((id) => resolveRaceCar(id));

  const onInput = useCallback((seat: number, payload: Record<string, unknown>) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[seat] = { ...control, at: performance.now() };
  }, []);

  const onStatus = useCallback(
    (seat: number, payload: Record<string, unknown>) => {
      setStatuses((previous) => {
        const next = {
          ready: payload.ready === true,
          gyro: payload.gyro === true,
          gyroReady: payload.gyroReady === true,
        };
        const current = previous[seat] ?? EMPTY_STATUS;
        if (
          current.ready === next.ready &&
          current.gyro === next.gyro &&
          current.gyroReady === next.gyroReady
        ) {
          return previous;
        }
        const copy = [...previous];
        copy[seat] = next;
        return copy;
      });
    },
    [],
  );

  const controllers = useSixRaceControllers({ onInput, onStatus });
  const controllersRef = useRef(controllers);
  controllersRef.current = controllers;
  const roomCodes = controllers.map((controller) => controller.roomCode);
  const roomKey = roomCodes.map((code) => code ?? "").join("|");
  const connected = controllers.map((controller) => controller.peerConnected);
  const connectedCount = connected.filter(Boolean).length;
  const readySeats = controllers.map(
    (controller, seat) => controller.peerConnected && statuses[seat].ready,
  );
  const readyCount = readySeats.filter(Boolean).length;
  const canStart = connectedCount === 0 || readyCount === connectedCount;
  const error =
    roomError ??
    controllers.find((controller) => controller.error)?.error ??
    null;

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
    if (createdRef.current) return;
    createdRef.current = true;
    controllersRef.current.forEach((controller, seat) => {
      controller.createRoom(`P${seat + 1}`);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!hostOrigin) return;
    Promise.all(
      roomCodes.map((code, seat) =>
        code
          ? createQrDataUrl(
              `${hostOrigin}/race/wheel?room=${code}&player=${seat + 1}`,
            )
          : Promise.resolve(null),
      ),
    )
      .then((codes) => {
        if (!cancelled) {
          setQrCodes(codes);
          setRoomError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setRoomError("Could not generate the controller QRs.");
      });
    return () => {
      cancelled = true;
    };
    // roomKey captures every room code without re-running on array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostOrigin, roomKey]);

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
    setStarted(true);
    setRaceKey((value) => value + 1);
  }

  function rematch(): void {
    resetControls();
    setRaceKey((value) => value + 1);
  }

  function leaveAllRooms(): void {
    controllersRef.current.forEach((controller) => controller.leaveRoom());
  }

  function handleExit(): void {
    leaveAllRooms();
    onExit();
  }

  function retryRooms(): void {
    setRoomError(null);
    setStatuses(
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, () => EMPTY_STATUS),
    );
    controllersRef.current.forEach((controller, seat) => {
      controller.createRoom(`P${seat + 1}`);
    });
  }

  if (started) {
    return (
      <SixRaceArena
        key={`six-${raceKey}`}
        trackId={trackId}
        envId={envId}
        targetLaps={targetLaps}
        carIds={SIX_RACE_CAR_IDS}
        controlsRef={controlsRef}
        remoteSeats={readySeats}
        onExit={handleExit}
        onRematch={rematch}
      />
    );
  }

  return (
    <div className="min-h-full sentio-bg px-4 py-6 text-zinc-100 light:text-foreground sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExit}>
              ← Racing Modes
            </Button>
          </div>
          <Badge variant="accent" className="font-mono text-[10px]">
            6-Player Party · {RACE_TRACKS[trackId].name}
          </Badge>
        </div>

        <div className="mt-6 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-amber-300/80">
            Six phones · one screen
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-tight text-white lg:text-5xl light:text-stone-900">
            Scan. Enable gyro. Ready.
          </h1>
          <p className="mx-auto mt-3 max-w-3xl text-sm leading-relaxed text-white/55 light:text-stone-600">
            Scan one QR per phone, enable tilt steering, then tap{" "}
            <span className="text-white/80">Ready for race</span> on each phone.
            The host starts only when every connected phone is ready. P1 can use
            W/S/A/D, and empty seats are filled by the AI.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {carSpecs.map((spec, seat) => {
            const controller = controllers[seat];
            const isConnected = controller.peerConnected;
            const status = statuses[seat] ?? EMPTY_STATUS;
            const isReady = isConnected && status.ready;
            const code = controller.roomCode;
            const qr = qrCodes[seat];
            const accent = SIX_RACE_PALETTE[seat];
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
                      style={{ backgroundColor: accent }}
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
                    variant={isReady ? "success" : isConnected ? "warning" : "outline"}
                  >
                    {isReady
                      ? status.gyro
                        ? "Gyro ready"
                        : "Wheel ready"
                      : isConnected
                        ? "Enable gyro + Ready"
                        : "Scan to join"}
                  </Badge>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-black/30">
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr}
                        alt={`QR code for player ${seat + 1}`}
                        className="h-full w-full rounded-lg bg-white p-1"
                      />
                    ) : (
                      <span className="px-2 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">
                        {code ? "Building QR…" : "Creating room…"}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">
                      Room code
                    </div>
                    <div className="font-mono text-xl font-black tracking-[0.22em] text-white">
                      {code ?? "—"}
                    </div>
                    <div className="mt-1 text-[10px] leading-snug text-white/40">
                      {seat === 0
                        ? "Phone optional — keyboard also works."
                        : "Scan, enable gyro, then tap Ready."}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="mt-4 text-center text-xs text-rose-300">
            {error}
            <button
              type="button"
              onClick={retryRooms}
              className="ml-2 underline decoration-dotted"
            >
              Retry rooms
            </button>
          </div>
        )}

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
          Rooms run through the multiplayer backend. Use the HTTPS deployment
          for iPhone gyro.
        </p>
      </div>
    </div>
  );
}
