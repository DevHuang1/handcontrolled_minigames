"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
import SixRaceArena from "@/components/minigames/SixRaceArena";
import { useSixLocalRelay } from "@/hooks/useSixLocalRelay";
import { useSixOnlineRoom } from "@/hooks/useSixOnlineRoom";
import { storedMultiplayerName } from "@/hooks/useMultiplayer";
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
  DEFAULT_PLAYER_CAR,
  SHOWROOM_CAR_LIST,
  isRaceCarId,
  resolveRaceCar,
  type RaceCarId,
} from "@/lib/racingCars";
import {
  isValidRaceRoomCode,
  normalizeRaceRoomCode,
} from "@/lib/raceRooms";

export type SixRoomMode = "online-host" | "online-join" | "local";

type SixRacePageProps = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  initialMode?: SixRoomMode;
  initialOnlineCode?: string | null;
  initialPlayerName?: string;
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
  initialMode = "online-host",
  initialOnlineCode = null,
  initialPlayerName,
  onOpenMapGallery,
  onExit,
}: SixRacePageProps) {
  const [roomMode, setRoomMode] = useState<SixRoomMode>(initialMode);
  const [playerName, setPlayerName] = useState(
    () => initialPlayerName?.trim() || storedMultiplayerName() || "Player",
  );
  const [myCarId, setMyCarId] = useState<RaceCarId>(DEFAULT_PLAYER_CAR);
  const [myReady, setMyReady] = useState(true);
  const [joinCodeInput, setJoinCodeInput] = useState(() =>
    normalizeRaceRoomCode(initialOnlineCode ?? ""),
  );
  const [joinedCode, setJoinedCode] = useState<string | null>(() => {
    const clean = normalizeRaceRoomCode(initialOnlineCode ?? "");
    return initialMode === "online-join" && isValidRaceRoomCode(clean)
      ? clean
      : null;
  });

  const [hostOrigin, setHostOrigin] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [localStarted, setLocalStarted] = useState(false);
  const [localRaceKey, setLocalRaceKey] = useState(0);
  const [startedCarIds, setStartedCarIds] =
    useState<readonly RaceCarId[]>(SIX_RACE_CAR_IDS);
  const controlsRef = useRef<Record<number, RaceControl>>({});

  const onInput = useCallback((seat: number, payload: Record<string, unknown>) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[seat] = { ...control, at: performance.now() };
  }, []);

  const onStatus = useCallback(() => {}, []);

  const isLocal = roomMode === "local";
  const isOnlineHost = roomMode === "online-host";
  const isOnlineJoin = roomMode === "online-join";
  const isOnline = isOnlineHost || isOnlineJoin;

  const localRelay = useSixLocalRelay({
    enabled: isLocal,
    onInput,
    onStatus,
  });

  const onlineConfig = useMemo(
    () => ({ trackId, envId, targetLaps }),
    [trackId, envId, targetLaps],
  );

  const onlineRoom = useSixOnlineRoom({
    enabled: isOnlineHost || (isOnlineJoin && Boolean(joinedCode)),
    role: isOnlineHost ? "host" : "guest",
    joinCode: isOnlineJoin ? joinedCode : null,
    playerName,
    carId: myCarId,
    ready: myReady,
    config: onlineConfig,
    onInput,
  });

  const activeCode = isLocal ? localRelay.code : onlineRoom.code;
  const activeSeats = isLocal ? localRelay.seats : onlineRoom.seats;
  const connectedSeats = new Set(activeSeats.map((s) => s.seat));
  const connectedCount = activeSeats.length;
  const readyCount = activeSeats.filter((s) => s.ready).length;

  const readySeats = useMemo(
    () =>
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) =>
        isLocal
          ? localRelay.seats.some((entry) => entry.seat === seat && entry.ready)
          : onlineRoom.seats.some((entry) => entry.seat === seat),
      ),
    [isLocal, localRelay.seats, onlineRoom.seats],
  );

  const seatCarIds = useMemo(
    () =>
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) => {
        if (isOnlineHost && seat === 0) return myCarId;
        if (isOnlineJoin && onlineRoom.seat === seat) return myCarId;
        const chosen = activeSeats.find((entry) => entry.seat === seat)?.carId;
        return isRaceCarId(chosen) ? chosen : SIX_RACE_CAR_IDS[seat];
      }),
    [activeSeats, isOnlineHost, isOnlineJoin, myCarId, onlineRoom.seat],
  );

  const seatNames = useMemo(
    () =>
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) => {
        if (isOnlineHost && seat === 0) return playerName.trim() || "Host";
        if (isOnlineJoin && onlineRoom.seat === seat) {
          return playerName.trim() || `Player ${seat + 1}`;
        }
        const entry = onlineRoom.seats.find((s) => s.seat === seat);
        return entry?.name || (isOnline ? `AI ${seat + 1}` : `P${seat + 1}`);
      }),
    [isOnline, isOnlineHost, isOnlineJoin, onlineRoom.seat, onlineRoom.seats, playerName],
  );

  const seatCars = seatCarIds.map((id) => resolveRaceCar(id));
  const canStartLocal = connectedCount === 0 || readyCount === connectedCount;
  const canStartOnline = isOnlineHost && Boolean(onlineRoom.code);
  const error = qrError ?? (isLocal ? localRelay.error : onlineRoom.error);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/race-host", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { origin?: string } | null) => {
        if (!cancelled && data?.origin) setHostOrigin(data.origin);
        else if (!cancelled && typeof window !== "undefined") {
          setHostOrigin(window.location.origin);
        }
      })
      .catch(() => {
        if (!cancelled && typeof window !== "undefined") {
          setHostOrigin(window.location.origin);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveOrigin =
    hostOrigin || (typeof window !== "undefined" ? window.location.origin : "");
  const roomUrl = useMemo(() => {
    if (!effectiveOrigin || !activeCode || isOnlineJoin) return "";
    return isLocal
      ? `${effectiveOrigin}/race/wheel?room=${activeCode}&local=1&six=1`
      : `${effectiveOrigin}/minigames?game=racing&six=${activeCode}`;
  }, [activeCode, effectiveOrigin, isLocal, isOnlineJoin]);

  useEffect(() => {
    let cancelled = false;
    if (!roomUrl) {
      const clearFrame = window.requestAnimationFrame(() => {
        setQr(null);
      });
      return () => window.cancelAnimationFrame(clearFrame);
    }
    const frame = window.requestAnimationFrame(() => {
      setQr(null);
      setCopied(false);
      setQrError(null);
    });
    createQrDataUrl(roomUrl)
      .then((value) => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
          setQr(value);
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
          setQrError("Could not generate the room QR.");
        }
      });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [roomUrl]);

  async function copyRoomLink(): Promise<void> {
    if (!roomUrl) return;
    playUiClick();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
        return;
      }
    } catch {
      // LAN HTTP pages or mobile Safari may block the async clipboard API.
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = roomUrl;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "0";
      textarea.style.left = "0";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, roomUrl.length);
      const okay = document.execCommand("copy");
      textarea.remove();
      if (okay) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      } else {
        setQrError("Could not copy the link. Share the room code directly.");
      }
    } catch {
      setQrError("Could not copy the link. Share the room code directly.");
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

  function beginLocalRace(): void {
    if (!canStartLocal) return;
    resetControls();
    setStartedCarIds([...seatCarIds]);
    setLocalStarted(true);
    setLocalRaceKey((value) => value + 1);
  }

  function beginOnlineRace(): void {
    if (!canStartOnline) return;
    resetControls();
    setStartedCarIds([...seatCarIds]);
    onlineRoom.startRace();
  }

  function handleOnlineRematch(): void {
    resetControls();
    setStartedCarIds([...seatCarIds]);
    onlineRoom.rematch();
  }

  function handleExit(): void {
    if (isOnline) onlineRoom.leave();
    onExit();
  }

  function switchMode(next: SixRoomMode): void {
    if (next === roomMode) return;
    playUiClick();
    if (isOnline) onlineRoom.leave();
    setLocalStarted(false);
    setQrError(null);
    if (next !== "online-join") setJoinedCode(null);
    setRoomMode(next);
  }

  function submitJoinCode(): void {
    const clean = normalizeRaceRoomCode(joinCodeInput);
    if (!isValidRaceRoomCode(clean)) return;
    playUiClick();
    setJoinedCode(clean);
  }

  // Active local 6-way split race
  if (isLocal && localStarted) {
    return (
      <SixRaceArena
        key={`six-local-${localRaceKey}`}
        trackId={trackId}
        envId={envId}
        targetLaps={targetLaps}
        carIds={startedCarIds}
        controlsRef={controlsRef}
        remoteSeats={readySeats}
        onExit={handleExit}
        onRematch={beginLocalRace}
      />
    );
  }

  // Active 6-player online race (full-screen per player)
  if (isOnline && onlineRoom.started) {
    const activeTrack = isOnlineJoin ? onlineRoom.roomConfig.trackId : trackId;
    const activeEnv = isOnlineJoin ? onlineRoom.roomConfig.envId : envId;
    const activeLaps = isOnlineJoin ? onlineRoom.roomConfig.targetLaps : targetLaps;
    const activeCarIds =
      isOnlineJoin && onlineRoom.snapshot?.carIds
        ? onlineRoom.snapshot.carIds
        : isOnlineHost
          ? startedCarIds
          : seatCarIds;
    const activeNames =
      isOnlineJoin && onlineRoom.snapshot?.names
        ? onlineRoom.snapshot.names
        : seatNames;

    return (
      <SixRaceArena
        key={`six-online-${onlineRoom.raceKey}`}
        trackId={activeTrack}
        envId={activeEnv}
        targetLaps={activeLaps}
        carIds={activeCarIds}
        controlsRef={controlsRef}
        remoteSeats={readySeats}
        onlineMode={isOnlineHost ? "host" : "guest"}
        localSeat={isOnlineHost ? 0 : (onlineRoom.seat ?? 1)}
        playerNames={activeNames}
        roomCode={onlineRoom.code}
        pingMs={onlineRoom.pingMs}
        snapshot={isOnlineJoin ? onlineRoom.snapshot : null}
        onSnapshot={isOnlineHost ? onlineRoom.sendSnapshot : undefined}
        onLocalInput={isOnlineJoin ? onlineRoom.sendGuestInput : undefined}
        onExit={handleExit}
        onRematch={handleOnlineRematch}
      />
    );
  }

  const effectiveTrackId = isOnlineJoin ? onlineRoom.roomConfig.trackId : trackId;

  return (
    <RaceConsoleFrame
      eyebrow={isLocal ? "6-player local party" : "6-player online room"}
      title="Six-Player Grid"
      subtitle={
        isLocal
          ? "One screen, six phones. Scan the QR to join this screen. Empty seats race as AI."
          : isOnlineHost
            ? "Up to 6 players join from their own browsers with one room code. Empty seats race as AI."
            : "Join a friend's 6-player online room on your own screen. Pick your car and ready up."
      }
      accent="#34d399"
      statusLabel={
        isLocal
          ? `${connectedCount}/6 phones · ${readyCount} ready`
          : isOnlineJoin && !joinedCode
            ? "Enter room code"
            : `${connectedCount}/6 online · ${readyCount} ready`
      }
      statusTone={
        (isLocal && canStartLocal) || (isOnline && connectedCount > 0)
          ? "success"
          : "info"
      }
      backLabel="Racing modes"
      onBack={handleExit}
      actions={
        <div className="inline-flex rounded-full border border-white/15 bg-black/50 p-1 backdrop-blur-md">
          {(
            [
              ["online-host", "Host 6P Online"],
              ["online-join", "Join 6P Online"],
              ["local", "Local Party"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchMode(id)}
              className={`rounded-full px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                roomMode === id
                  ? "bg-emerald-400 text-[#041016]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid flex-1 gap-4 lg:grid-cols-[0.88fr_1.32fr]">
        <aside className="flex flex-col items-center justify-center rounded-3xl border border-emerald-400/25 bg-black/45 p-5 text-center shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl">
          {isOnlineJoin && !joinedCode ? (
            <div className="w-full max-w-xs space-y-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-emerald-300/80">
                Join online room
              </div>
              <label className="block text-left">
                <span className="mb-1 block font-mono text-[9px] uppercase tracking-[0.2em] text-white/40">
                  Your name
                </span>
                <input
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  maxLength={24}
                  placeholder="Player"
                  className="h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white outline-none focus:border-emerald-300/60"
                />
              </label>
              <label className="block text-left">
                <span className="mb-1 block font-mono text-[9px] uppercase tracking-[0.2em] text-white/40">
                  5-character room code
                </span>
                <input
                  value={joinCodeInput}
                  onChange={(e) =>
                    setJoinCodeInput(normalizeRaceRoomCode(e.target.value))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitJoinCode();
                  }}
                  maxLength={10}
                  placeholder="AB234"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="h-14 w-full rounded-xl border border-white/15 bg-black/45 px-4 text-center font-mono text-2xl font-black uppercase tracking-[0.3em] text-white outline-none placeholder:text-white/20 focus:border-emerald-300/60"
                />
              </label>
              <Button
                variant="accent"
                disabled={!isValidRaceRoomCode(joinCodeInput)}
                onClick={submitJoinCode}
                className="h-12 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em]"
              >
                Join 6-player room
              </Button>
              <p className="text-[11px] leading-relaxed text-white/45">
                You&apos;ll claim the next open seat (P2–P6) and race full-screen
                on this device.
              </p>
            </div>
          ) : (
            <>
              <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-emerald-300/70">
                {isLocal
                  ? "Party controller"
                  : isOnlineHost
                    ? "Online 6P invite"
                    : `Connected as Player ${(onlineRoom.seat ?? 1) + 1}`}
              </div>

              {!isOnlineJoin && (
                <div className="mt-3 flex h-48 w-48 items-center justify-center rounded-2xl border border-white/20 bg-white p-2 shadow-2xl">
                  {qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qr}
                      alt="QR code for the six-player room"
                      className="h-full w-full rounded-xl"
                    />
                  ) : (
                    <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                      {activeCode ? "Building QR…" : "Creating room…"}
                    </span>
                  )}
                </div>
              )}

              <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
                Shared room code
              </div>
              <div className="font-mono text-4xl font-black tracking-[0.24em] text-white">
                {activeCode ?? "—"}
              </div>

              {!isOnlineJoin && (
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
                  {copied ? "✓ Invite link copied" : "Copy invite link"}
                </button>
              )}

              {isOnline && (
                <div className="mt-4 w-full space-y-2.5 text-left">
                  <label className="block">
                    <span className="mb-1 block font-mono text-[8px] uppercase tracking-[0.2em] text-white/40">
                      Your driver name
                    </span>
                    <input
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      maxLength={24}
                      className="h-9 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-xs text-white outline-none focus:border-emerald-300/60"
                    />
                  </label>
                  <div>
                    <span className="mb-1 block font-mono text-[8px] uppercase tracking-[0.2em] text-white/40">
                      Your car
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SHOWROOM_CAR_LIST.slice(0, 6).map((car) => (
                        <button
                          key={car.id}
                          type="button"
                          onClick={() => {
                            playUiClick();
                            setMyCarId(car.id);
                          }}
                          className={`truncate rounded-lg border px-2 py-1.5 text-left font-mono text-[9px] transition ${
                            myCarId === car.id
                              ? "border-emerald-300/70 bg-emerald-400/15 text-emerald-100"
                              : "border-white/10 bg-white/[0.03] text-white/65 hover:border-white/30"
                          }`}
                        >
                          {car.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <div className="mt-3 text-center text-[11px] text-rose-300">
                  {error}
                  {!isOnlineJoin && (
                    <button
                      type="button"
                      onClick={() => {
                        setQr(null);
                        setQrError(null);
                        if (isLocal) localRelay.reset();
                        else onlineRoom.reset();
                      }}
                      className="ml-2 underline decoration-dotted"
                    >
                      New code
                    </button>
                  )}
                </div>
              )}

              <div className="mt-4 w-full rounded-2xl border border-white/10 bg-black/30 p-3">
                {isLocal ? (
                  <>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button
                        variant="accent"
                        onClick={beginLocalRace}
                        disabled={!canStartLocal}
                        className="h-12 min-w-44 rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                      >
                        Start 6-player race
                      </Button>
                      {connectedCount === 0 && (
                        <Button
                          variant="outline"
                          onClick={beginLocalRace}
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
                  </>
                ) : isOnlineHost ? (
                  <>
                    <Button
                      variant="accent"
                      onClick={beginOnlineRace}
                      disabled={!canStartOnline}
                      className="h-12 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                    >
                      Start 6P online race
                    </Button>
                    <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
                      {connectedCount}/6 players in room ·{" "}
                      {Math.max(0, SIX_RACE_PLAYER_COUNT - connectedCount)} AI
                      seat(s)
                    </p>
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Button
                      variant={myReady ? "outline" : "accent"}
                      onClick={() => {
                        playUiClick();
                        setMyReady((v) => !v);
                      }}
                      className="h-11 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                    >
                      {myReady ? "✓ Ready — waiting for host" : "Tap Ready"}
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        onlineRoom.leave();
                        setJoinedCode(null);
                      }}
                      className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/45 hover:text-white"
                    >
                      Change room code
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>

        <div className="flex min-h-0 flex-col">
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-400/[0.045] px-3 py-2">
            <div>
              <div className="font-mono text-[8px] uppercase tracking-[0.2em] text-cyan-200/70">
                {RACE_TRACKS[effectiveTrackId]?.sprint ? "Sprint map" : "Circuit map"}
              </div>
              <div className="text-xs font-bold text-white">
                {RACE_TRACKS[effectiveTrackId]?.name ?? effectiveTrackId}
              </div>
            </div>
            {!isOnlineJoin && (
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
            )}
          </div>
          <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {seatCars.map((spec, seat) => {
              const status = activeSeats.find((entry) => entry.seat === seat);
              const isConnected = connectedSeats.has(seat);
              const isReady = Boolean(isConnected && status?.ready);
              const isSelf =
                (isOnlineHost && seat === 0) ||
                (isOnlineJoin && onlineRoom.seat === seat);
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
                          {isOnline
                            ? seat === 0
                              ? `${seatNames[seat]} · Host`
                              : isConnected
                                ? `${seatNames[seat]}${isSelf ? " · You" : ""}`
                                : `Seat ${seat + 1}`
                            : `Player ${seat + 1}`}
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
                      {isLocal
                        ? isReady
                          ? status?.gyro
                            ? "Gyro ready"
                            : "Wheel ready"
                          : isConnected
                            ? "Pick car & Ready"
                            : "Open"
                        : seat === 0 && isConnected
                          ? "Host"
                          : isReady
                            ? "Ready"
                            : isConnected
                              ? "Joined"
                              : "Open"}
                    </Badge>
                  </div>
                  <div className="relative mt-3 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.16em]">
                    <span className="text-white/35">
                      {isLocal
                        ? seat === 0
                          ? "Keyboard or phone"
                          : isConnected
                            ? "Phone connected"
                            : "AI if empty"
                        : isConnected
                          ? "Online driver"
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
            {isLocal
              ? "Local 6-way split screen · P1 keyboard Space/Shift = nitro"
              : "6-player online room · every player drives full-screen on their own device · W/A/S/D or arrows + Space/Shift nitro"}
          </p>
        </div>
      </div>
    </RaceConsoleFrame>
  );
}
