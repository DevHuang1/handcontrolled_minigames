"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
import SixRaceArena from "@/components/minigames/SixRaceArena";
import { useLocalRaceRelay } from "@/hooks/useLocalRaceRelay";
import { useSixLocalRelay } from "@/hooks/useSixLocalRelay";
import { useSixOnlineRoom } from "@/hooks/useSixOnlineRoom";
import { storedMultiplayerName } from "@/hooks/useMultiplayer";
import {
  needsGyroPermissionPrompt,
  requestMobileGyroPermission,
  useIsMobileDevice,
} from "@/lib/mobileDevice";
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
  const isMobile = useIsMobileDevice();
  const [roomMode, setRoomMode] = useState<SixRoomMode>(initialMode);
  const [playerName, setPlayerName] = useState(
    () => initialPlayerName?.trim() || storedMultiplayerName() || "Player",
  );
  const [myCarId, setMyCarId] = useState<RaceCarId>(DEFAULT_PLAYER_CAR);
  const [myReady, setMyReady] = useState(false);
  const [mobileGyroGranted, setMobileGyroGranted] = useState<boolean>(
    () => !needsGyroPermissionPrompt(),
  );
  const [mobileGyroMessage, setMobileGyroMessage] = useState<string | null>(null);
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
  const [wheelQr, setWheelQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [localStarted, setLocalStarted] = useState(false);
  const [localRaceKey, setLocalRaceKey] = useState(0);
  const [startedCarIds, setStartedCarIds] =
    useState<readonly RaceCarId[]>(SIX_RACE_CAR_IDS);
  const controlsRef = useRef<Record<number, RaceControl>>({});
  const mySeatRef = useRef<number>(0);
  const isOnlineJoinRef = useRef<boolean>(false);
  const sendGuestInputRef = useRef<(control: RaceControl) => void>(() => {});

  const onInput = useCallback((seat: number, payload: Record<string, unknown>) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[seat] = { ...control, at: performance.now() };
  }, []);

  const onPersonalWheelInput = useCallback((payload: Record<string, unknown>) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    const stamped: RaceControl = { ...control, at: performance.now() };
    controlsRef.current[mySeatRef.current] = stamped;
    if (isOnlineJoinRef.current) {
      sendGuestInputRef.current(stamped);
    }
  }, []);

  const onStatus = useCallback(() => {}, []);

  const isLocal = roomMode === "local";
  const isOnlineHost = roomMode === "online-host";
  const isOnlineJoin = roomMode === "online-join";
  const isOnline = isOnlineHost || isOnlineJoin;
  const onlineSessionActive = isOnlineHost || (isOnlineJoin && Boolean(joinedCode));

  const localRelay = useSixLocalRelay({
    enabled: isLocal,
    onInput,
    onStatus,
  });

  const personalWheel = useLocalRaceRelay({
    enabled: onlineSessionActive && !isMobile,
    onInput: onPersonalWheelInput,
  });

  const myGyro = isMobile
    ? mobileGyroGranted
    : personalWheel.connected && personalWheel.status.gyro;
  const myGyroReady = isMobile
    ? mobileGyroGranted
    : personalWheel.connected && personalWheel.status.gyroReady;

  const onlineConfig = useMemo(
    () => ({ trackId, envId, targetLaps }),
    [trackId, envId, targetLaps],
  );

  const onlineRoom = useSixOnlineRoom({
    enabled: onlineSessionActive,
    role: isOnlineHost ? "host" : "guest",
    joinCode: isOnlineJoin ? joinedCode : null,
    playerName,
    carId: myCarId,
    ready: myReady,
    gyro: myGyro,
    gyroReady: myGyroReady,
    config: onlineConfig,
    onInput,
  });

  const mySeat = isOnlineHost ? 0 : (onlineRoom.seat ?? 1);
  useEffect(() => {
    mySeatRef.current = mySeat;
  }, [mySeat]);
  useEffect(() => {
    isOnlineJoinRef.current = isOnlineJoin;
  }, [isOnlineJoin]);
  useEffect(() => {
    sendGuestInputRef.current = onlineRoom.sendGuestInput;
  }, [onlineRoom.sendGuestInput]);

  // Sync phone wheel Ready toggle into the online room's ready state
  const prevWheelReadyRef = useRef(false);
  useEffect(() => {
    if (!onlineSessionActive || isMobile) {
      prevWheelReadyRef.current = false;
      return;
    }
    const wheelReady = personalWheel.connected && personalWheel.status.ready;
    if (wheelReady !== prevWheelReadyRef.current) {
      prevWheelReadyRef.current = wheelReady;
      const frame = window.requestAnimationFrame(() => {
        setMyReady(wheelReady);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [isMobile, onlineSessionActive, personalWheel.connected, personalWheel.status.ready]);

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
  const allOnlineReady =
    connectedCount > 0 && readyCount === connectedCount && myReady;
  const canStartOnline =
    isOnlineHost && Boolean(onlineRoom.code) && allOnlineReady;
  const error =
    qrError ??
    (isLocal ? localRelay.error : onlineRoom.error ?? personalWheel.error);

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

  const personalWheelUrl = useMemo(() => {
    if (!effectiveOrigin || !personalWheel.code || !onlineSessionActive || isMobile) {
      return "";
    }
    return `${effectiveOrigin}/race/wheel?room=${personalWheel.code}&player=${mySeat + 1}&local=1`;
  }, [effectiveOrigin, isMobile, mySeat, onlineSessionActive, personalWheel.code]);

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

  useEffect(() => {
    let cancelled = false;
    if (!personalWheelUrl) {
      const clearFrame = window.requestAnimationFrame(() => {
        setWheelQr(null);
      });
      return () => window.cancelAnimationFrame(clearFrame);
    }
    const frame = window.requestAnimationFrame(() => {
      setWheelQr(null);
    });
    createQrDataUrl(personalWheelUrl)
      .then((value) => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
          setWheelQr(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.cancelAnimationFrame(frame);
        }
      });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [personalWheelUrl]);

  async function handleEnableMobileGyro(): Promise<void> {
    playUiClick();
    const res = await requestMobileGyroPermission();
    if (res === "granted") {
      setMobileGyroGranted(true);
      setMobileGyroMessage(null);
      return;
    }
    setMobileGyroGranted(false);
    setMobileGyroMessage(
      res === "insecure"
        ? "Gyro requires HTTPS — touch steer fallback will be used."
        : res === "denied"
          ? "Motion permission denied — touch steer fallback will be used."
          : "Gyro sensor unavailable — touch steer fallback will be used.",
    );
  }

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
    setMyReady(false);
    setQrError(null);
    if (next !== "online-join") setJoinedCode(null);
    setRoomMode(next);
  }

  function submitJoinCode(): void {
    const clean = normalizeRaceRoomCode(joinCodeInput);
    if (!isValidRaceRoomCode(clean)) return;
    playUiClick();
    setMyReady(false);
    setJoinedCode(clean);
  }

  function toggleOnlineReady(): void {
    playUiClick();
    if (isMobile && !myReady && !mobileGyroGranted && needsGyroPermissionPrompt()) {
      void handleEnableMobileGyro();
    }
    setMyReady((v) => !v);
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
        localSeat={mySeat}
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
  const personalWheelBadge = personalWheel.connected
    ? personalWheel.status.ready
      ? personalWheel.status.gyro
        ? "Gyro ready"
        : "Wheel ready"
      : personalWheel.status.gyro
        ? "Gyro linked"
        : "Phone linked"
    : "Optional QR";

  return (
    <RaceConsoleFrame
      eyebrow={isLocal ? "6-player local party" : "6-player online room"}
      title="Six-Player Grid"
      subtitle={
        isLocal
          ? "One screen, six phones. Scan the QR to join this screen. Empty seats race as AI."
          : isOnlineHost
            ? "Share the room code, scan your personal gyro QR (or use keyboard), and ready up. All connected players must be ready to start."
            : "Join a friend's 6-player online room, pick your car, scan your personal gyro QR, and tap Ready."
      }
      accent="#34d399"
      statusLabel={
        isLocal
          ? `${connectedCount}/6 phones · ${readyCount} ready`
          : isOnlineJoin && !joinedCode
            ? "Enter room code"
            : `${connectedCount}/6 online · ${readyCount}/${connectedCount} ready`
      }
      statusTone={
        (isLocal && canStartLocal) || (isOnline && allOnlineReady)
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
      <div className="grid flex-1 gap-4 lg:grid-cols-[0.95fr_1.25fr]">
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
                You&apos;ll claim the next open seat (P2–P6), get your own gyro
                QR, and race full-screen on this device.
              </p>
            </div>
          ) : (
            <>
              <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-emerald-300/70">
                {isLocal
                  ? "Party controller"
                  : isOnlineHost
                    ? "Online 6P invite"
                    : `Connected as Player ${mySeat + 1}`}
              </div>

              {isLocal && (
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

              {isOnlineHost && (
                <div className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-white/12 bg-black/35 p-3 text-left">
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white p-1.5 shadow-xl">
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr}
                        alt="Room invite QR code"
                        className="h-full w-full rounded-lg"
                      />
                    ) : (
                      <span className="px-1 text-center font-mono text-[8px] uppercase text-[#05070f]/50">
                        {activeCode ? "QR…" : "Room…"}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[8px] uppercase tracking-[0.2em] text-white/40">
                      Room invite code
                    </div>
                    <div className="font-mono text-2xl font-black tracking-[0.22em] text-white">
                      {activeCode ?? "—"}
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyRoomLink()}
                      disabled={!roomUrl}
                      className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] transition ${
                        copied
                          ? "border-emerald-300/50 bg-emerald-400/15 text-emerald-200"
                          : "border-white/15 bg-white/5 text-white/75 hover:border-white/35 hover:bg-white/10 hover:text-white"
                      } disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      {copied ? "✓ Invite link copied" : "Copy invite link"}
                    </button>
                  </div>
                </div>
              )}

              {isLocal && (
                <>
                  <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
                    Shared room code
                  </div>
                  <div className="font-mono text-4xl font-black tracking-[0.24em] text-white">
                    {activeCode ?? "—"}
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
                    {copied ? "✓ Invite link copied" : "Copy invite link"}
                  </button>
                </>
              )}

              {isOnlineJoin && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-white/40">
                    Room
                  </span>
                  <span className="font-mono text-2xl font-black tracking-[0.24em] text-white">
                    {activeCode ?? "—"}
                  </span>
                </div>
              )}

              {/* Personal Gyro Wheel QR (desktop) or Built-in Gyro (mobile) for every online player */}
              {isOnline && (
                <div className="mt-3 w-full rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.05] p-3 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.2em] text-cyan-200/90">
                      Your Gyro Wheel · P{mySeat + 1}
                    </span>
                    <Badge
                      variant={
                        isMobile
                          ? mobileGyroGranted
                            ? "success"
                            : "warning"
                          : personalWheel.connected && personalWheel.status.ready
                            ? "success"
                            : personalWheel.connected
                              ? "warning"
                              : "outline"
                      }
                    >
                      {isMobile
                        ? mobileGyroGranted
                          ? "Built-in gyro"
                          : "Enable gyro"
                        : personalWheelBadge}
                    </Badge>
                  </div>

                  {isMobile ? (
                    <div className="mt-2 space-y-2">
                      <p className="text-[11px] leading-snug text-white/60">
                        Mobile detected — tilt your phone to steer directly with
                        on-screen GAS, BRAKE, and NITRO pedals. No QR needed.
                      </p>
                      {mobileGyroMessage && (
                        <p className="text-[10px] text-amber-200/90">
                          {mobileGyroMessage}
                        </p>
                      )}
                      {!mobileGyroGranted && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleEnableMobileGyro()}
                          className="border-cyan-300/40 bg-cyan-400/15 font-mono text-[9px] uppercase tracking-[0.14em] text-cyan-100"
                        >
                          Enable Gyro Sensor
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2.5 flex items-center gap-3">
                      <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white p-1.5 shadow-xl">
                        {wheelQr ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={wheelQr}
                            alt={`Personal gyro wheel QR for Player ${mySeat + 1}`}
                            className="h-full w-full rounded-lg"
                          />
                        ) : (
                          <span className="px-1 text-center font-mono text-[8px] uppercase text-[#05070f]/50">
                            Building QR…
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-white/40">
                          Gyro controller code
                        </div>
                        <div className="font-mono text-xl font-black tracking-[0.2em] text-white">
                          {personalWheel.code ?? "—"}
                        </div>
                        <p className="mt-1 text-[10px] leading-snug text-white/55">
                          Scan with your phone to steer with tilt/gyro, or use
                          keyboard. Tapping Ready on your phone readies you
                          automatically.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isOnline && (
                <div className="mt-3 w-full space-y-2.5 text-left">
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
                      Your car ({SHOWROOM_CAR_LIST.length} models)
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SHOWROOM_CAR_LIST.map((car) => (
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
                  <div className="flex flex-col gap-2">
                    <Button
                      variant={myReady ? "outline" : "accent"}
                      onClick={toggleOnlineReady}
                      className={`h-11 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em] ${
                        myReady
                          ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/20"
                          : ""
                      }`}
                    >
                      {myReady ? "✓ You are Ready (tap to undo)" : "Tap Ready"}
                    </Button>
                    <Button
                      variant="accent"
                      onClick={beginOnlineRace}
                      disabled={!canStartOnline}
                      className="h-12 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                    >
                      Start 6P online race
                    </Button>
                    <p className="text-center font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
                      {!myReady
                        ? "Tap Ready (or Ready on your gyro wheel) to unlock start"
                        : !allOnlineReady
                          ? `Waiting for all players (${readyCount}/${connectedCount} ready)`
                          : `All ${connectedCount} player(s) ready · ${Math.max(0, SIX_RACE_PLAYER_COUNT - connectedCount)} AI seat(s)`}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Button
                      variant={myReady ? "outline" : "accent"}
                      onClick={toggleOnlineReady}
                      className={`h-11 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em] ${
                        myReady
                          ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/20"
                          : ""
                      }`}
                    >
                      {myReady
                        ? "✓ Ready — waiting for host"
                        : "Tap Ready to begin"}
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        onlineRoom.leave();
                        setMyReady(false);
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
                        : isReady
                          ? status?.gyro
                            ? "Gyro ready"
                            : "Ready"
                          : isConnected
                            ? "Not ready"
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
                          ? status?.gyro
                            ? "Gyro wheel"
                            : "Online driver"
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
              : "6-player online room · every player drives full-screen with their own gyro QR or keyboard · Space/Shift nitro"}
          </p>
        </div>
      </div>
    </RaceConsoleFrame>
  );
}
