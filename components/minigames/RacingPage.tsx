"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import CarShowroom3D from "@/components/minigames/CarShowroom3D";
import RacingArena from "@/components/minigames/RacingArena";
import SixRacePage from "@/components/minigames/SixRacePage";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import { useLocalRaceRelay } from "@/hooks/useLocalRaceRelay";
import {
  DEFAULT_PLAYER_CAR,
  DEFAULT_RIVAL_CAR,
  SHOWROOM_CAR_LIST,
  isRaceCarId,
  type RaceCarId,
} from "@/lib/racingCars";
import {
  DEFAULT_RACE_ENV,
  RACE_ENV_LIST,
  type RaceEnvId,
} from "@/lib/racingEnvironments";
import {
  DEFAULT_RACE_TRACK,
  RACE_LAPS,
  RACE_LAP_OPTIONS,
  RACE_TRACK_HALF_WIDTH,
  RACE_TRACK_LIST,
  emptyRaceControl,
  parseRaceSnapshot,
  sanitizeRaceControl,
  type RaceColor,
  type RaceControl,
  type RaceSnapshot,
  type RaceTrackId,
} from "@/lib/racing";

type RacingPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

type Screen = "garage" | "menu" | "practice" | "split" | "online" | "six";
type ControlSource = "none" | "keyboard" | "relay";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function neutralControls(): Record<RaceColor, RaceControl> {
  return {
    w: emptyRaceControl(0),
    b: emptyRaceControl(0),
  };
}

const QR_OPTIONS = {
  margin: 1,
  width: 360,
  errorCorrectionLevel: "M" as const,
  color: { dark: "#05070f", light: "#f8fafc" },
};

async function createQrDataUrl(value: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(value, QR_OPTIONS);
}

function StatBar({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: "cyan" | "rose";
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-6 font-mono text-[8px] uppercase text-white/45">
        {label}
      </span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full ${
            accent === "cyan" ? "bg-cyan-400" : "bg-rose-400"
          }`}
          style={{ width: `${Math.min(100, Math.max(0, (value / 5) * 100))}%` }}
        />
      </div>
    </div>
  );
}

function TrackAndEnvPicker({
  trackId,
  envId,
  carW,
  carB,
  laps,
  onTrackChange,
  onEnvChange,
  onCarWChange,
  onCarBChange,
  onLapsChange,
  onOpenShowroom,
  carWLabel = "Your Car (P1)",
  carBLabel = "Rival / P2 Car",
  compact = false,
}: {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  carW: RaceCarId;
  carB: RaceCarId;
  laps: number;
  onTrackChange: (next: RaceTrackId) => void;
  onEnvChange: (next: RaceEnvId) => void;
  onCarWChange: (next: RaceCarId) => void;
  onCarBChange: (next: RaceCarId) => void;
  onLapsChange: (next: number) => void;
  onOpenShowroom?: () => void;
  carWLabel?: string;
  carBLabel?: string;
  compact?: boolean;
}) {
  const carSlots = [
    {
      key: "w" as const,
      label: carWLabel,
      selected: carW,
      onChange: onCarWChange,
      accent: "cyan" as const,
    },
    {
      key: "b" as const,
      label: carBLabel,
      selected: carB,
      onChange: onCarBChange,
      accent: "rose" as const,
    },
  ];

  return (
    <div className={compact ? "mt-5 space-y-3" : "mt-7 space-y-4"}>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
            Circuit Map
          </span>
          <span className="font-mono text-[10px] text-white/40">
            {Math.round(RACE_TRACK_HALF_WIDTH * 2)}m wide roads
          </span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {RACE_TRACK_LIST.map((track) => {
            const active = track.id === trackId;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  playUiClick();
                  onTrackChange(track.id);
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-cyan-300/70 bg-cyan-400/12 shadow-[0_0_24px_rgba(34,211,238,0.14)]"
                    : "border-white/12 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
                }`}
              >
                <svg
                  viewBox="0 0 100 100"
                  className="h-12 w-12 shrink-0 rounded-lg bg-black/40 p-1.5"
                  aria-hidden="true"
                >
                  <path
                    d={track.svgPath}
                    fill="none"
                    stroke={active ? "#22d3ee" : "#94a3b8"}
                    strokeWidth="7"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-white">
                      {track.name}
                    </span>
                    <span className="whitespace-nowrap rounded bg-white/10 px-1.5 py-0.5 font-mono text-[8px] uppercase text-white/70">
                      {track.difficulty} ·{" "}
                      {track.totalLength >= 1000
                        ? `${(track.totalLength / 1000).toFixed(1)} km`
                        : `${Math.round(track.totalLength)} m`}
                    </span>
                  </div>
                  {!compact && (
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-white/45">
                      {track.tagline}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
            World Environment
          </span>
          <span className="font-mono text-[10px] text-white/40">
            Outdoor sky &amp; shadows
          </span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {RACE_ENV_LIST.map((env) => {
            const active = env.id === envId;
            return (
              <button
                key={env.id}
                type="button"
                onClick={() => {
                  playUiClick();
                  onEnvChange(env.id);
                }}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-amber-300/70 bg-amber-400/12 shadow-[0_0_24px_rgba(251,191,36,0.12)]"
                    : "border-white/12 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
                }`}
              >
                <span
                  className="h-7 w-7 shrink-0 rounded-lg border border-white/20"
                  style={{
                    background: `linear-gradient(135deg, ${env.swatch[0]}, ${env.swatch[1]})`,
                  }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-white">
                      {env.name}
                    </span>
                  </div>
                  {!compact && (
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-white/45">
                      {env.tagline}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
            Car Garage
          </span>
          {onOpenShowroom ? (
            <button
              type="button"
              onClick={() => {
                playUiClick();
                onOpenShowroom();
              }}
              className="font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-300 transition hover:text-cyan-200"
            >
              Open 3D Showroom →
            </button>
          ) : (
            <span className="font-mono text-[10px] text-white/40">
              4 3D cars · distinct handling
            </span>
          )}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {carSlots.map((slot) => (
            <div
              key={slot.key}
              className="rounded-xl border border-white/10 bg-black/25 p-3"
            >
              <div className="mb-2 flex items-center justify-between">
                <span
                  className={`font-mono text-[10px] font-semibold uppercase tracking-[0.2em] ${
                    slot.accent === "cyan" ? "text-cyan-300" : "text-rose-300"
                  }`}
                >
                  {slot.label}
                </span>
                <span className="font-mono text-[9px] text-white/40">
                  {slot.key === "w" ? "Left grid slot" : "Right grid slot"}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SHOWROOM_CAR_LIST.map((car) => {
                  const active = car.id === slot.selected;
                  const activeStyle =
                    slot.accent === "cyan"
                      ? "border-cyan-300/70 bg-cyan-400/12 shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                      : "border-rose-300/70 bg-rose-400/12 shadow-[0_0_20px_rgba(251,113,133,0.12)]";
                  return (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => {
                        playUiClick();
                        slot.onChange(car.id);
                      }}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? activeStyle
                          : "border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-5 w-7 shrink-0 rounded-md border border-white/20"
                          style={{
                            background: `linear-gradient(135deg, ${car.swatch[0]}, ${car.swatch[1]})`,
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-white">
                            {car.name}
                          </div>
                          <div className="font-mono text-[8px] uppercase tracking-[0.14em] text-white/50">
                            {car.classLabel}
                          </div>
                        </div>
                      </div>
                      {!compact && (
                        <div className="mt-2 space-y-1">
                          <StatBar
                            label="SPD"
                            value={car.stats.speed}
                            accent={slot.accent}
                          />
                          <StatBar
                            label="ACC"
                            value={car.stats.accel}
                            accent={slot.accent}
                          />
                          <StatBar
                            label="GRP"
                            value={car.stats.grip}
                            accent={slot.accent}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
            Race Distance
          </span>
          <span className="font-mono text-[10px] text-white/40">
            Endurance lap count
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {RACE_LAP_OPTIONS.map((option) => {
            const active = option === laps;
            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  playUiClick();
                  onLapsChange(option);
                }}
                className={`rounded-xl border px-3 py-2 text-center font-mono text-xs font-bold transition ${
                  active
                    ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-200 shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                    : "border-white/12 bg-white/[0.03] text-white/70 hover:border-white/25 hover:bg-white/[0.06]"
                }`}
              >
                {option} Laps
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function RacingPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: RacingPageProps) {
  const [screen, setScreen] = useState<Screen>(
    initialInviteCode ? "menu" : "garage",
  );
  const [selectedTrack, setSelectedTrack] =
    useState<RaceTrackId>(DEFAULT_RACE_TRACK);
  const [selectedEnv, setSelectedEnv] = useState<RaceEnvId>(DEFAULT_RACE_ENV);
  const [selectedCarW, setSelectedCarW] =
    useState<RaceCarId>(DEFAULT_PLAYER_CAR);
  const [selectedCarB, setSelectedCarB] =
    useState<RaceCarId>(DEFAULT_RIVAL_CAR);
  const [selectedLaps, setSelectedLaps] = useState<number>(RACE_LAPS);
  const [guestCarB, setGuestCarB] = useState<RaceCarId | null>(null);
  const [splitStarted, setSplitStarted] = useState(false);
  const [practiceStarted, setPracticeStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [snapshot, setSnapshot] = useState<RaceSnapshot | null>(null);
  const [hostOrigin, setHostOrigin] = useState<string | null>(null);
  const [originDraft, setOriginDraft] = useState("");
  const [qrCodes, setQrCodes] = useState<{ w: string | null; b: string | null }>(
    { w: null, b: null },
  );
  const [practiceQr, setPracticeQr] = useState<string | null>(null);
  const [onlineWheelQr, setOnlineWheelQr] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const controlsRef = useRef<Record<RaceColor, RaceControl>>(neutralControls());
  const sourceRef = useRef<Record<RaceColor, ControlSource>>({
    w: "none",
    b: "none",
  });
  const keysRef = useRef(new Set<string>());
  const splitCreatedRef = useRef(false);
  const practiceCreatedRef = useRef(false);
  const onlineWheelCreatedRef = useRef(false);
  const onlineColorRef = useRef<RaceColor>("w");
  const splitStartedRef = useRef(false);
  const screenRef = useRef<Screen>("menu");
  const onlineSendRef = useRef<(payload: Record<string, unknown>) => void>(
    () => {},
  );

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    splitStartedRef.current = splitStarted;
  }, [splitStarted]);

  const setRelayControl = useCallback((color: RaceColor, payload: unknown) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[color] = { ...control, at: performance.now() };
    sourceRef.current[color] = "relay";
  }, []);

  const handleSplitRelayA = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.t === "race-input") setRelayControl("w", payload);
    },
    [setRelayControl],
  );
  const handleSplitRelayB = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.t === "race-input") setRelayControl("b", payload);
    },
    [setRelayControl],
  );

  const splitA = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: handleSplitRelayA,
  });
  const splitB = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: handleSplitRelayB,
  });
  const practiceWs = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: handleSplitRelayA,
  });
  const practiceUsingLocal = practiceWs.phase === "error";
  const practiceRelay = useLocalRaceRelay({
    enabled: screen === "practice" && practiceUsingLocal,
    onInput: (payload) => setRelayControl("w", payload),
  });
  const handleOnlineWheelRelay = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.t === "race-input") {
        setRelayControl(onlineColorRef.current, payload);
      }
    },
    [setRelayControl],
  );
  const onlineWheelWs = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onRelay: handleOnlineWheelRelay,
  });
  const onlineWheelUsingLocal = onlineWheelWs.phase === "error";
  const onlineWheelRelay = useLocalRaceRelay({
    enabled: screen === "online" && onlineWheelUsingLocal,
    onInput: (payload) => setRelayControl(onlineColorRef.current, payload),
  });

  const handleOnlineRelay = useCallback(
    (payload: Record<string, unknown>, from: "w" | "b") => {
      if (payload.t === "race-input" && from === "b") {
        setRelayControl("b", payload);
        return;
      }
      if (payload.t === "race-config" && from === "b") {
        if (isRaceCarId(payload.carId)) {
          setGuestCarB(payload.carId);
        }
        return;
      }
      if (payload.t === "race-snapshot" && from === "w") {
        const next = parseRaceSnapshot(payload.snapshot);
        if (next) setSnapshot(next);
        return;
      }
      if (payload.t === "race-rematch-request" && from === "b") {
        setSnapshot(null);
        setRaceKey((value) => value + 1);
        onlineSendRef.current({ t: "race-rematch" });
        return;
      }
      if (payload.t === "race-rematch" && from === "w") {
        setSnapshot(null);
        setRaceKey((value) => value + 1);
      }
    },
    [setRelayControl],
  );

  const online = useMultiplayer({
    localStream: null,
    dataRelay: true,
    onReady: () => {
      setLobbyOpen(false);
      setPendingInviteCode(null);
      onInviteCodeConsumed?.();
      setSnapshot(null);
      setGuestCarB(null);
      setScreen("online");
      setRaceKey((value) => value + 1);
    },
    onRelay: handleOnlineRelay,
  });
  const {
    phase,
    roomCode,
    color,
    peerName,
    peerConnected,
    error: multiplayerError,
    createRoom,
    joinRoom,
    leaveRoom,
    sendRelay,
  } = online;
  const createSplitRoomA = splitA.createRoom;
  const createSplitRoomB = splitB.createRoom;
  const createPracticeRoom = practiceWs.createRoom;
  const createOnlineWheelRoom = onlineWheelWs.createRoom;

  useEffect(() => {
    if (!initialInviteCode) return;
    const frame = window.requestAnimationFrame(() => {
      setPendingInviteCode(initialInviteCode);
      setLobbyOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialInviteCode]);

  useEffect(() => {
    onlineColorRef.current = color ?? "w";
  }, [color]);

  useEffect(() => {
    onlineSendRef.current = sendRelay;
  }, [sendRelay]);

  useEffect(() => {
    if (screen !== "online" || color !== "b") return;
    sendRelay({ t: "race-config", carId: selectedCarW });
  }, [color, peerConnected, raceKey, screen, selectedCarW, sendRelay]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/race-host")
      .then((response) => response.json())
      .then((data: { origin?: string }) => {
        if (!cancelled) {
          const origin =
            data.origin ??
            window.location.origin.replace("localhost", "127.0.0.1");
          setHostOrigin(origin);
          setOriginDraft(origin);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHostOrigin(window.location.origin);
          setOriginDraft(window.location.origin);
        }
      })
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (screen !== "split" || splitStarted || splitCreatedRef.current) return;
    if (!hostOrigin) return;
    splitCreatedRef.current = true;
    createSplitRoomA("Wheel 1");
    createSplitRoomB("Wheel 2");
  }, [
    createSplitRoomA,
    createSplitRoomB,
    hostOrigin,
    screen,
    splitStarted,
  ]);

  useEffect(() => {
    if (screen !== "split" || splitStarted) return;
    const codeW = splitA.roomCode;
    const codeB = splitB.roomCode;
    if (!codeW || !codeB || !hostOrigin) return;
    let cancelled = false;
    Promise.all([
      createQrDataUrl(
        `${hostOrigin}/race/wheel?room=${codeW}&player=1`,
      ),
      createQrDataUrl(
        `${hostOrigin}/race/wheel?room=${codeB}&player=2`,
      ),
    ])
      .then(([w, b]) => {
        if (!cancelled) {
          setQrCodes({ w, b });
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setQrError("Could not generate the QR codes.");
      });
    return () => {
      cancelled = true;
    };
  }, [hostOrigin, screen, splitA.roomCode, splitB.roomCode, splitStarted]);

  useEffect(() => {
    if (screen !== "practice" || practiceCreatedRef.current || !hostOrigin) return;
    practiceCreatedRef.current = true;
    createPracticeRoom("Wheel 1");
  }, [createPracticeRoom, hostOrigin, screen]);

  const practiceCode = practiceUsingLocal
    ? practiceRelay.code
    : practiceWs.roomCode;
  const practiceConnected = practiceUsingLocal
    ? practiceRelay.connected
    : practiceWs.peerConnected;
  const practiceError = practiceUsingLocal ? practiceRelay.error : null;

  useEffect(() => {
    if (screen !== "practice") return;
    if (!practiceCode || !hostOrigin) return;
    let cancelled = false;
    const wheelUrl = practiceUsingLocal
      ? `${hostOrigin}/race/wheel?room=${practiceCode}&player=1&local=1`
      : `${hostOrigin}/race/wheel?room=${practiceCode}&player=1`;
    createQrDataUrl(wheelUrl)
      .then((qr) => {
        if (!cancelled) {
          setPracticeQr(qr);
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setQrError("Could not generate the QR code.");
      });
    return () => {
      cancelled = true;
    };
  }, [hostOrigin, practiceCode, practiceUsingLocal, screen]);

  // Each player in an online 1v1 race gets their own personal phone-wheel QR
  // on their own screen so they can steer with their phone or keyboard.
  useEffect(() => {
    if (screen !== "online" || !color || !hostOrigin || onlineWheelCreatedRef.current) {
      return;
    }
    onlineWheelCreatedRef.current = true;
    createOnlineWheelRoom(color === "w" ? "Wheel 1" : "Wheel 2");
  }, [color, createOnlineWheelRoom, hostOrigin, screen]);

  const onlineWheelCode = onlineWheelUsingLocal
    ? onlineWheelRelay.code
    : onlineWheelWs.roomCode;
  const onlineWheelConnected = onlineWheelUsingLocal
    ? onlineWheelRelay.connected
    : onlineWheelWs.peerConnected;

  useEffect(() => {
    if (screen !== "online" || !color) return;
    if (!onlineWheelCode || !hostOrigin) return;
    let cancelled = false;
    const playerNum = color === "w" ? 1 : 2;
    const wheelUrl = onlineWheelUsingLocal
      ? `${hostOrigin}/race/wheel?room=${onlineWheelCode}&player=${playerNum}&local=1`
      : `${hostOrigin}/race/wheel?room=${onlineWheelCode}&player=${playerNum}`;
    createQrDataUrl(wheelUrl)
      .then((qr) => {
        if (!cancelled) {
          setOnlineWheelQr(qr);
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setQrError("Could not generate the QR code.");
      });
    return () => {
      cancelled = true;
    };
  }, [color, hostOrigin, onlineWheelCode, onlineWheelUsingLocal, screen]);

  useEffect(() => {
    if (
      screen === "garage" ||
      screen === "menu" ||
      screen === "six" ||
      (screen === "split" && !splitStarted) ||
      (screen === "practice" && !practiceStarted) ||
      (screen === "online" && !color)
    ) {
      return;
    }
    const active = true;
    const keys = keysRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Space",
        ].includes(event.code)
      ) {
        event.preventDefault();
      }
      keys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keys.delete(event.code);
    };
    const onBlur = () => keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const timer = window.setInterval(() => {
      if (!active) return;
      const now = performance.now();
      const update = (
        target: RaceColor,
        up: string[],
        down: string[],
        left: string[],
        right: string[],
      ) => {
        const hasUp = up.some((key) => keys.has(key));
        const hasDown = down.some((key) => keys.has(key));
        const hasLeft = left.some((key) => keys.has(key));
        const hasRight = right.some((key) => keys.has(key));
        const hasAny = hasUp || hasDown || hasLeft || hasRight;
        const relayDriven =
          screenRef.current === "split" ||
          screenRef.current === "practice" ||
          screenRef.current === "online";
        if (relayDriven) {
          if (!hasAny && sourceRef.current[target] === "relay") return;
          if (hasAny) sourceRef.current[target] = "keyboard";
        }
        const current = controlsRef.current[target];
        const desiredSteer = (hasRight ? 1 : 0) - (hasLeft ? 1 : 0);
        const steer =
          desiredSteer === 0
            ? current.steer * 0.62
            : current.steer + clamp(desiredSteer - current.steer, -0.34, 0.34);
        controlsRef.current[target] = {
          steer,
          throttle: hasUp ? 1 : 0,
          brake: hasDown,
          at: now,
        };
      };

      if (screenRef.current === "split") {
        update("w", ["KeyW"], ["KeyS"], ["KeyA"], ["KeyD"]);
        update(
          "b",
          ["ArrowUp"],
          ["ArrowDown"],
          ["ArrowLeft"],
          ["ArrowRight"],
        );
      } else if (screenRef.current === "practice") {
        update(
          "w",
          ["KeyW", "ArrowUp"],
          ["KeyS", "ArrowDown"],
          ["KeyA", "ArrowLeft"],
          ["KeyD", "ArrowRight"],
        );
      } else {
        const local =
          screenRef.current === "online" && color ? color : ("w" as const);
        update(
          local,
          ["KeyW", "ArrowUp"],
          ["KeyS", "ArrowDown"],
          ["KeyA", "ArrowLeft"],
          ["KeyD", "ArrowRight"],
        );
        if (screenRef.current === "online" && color === "b" && peerConnected) {
          const control = controlsRef.current[local];
          sendRelay({
            t: "race-input",
            steer: control.steer,
            throttle: control.throttle,
            brake: control.brake,
          });
        }
      }
    }, 33);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.clearInterval(timer);
      keys.clear();
    };
  }, [color, peerConnected, practiceStarted, screen, sendRelay, splitStarted]);

  function resetControls(): void {
    controlsRef.current = neutralControls();
    sourceRef.current = { w: "none", b: "none" };
    setSnapshot(null);
  }

  function resetRace(): void {
    resetControls();
    setRaceKey((value) => value + 1);
  }

  function startPractice(): void {
    setScreen("practice");
    setPracticeStarted(false);
    practiceCreatedRef.current = false;
    setPracticeQr(null);
    setQrError(null);
    practiceRelay.reset();
    resetRace();
  }

  function beginPracticeRace(): void {
    setPracticeStarted(true);
    resetRace();
  }

  function leavePractice(): void {
    practiceWs.leaveRoom();
    practiceCreatedRef.current = false;
    practiceRelay.reset();
    setPracticeStarted(false);
    setPracticeQr(null);
    setScreen("menu");
    resetControls();
  }

  function startSplit(): void {
    setScreen("split");
    setSplitStarted(false);
    splitCreatedRef.current = false;
    setQrCodes({ w: null, b: null });
    setQrError(null);
    resetRace();
  }

  function beginSplitRace(): void {
    setSplitStarted(true);
    resetRace();
  }

  function startOnline(): void {
    setGuestCarB(null);
    setLobbyOpen(true);
    setScreen("menu");
  }

  function startSix(): void {
    setScreen("six");
  }

  function closeLobby(): void {
    leaveRoom();
    onlineWheelWs.leaveRoom();
    onlineWheelCreatedRef.current = false;
    onlineWheelRelay.reset();
    setOnlineWheelQr(null);
    setGuestCarB(null);
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setLobbyOpen(false);
    setScreen("menu");
  }

  function leaveSplit(): void {
    splitA.leaveRoom();
    splitB.leaveRoom();
    splitCreatedRef.current = false;
    setSplitStarted(false);
    setScreen("menu");
    resetControls();
  }

  function handleExit(): void {
    splitA.leaveRoom();
    splitB.leaveRoom();
    practiceWs.leaveRoom();
    practiceCreatedRef.current = false;
    practiceRelay.reset();
    onlineWheelWs.leaveRoom();
    onlineWheelCreatedRef.current = false;
    onlineWheelRelay.reset();
    setOnlineWheelQr(null);
    leaveRoom();
    setGuestCarB(null);
    onExit();
  }

  function rematch(): void {
    if (screen === "online") {
      if (color === "w") {
        resetRace();
        sendRelay({ t: "race-rematch" });
      } else {
        sendRelay({ t: "race-rematch-request" });
      }
      return;
    }
    resetRace();
  }

  const onlineRole = color === "w" ? "host" : "guest";
  const onlinePlayer: RaceColor = color ?? "w";
  const onlineActive = screen === "online" && Boolean(color);
  const splitReady = splitA.peerConnected && splitB.peerConnected;

  if (screen === "garage") {
    return (
      <CarShowroom3D
        carW={selectedCarW}
        carB={selectedCarB}
        onCarWChange={setSelectedCarW}
        onCarBChange={setSelectedCarB}
        onContinue={() => setScreen("menu")}
        onExit={handleExit}
      />
    );
  }

  if (onlineActive) {
    return (
      <RacingArena
        key={`online-${raceKey}`}
        mode="online"
        role={onlineRole}
        playerColor={onlinePlayer}
        controlsRef={controlsRef}
        snapshot={snapshot}
        onSnapshot={
          onlineRole === "host"
            ? (next) => sendRelay({ t: "race-snapshot", snapshot: next })
            : undefined
        }
        raceKey={raceKey}
        trackId={selectedTrack}
        envId={selectedEnv}
        carW={onlineRole === "host" ? selectedCarW : DEFAULT_PLAYER_CAR}
        carB={
          onlineRole === "host"
            ? (guestCarB ?? DEFAULT_RIVAL_CAR)
            : selectedCarW
        }
        targetLaps={selectedLaps}
        opponentName={peerName ?? "Opponent"}
        onExit={handleExit}
        onRematch={rematch}
        online={{
          roomCode,
          connected: peerConnected,
          onLeave: handleExit,
        }}
        phone={{
          connected: onlineWheelConnected,
          roomCode: onlineWheelCode,
          qr: onlineWheelQr,
        }}
      />
    );
  }

  if (screen === "split" && splitStarted) {
    return (
      <RacingArena
        key={`split-${raceKey}`}
        mode="split"
        role="host"
        playerColor="w"
        controlsRef={controlsRef}
        raceKey={raceKey}
        trackId={selectedTrack}
        envId={selectedEnv}
        carW={selectedCarW}
        carB={selectedCarB}
        targetLaps={selectedLaps}
        opponentName="Player 2"
        onExit={handleExit}
        onRematch={rematch}
      />
    );
  }

  if (screen === "practice" && practiceStarted) {
    return (
      <RacingArena
        key={`practice-${raceKey}`}
        mode="practice"
        role="practice"
        playerColor="w"
        controlsRef={controlsRef}
        raceKey={raceKey}
        trackId={selectedTrack}
        envId={selectedEnv}
        carW={selectedCarW}
        carB={selectedCarB}
        targetLaps={selectedLaps}
        opponentName="AI"
        onExit={handleExit}
        onRematch={rematch}
        phone={{
          connected: practiceConnected,
          roomCode: practiceCode,
          qr: practiceQr,
        }}
      />
    );
  }

  if (screen === "practice") {
    const code = practiceCode;
    const connected = practiceConnected;
    return (
      <div className="min-h-full sentio-bg px-4 py-6 text-zinc-100 light:text-foreground sm:px-8">
        <div className="mx-auto max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleExit}>
                ← All Games
              </Button>
              <Button variant="ghost" size="sm" onClick={leavePractice}>
                Modes
              </Button>
            </div>
            <Badge variant="accent" className="font-mono text-[10px]">
              Practice · phone wheel
            </Badge>
          </div>

          <div className="mt-6 text-center">
            <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-amber-300/80">
              Solo vs AI
            </p>
            <h1 className="mt-2 text-4xl font-black tracking-tight text-white lg:text-5xl light:text-stone-900">
              Scan to race the bot
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-white/55 light:text-stone-600">
              Turn your phone into a steering wheel with gas and brake. Both the
              phone and this screen must be on the same Wi-Fi. You can also
              start with the keyboard — W/S/A/D or the arrow keys.
            </p>
          </div>

          <div className="mx-auto mt-6 max-w-md rounded-2xl border border-amber-400/30 bg-amber-400/[0.04] p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/45">
                  Player 1
                </div>
                <div className="text-lg font-bold text-white">Your car</div>
              </div>
              <Badge variant={connected ? "success" : "warning"}>
                {connected
                  ? "Phone connected"
                  : "Waiting for phone"}
              </Badge>
            </div>

            <div className="mt-4 flex flex-col items-center gap-3">
              {practiceQr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={practiceQr}
                  alt="QR code for the phone steering wheel"
                  className="h-52 w-52 rounded-xl border border-white/20 bg-white p-2 shadow-2xl"
                />
              ) : (
                <div className="flex h-52 w-52 items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/30 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
                  {code ? "Building QR…" : "Creating room…"}
                </div>
              )}
              <div className="text-center">
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
                  Room code
                </div>
                <div className="font-mono text-2xl font-black tracking-[0.28em] text-white">
                  {code ?? "—"}
                </div>
              </div>
            </div>
          </div>

          {qrError && (
            <p className="mt-3 text-center text-xs text-rose-300">{qrError}</p>
          )}
          {practiceError && (
            <div className="mt-3 text-center text-xs text-rose-300">
              {practiceError}
              <button
                type="button"
                className="ml-2 underline decoration-dotted"
                onClick={() => {
                  practiceCreatedRef.current = true;
                  practiceWs.createRoom("Wheel 1");
                  practiceRelay.reset();
                }}
              >
                Retry room
              </button>
            </div>
          )}

          <TrackAndEnvPicker
            trackId={selectedTrack}
            envId={selectedEnv}
            carW={selectedCarW}
            carB={selectedCarB}
            laps={selectedLaps}
            onTrackChange={setSelectedTrack}
            onEnvChange={setSelectedEnv}
            onCarWChange={setSelectedCarW}
            onCarBChange={setSelectedCarB}
            onLapsChange={setSelectedLaps}
            onOpenShowroom={() => setScreen("garage")}
            carWLabel="Your Car"
            carBLabel="AI Rival Car"
            compact
          />

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Button
              variant="accent"
              disabled={!connected}
              onClick={beginPracticeRace}
              className="min-w-44"
            >
              Start race
            </Button>
            <Button variant="outline" onClick={beginPracticeRace}>
              Start with keyboard only
            </Button>
          </div>
          <p className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
            {connected
              ? "Phone connected — ready to race"
              : "Start becomes available when your phone connects"}
          </p>

          <div className="mx-auto mt-4 flex max-w-xl flex-col items-center gap-1">
            <label className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">
                Controller host
              </span>
              <input
                value={originDraft}
                onChange={(event) => setOriginDraft(event.target.value)}
                onBlur={() => {
                  const next = originDraft.trim().replace(/\/+$/, "");
                  if (next) setHostOrigin(next);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    const next = originDraft.trim().replace(/\/+$/, "");
                    if (next) setHostOrigin(next);
                  }
                }}
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent text-right font-mono text-[10px] text-white/60 outline-none"
                aria-label="Controller host URL"
              />
            </label>
            <p className="text-center font-mono text-[9px] uppercase tracking-[0.16em] text-white/25">
              Wrong address? Use your Mac&apos;s LAN IP, then scan again.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (screen === "split") {
    return (
      <div className="min-h-full sentio-bg px-4 py-6 text-zinc-100 light:text-foreground sm:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleExit}>
                ← All Games
              </Button>
              <Button variant="ghost" size="sm" onClick={leaveSplit}>
                Modes
              </Button>
            </div>
            <Badge variant="accent" className="font-mono text-[10px]">
              Split screen · 2 QR wheels
            </Badge>
          </div>

          <div className="mt-6 text-center">
            <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-300/70">
              Two phones · one screen
            </p>
            <h1 className="mt-2 text-4xl font-black tracking-tight text-white lg:text-5xl light:text-stone-900">
              Scan to drive
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-white/55 light:text-stone-600">
              Each phone becomes a steering wheel with gas and brake. Both
              devices must be on the same Wi-Fi as this screen. You can also
              start with the keyboard — W/S/A/D for P1, arrow keys for P2.
            </p>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {(["w", "b"] as const).map((side) => {
              const hook = side === "w" ? splitA : splitB;
              const connected = hook.peerConnected;
              const code = hook.roomCode;
              const qr = qrCodes[side];
              return (
                <div
                  key={side}
                  className={`rounded-2xl border p-4 ${
                    connected
                      ? side === "w"
                        ? "border-cyan-400/50 bg-cyan-400/5"
                        : "border-rose-400/50 bg-rose-400/5"
                      : "border-white/12 bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/45">
                        {side === "w" ? "Player 1" : "Player 2"}
                      </div>
                      <div className="text-lg font-bold text-white">
                        {side === "w" ? "Cyan car" : "Rose car"}
                      </div>
                    </div>
                    <Badge variant={connected ? "success" : "warning"}>
                      {connected ? hook.peerName ?? "Connected" : "Waiting for phone"}
                    </Badge>
                  </div>

                  <div className="mt-4 flex flex-col items-center gap-3">
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr}
                        alt={`QR code for Player ${side === "w" ? 1 : 2}`}
                        className="h-52 w-52 rounded-xl border border-white/20 bg-white p-2 shadow-2xl"
                      />
                    ) : (
                      <div className="flex h-52 w-52 items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/30 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
                        {code ? "Building QR…" : "Creating room…"}
                      </div>
                    )}
                    <div className="text-center">
                      <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
                        Room code
                      </div>
                      <div className="font-mono text-2xl font-black tracking-[0.28em] text-white">
                        {code ?? "—"}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {qrError && (
            <p className="mt-3 text-center text-xs text-rose-300">{qrError}</p>
          )}
          {(splitA.error || splitB.error) && (
            <div className="mt-3 text-center text-xs text-rose-300">
              {splitA.error ?? splitB.error}
              <button
                type="button"
                className="ml-2 underline decoration-dotted"
                onClick={() => {
                  splitCreatedRef.current = true;
                  splitA.createRoom("Wheel 1");
                  splitB.createRoom("Wheel 2");
                }}
              >
                Retry rooms
              </button>
            </div>
          )}

          <TrackAndEnvPicker
            trackId={selectedTrack}
            envId={selectedEnv}
            carW={selectedCarW}
            carB={selectedCarB}
            laps={selectedLaps}
            onTrackChange={setSelectedTrack}
            onEnvChange={setSelectedEnv}
            onCarWChange={setSelectedCarW}
            onCarBChange={setSelectedCarB}
            onLapsChange={setSelectedLaps}
            onOpenShowroom={() => setScreen("garage")}
            carWLabel="Player 1 Car"
            carBLabel="Player 2 Car"
            compact
          />

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Button
              variant="accent"
              disabled={!splitReady}
              onClick={beginSplitRace}
              className="min-w-44"
            >
              Start race
            </Button>
            <Button variant="outline" onClick={beginSplitRace}>
              Start with keyboard only
            </Button>
          </div>
          <p className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
            {splitReady
              ? "Both wheels connected — ready to race"
              : "Start becomes available when both phones connect"}
          </p>
          <div className="mx-auto mt-4 flex max-w-xl flex-col items-center gap-1">
            <label className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.18em] text-white/35">
                Controller host
              </span>
              <input
                value={originDraft}
                onChange={(event) => setOriginDraft(event.target.value)}
                onBlur={() => {
                  const next = originDraft.trim().replace(/\/+$/, "");
                  if (next) setHostOrigin(next);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    const next = originDraft.trim().replace(/\/+$/, "");
                    if (next) setHostOrigin(next);
                  }
                }}
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent text-right font-mono text-[10px] text-white/60 outline-none"
                aria-label="Controller host URL"
              />
            </label>
            <p className="text-center font-mono text-[9px] uppercase tracking-[0.16em] text-white/25">
              Wrong address? Use your Mac&apos;s LAN IP, then scan again.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (screen === "six") {
    return (
      <SixRacePage
        trackId={selectedTrack}
        envId={selectedEnv}
        targetLaps={selectedLaps}
        onExit={() => setScreen("menu")}
      />
    );
  }

  return (
    <div className="relative min-h-full overflow-hidden sentio-bg px-4 py-8 text-zinc-100 sm:px-8 light:text-foreground">
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-20"
        style={{ backgroundImage: "url(/minigames/racing.svg)" }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(34,211,238,0.12),transparent_40%),linear-gradient(90deg,rgba(5,7,15,0.96),rgba(5,7,15,0.55))]" />

      <div className="relative mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onExit}>
            ← All Games
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              playUiClick();
              setScreen("garage");
            }}
          >
            ← 3D Car Showroom
          </Button>
        </div>
        <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-300/70">
              1v1 · Arcade racing
            </p>
            <h1 className="mt-2 text-5xl font-black tracking-tight text-white lg:text-6xl light:text-stone-900">
              Neon Grand Prix
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/60 light:text-stone-600">
              {selectedLaps} laps around expanded high-speed circuits, two
              cars, one checkered flag. Drive with a phone steering wheel on
              split screen, race a friend on two devices, or take on the AI.
              The host owns the physics.
            </p>
          </div>
          <Badge variant="accent" className="font-mono text-[10px]">
            {selectedLaps} laps · 2 players
          </Badge>
        </div>

        <TrackAndEnvPicker
          trackId={selectedTrack}
          envId={selectedEnv}
          carW={selectedCarW}
          carB={selectedCarB}
          laps={selectedLaps}
          onTrackChange={setSelectedTrack}
          onEnvChange={setSelectedEnv}
          onCarWChange={setSelectedCarW}
          onCarBChange={setSelectedCarB}
          onLapsChange={setSelectedLaps}
          onOpenShowroom={() => setScreen("garage")}
          carWLabel="Your Car (P1)"
          carBLabel="P2 / AI Car"
        />

        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={startSplit}
            className="group rounded-2xl border border-cyan-400/30 bg-cyan-400/[0.07] p-5 text-left transition hover:-translate-y-0.5 hover:border-cyan-300/60 hover:bg-cyan-400/10"
          >
            <div className="flex items-center justify-between">
              <span className="text-3xl">📱</span>
              <span className="rounded-full border border-cyan-300/25 px-2 py-0.5 text-[9px] uppercase tracking-[0.18em] text-cyan-200">
                Local
              </span>
            </div>
            <div className="mt-4 text-lg font-bold text-white">
              Split Screen + QR Wheels
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Two phone steering wheels, two camera views on this screen. Scan
              one QR with each phone.
            </p>
          </button>

          <button
            type="button"
            onClick={startSix}
            className="group rounded-2xl border border-emerald-400/30 bg-emerald-400/[0.06] p-5 text-left transition hover:-translate-y-0.5 hover:border-emerald-300/60 hover:bg-emerald-400/10"
          >
            <div className="flex items-center justify-between">
              <span className="text-3xl">🏁</span>
              <span className="rounded-full border border-emerald-300/25 px-2 py-0.5 text-[9px] uppercase tracking-[0.18em] text-emerald-200">
                6P Party
              </span>
            </div>
            <div className="mt-4 text-lg font-bold text-white">
              Six-Player Grid
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Six phones, six views on this screen. Scan, enable gyro, tap Ready
              — empty seats are filled by the AI.
            </p>
          </button>

          <button
            type="button"
            onClick={startOnline}
            className="group rounded-2xl border border-rose-400/30 bg-rose-400/[0.06] p-5 text-left transition hover:-translate-y-0.5 hover:border-rose-300/60 hover:bg-rose-400/10"
          >
            <div className="flex items-center justify-between">
              <span className="text-3xl">🌐</span>
              <span className="rounded-full border border-rose-300/25 px-2 py-0.5 text-[9px] uppercase tracking-[0.18em] text-rose-200">
                Online
              </span>
            </div>
            <div className="mt-4 text-lg font-bold text-white">
              Two Devices
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Create a room, share the code, and each player gets a full-screen
              chase camera and keyboard or touch controls.
            </p>
          </button>

          <button
            type="button"
            onClick={startPractice}
            className="group rounded-2xl border border-white/12 bg-white/[0.03] p-5 text-left transition hover:-translate-y-0.5 hover:border-amber-300/40 hover:bg-amber-400/[0.06]"
          >
            <div className="flex items-center justify-between">
              <span className="text-3xl">🤖</span>
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.18em] text-white/50">
                Solo
              </span>
            </div>
            <div className="mt-4 text-lg font-bold text-white">
              Practice vs AI
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Learn the racing line against a clean AI driver. Scan a QR to
              steer from your phone, or use W/S/A/D and the arrow keys.
            </p>
          </button>
        </div>

        <div className="mt-6 rounded-xl border border-white/10 bg-black/30 p-4 text-xs leading-relaxed text-white/45">
          <span className="font-semibold text-white/65">Controls:</span> W or ↑
          accelerates, S or ↓ brakes, A/D or ←/→ steer. On the phone wheel,
          drag the rim to steer and hold GAS/BRAKE with your other thumb.
        </div>
      </div>

      <MultiplayerLobby
        open={lobbyOpen}
        initialCode={pendingInviteCode}
        gameId="racing"
        phase={phase}
        roomCode={roomCode}
        color={color}
        peerName={peerName}
        error={multiplayerError}
        defaultName={defaultName}
        onCreate={createRoom}
        onJoin={joinRoom}
        onLeave={closeLobby}
        onClose={closeLobby}
      />
    </div>
  );
}
