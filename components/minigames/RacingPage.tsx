"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import CarShowroom3D from "@/components/minigames/CarShowroom3D";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
import RaceJoinRoom from "@/components/minigames/RaceJoinRoom";
import RacingArena from "@/components/minigames/RacingArena";
import SixRacePage from "@/components/minigames/SixRacePage";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import { useLocalRaceRelay } from "@/hooks/useLocalRaceRelay";
import {
  DEFAULT_PLAYER_CAR,
  DEFAULT_RIVAL_CAR,
  SHOWROOM_CAR_LIST,
  isRaceCarId,
  resolveRaceCar,
  type RaceCarId,
} from "@/lib/racingCars";
import {
  DEFAULT_RACE_ENV,
  RACE_ENV_LIST,
  resolveRaceEnv,
  type RaceEnvId,
} from "@/lib/racingEnvironments";
import { preloadRaceMap } from "@/lib/racingMapGlb";
import {
  DEFAULT_RACE_TRACK,
  RACE_LAPS,
  RACE_LAP_OPTIONS,
  RACE_TRACK_HALF_WIDTH,
  RACE_TRACK_LIST,
  RACE_TRACKS,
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

type Screen =
  | "garage"
  | "menu"
  | "practice"
  | "split"
  | "online"
  | "online-setup"
  | "join"
  | "six";
type ControlSource = "none" | "keyboard" | "relay";

type WheelStatus = {
  connected: boolean;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
};

const EMPTY_WHEEL_STATUS: WheelStatus = {
  connected: false,
  ready: false,
  gyro: false,
  gyroReady: false,
};

const RACE_MODE_TILES = [
  {
    id: "split",
    title: "Split Screen",
    tag: "Local",
    description: "Two phone wheels, two views on this screen.",
    icon: "📱",
    accent: "#22d3ee",
  },
  {
    id: "online",
    title: "Host Online",
    tag: "2P Online",
    description: "Invite a friend. Both drivers scan wheel QRs.",
    icon: "🌐",
    accent: "#fb7185",
  },
  {
    id: "six",
    title: "Six-Player Grid",
    tag: "Party",
    description: "Six phones, six views. Empty seats race as AI.",
    icon: "🏁",
    accent: "#34d399",
  },
  {
    id: "practice",
    title: "Practice Run",
    tag: "Solo",
    description: "Learn the racing line against the AI.",
    icon: "🤖",
    accent: "#fbbf24",
  },
] as const;

type RaceModeId = (typeof RACE_MODE_TILES)[number]["id"];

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

function RaceWheelCard({
  title,
  subtitle,
  accent,
  qr,
  code,
  connected,
  ready,
  gyro,
  gyroReady,
  isSelf,
  carId,
  onCarChange,
}: {
  title: string;
  subtitle: string;
  accent: "cyan" | "rose";
  qr: string | null;
  code: string | null;
  connected: boolean;
  ready: boolean;
  gyro: boolean;
  gyroReady: boolean;
  isSelf: boolean;
  carId?: RaceCarId | null;
  onCarChange?: (next: RaceCarId) => void;
}) {
  const carSpec = carId ? resolveRaceCar(carId) : null;
  const activeCarClass =
    accent === "cyan"
      ? "border-cyan-300/70 bg-cyan-400/12"
      : "border-rose-300/70 bg-rose-400/12";
  const accentText = accent === "cyan" ? "text-cyan-300" : "text-rose-300";
  const border = ready
    ? accent === "cyan"
      ? "border-cyan-400/55 bg-cyan-400/[0.06]"
      : "border-rose-400/55 bg-rose-400/[0.06]"
    : connected
      ? "border-amber-400/40 bg-amber-400/[0.04]"
      : "border-white/12 bg-white/[0.03]";
  const statusLabel = ready
    ? gyro
      ? "Gyro ready"
      : "Wheel ready"
    : connected
      ? "Tap Ready on phone"
      : "Waiting for phone";
  const statusVariant = ready ? "success" : connected ? "warning" : "outline";

  return (
    <div className={`rounded-2xl border p-4 ${border}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/45">
            {title}
          </div>
          <div className={`mt-0.5 text-lg font-bold ${accentText}`}>
            {subtitle}
          </div>
        </div>
        <Badge variant={statusVariant}>{statusLabel}</Badge>
      </div>

      <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {isSelf || qr ? (
          <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white p-1.5 shadow-xl">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qr}
                alt="QR code for your phone wheel"
                className="h-full w-full rounded-lg"
              />
            ) : (
              <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                {connected ? "Wheel connected" : "Building QR…"}
              </span>
            )}
          </div>
        ) : (
          <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl border border-dashed border-white/15 bg-black/30 p-3 text-center">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">
              {connected ? "Wheel linked" : "They scan their own QR"}
            </span>
          </div>
        )}
        <div className="min-w-0 text-center sm:text-left">
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
            Controller code
          </div>
          <div className="font-mono text-2xl font-black tracking-[0.22em] text-white">
            {code ?? "—"}
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${
                connected
                  ? "border-emerald-300/35 bg-emerald-400/10 text-emerald-200"
                  : "border-white/15 bg-white/5 text-white/45"
              }`}
            >
              {connected ? "Phone linked" : "Phone offline"}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${
                gyro && gyroReady
                  ? "border-cyan-300/35 bg-cyan-400/10 text-cyan-200"
                  : "border-white/15 bg-white/5 text-white/45"
              }`}
            >
              {!connected
                ? "No wheel yet"
                : gyro && gyroReady
                  ? "Gyro calibrated"
                  : gyro
                    ? "Calibrate gyro"
                    : "Wheel mode"}
            </span>
          </div>
          <p className="mt-2 max-w-[15rem] text-[11px] leading-relaxed text-white/45">
            {isSelf
              ? "Choose a car, scan this with your phone, enable tilt steering, calibrate while level, then tap Ready."
              : ready
                ? "Your opponent is ready for the start."
                : connected
                  ? "Your opponent is picking a car and setting up their wheel."
                  : "Waiting for your opponent to scan their own QR."}
          </p>
        </div>
      </div>

      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
            Car
          </span>
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/30">
            {onCarChange
              ? "Tap to switch"
              : carSpec
                ? carSpec.classLabel
                : "Choosing…"}
          </span>
        </div>
        {onCarChange ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {SHOWROOM_CAR_LIST.map((car) => {
              const active = car.id === carId;
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => {
                    playUiClick();
                    onCarChange(car.id);
                  }}
                  className={`rounded-lg border p-2 text-left transition ${
                    active
                      ? activeCarClass
                      : "border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]"
                  }`}
                >
                  <span
                    className="block h-4 w-full rounded border border-white/15"
                    style={{
                      background: `linear-gradient(135deg, ${car.swatch[0]}, ${car.swatch[1]})`,
                    }}
                  />
                  <span className="mt-1 block truncate text-[10px] font-bold text-white">
                    {car.name}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/25 px-2.5 py-2">
            {carSpec ? (
              <>
                <span
                  className="h-5 w-8 shrink-0 rounded-md border border-white/20"
                  style={{
                    background: `linear-gradient(135deg, ${carSpec.swatch[0]}, ${carSpec.swatch[1]})`,
                  }}
                />
                <span className="min-w-0 truncate text-xs font-bold text-white">
                  {carSpec.name}
                </span>
              </>
            ) : (
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
                Opponent is choosing…
              </span>
            )}
          </div>
        )}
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
            Sky, shadows &amp; 3D maps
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
                    {env.mapUrl && (
                      <span className="shrink-0 rounded border border-cyan-300/30 bg-cyan-400/10 px-1 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-cyan-200">
                        3D map
                      </span>
                    )}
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
    initialInviteCode ? "join" : "garage",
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
  const [peerHostCar, setPeerHostCar] = useState<RaceCarId | null>(null);
  const [splitStarted, setSplitStarted] = useState(false);
  const [practiceStarted, setPracticeStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [modeFocus, setModeFocus] = useState<RaceModeId>("online");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lobbyOpen, setLobbyOpen] = useState(false);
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
  const [onlineWheelStatus, setOnlineWheelStatus] =
    useState<WheelStatus>(EMPTY_WHEEL_STATUS);
  const [peerWheelStatus, setPeerWheelStatus] =
    useState<WheelStatus | null>(null);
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

  // Warm imported 3D maps while the player is still browsing the garage so
  // the race does not hitch when the map appears.
  useEffect(() => {
    const env = resolveRaceEnv(selectedEnv);
    if (!env.mapUrl) return;
    const track = RACE_TRACKS[selectedTrack];
    preloadRaceMap(env.mapUrl, {
      trackId: selectedTrack,
      trackExtent: track.maxExtent,
      mapScale: env.mapScale,
      rotation: env.mapRotation,
      yOffset: env.mapYOffset,
    });
  }, [selectedTrack, selectedEnv]);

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
    persistName: false,
    onRelay: handleSplitRelayA,
  });
  const splitB = useMultiplayer({
    localStream: null,
    dataRelay: true,
    persistName: false,
    onRelay: handleSplitRelayB,
  });
  const practiceWs = useMultiplayer({
    localStream: null,
    dataRelay: true,
    persistName: false,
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
        return;
      }
      if (payload.t === "race-controller-status") {
        setOnlineWheelStatus({
          connected: true,
          ready: payload.ready === true,
          gyro: payload.gyro === true,
          gyroReady: payload.gyroReady === true,
        });
      }
    },
    [setRelayControl],
  );
  const onlineWheelWs = useMultiplayer({
    localStream: null,
    dataRelay: true,
    persistName: false,
    onRelay: handleOnlineWheelRelay,
  });
  const onlineWheelUsingLocal = onlineWheelWs.phase === "error";
  const onlineWheelRelay = useLocalRaceRelay({
    enabled:
      (screen === "online" || screen === "online-setup") &&
      onlineWheelUsingLocal,
    onInput: (payload) => setRelayControl(onlineColorRef.current, payload),
  });

  const handleOnlineRelay = useCallback(
    (payload: Record<string, unknown>, from: "w" | "b") => {
      if (payload.t === "race-input" && from === "b") {
        setRelayControl("b", payload);
        return;
      }
      if (payload.t === "race-controller-status") {
        setPeerWheelStatus({
          connected: payload.connected === true,
          ready: payload.ready === true,
          gyro: payload.gyro === true,
          gyroReady: payload.gyroReady === true,
        });
        if (isRaceCarId(payload.carId)) {
          if (from === "b") setGuestCarB(payload.carId);
          else setPeerHostCar(payload.carId);
        }
        return;
      }
      if (payload.t === "race-start" && from === "w") {
        controlsRef.current = neutralControls();
        sourceRef.current = { w: "none", b: "none" };
        setSnapshot(null);
        setRaceKey((value) => value + 1);
        setScreen("online");
        return;
      }
      if (payload.t === "race-config") {
        if (isRaceCarId(payload.carId)) {
          if (from === "b") setGuestCarB(payload.carId);
          else setPeerHostCar(payload.carId);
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
      setPeerHostCar(null);
      setOnlineWheelStatus(EMPTY_WHEEL_STATUS);
      setPeerWheelStatus(null);
      setScreen((current) => (current === "online" ? "online" : "online-setup"));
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
      setLobbyOpen(false);
      setScreen("join");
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
    if ((screen !== "online" && screen !== "online-setup") || color !== "b") {
      return;
    }
    sendRelay({ t: "race-config", carId: selectedCarW });
  }, [color, peerConnected, raceKey, screen, selectedCarW, sendRelay]);

  useEffect(() => {
    if ((screen !== "online" && screen !== "online-setup") || color !== "w") {
      return;
    }
    if (!peerConnected) return;
    sendRelay({ t: "race-config", carId: selectedCarW });
  }, [color, peerConnected, screen, selectedCarW, sendRelay]);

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
    if (
      (screen !== "online" && screen !== "online-setup") ||
      !color ||
      !hostOrigin ||
      onlineWheelCreatedRef.current
    ) {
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
  const localWheelReady =
    onlineWheelConnected &&
    (onlineWheelUsingLocal || onlineWheelStatus.ready);
  const peerWheelReady = Boolean(
    peerConnected && peerWheelStatus?.connected && peerWheelStatus.ready,
  );
  const bothWheelsReady = localWheelReady && peerWheelReady;
  const peerCarChosen = color === "w" ? Boolean(guestCarB) : Boolean(peerHostCar);
  const canStartOnline = bothWheelsReady && peerCarChosen;

  useEffect(() => {
    if (screen !== "online" && screen !== "online-setup") return;
    if (!color || peerConnected) return;
    const frame = window.requestAnimationFrame(() =>
      setPeerWheelStatus(null),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [color, peerConnected, screen]);

  useEffect(() => {
    if (screen !== "online-setup" || !color || !peerConnected) return;
    const payload = {
      t: "race-controller-status",
      connected: onlineWheelConnected,
      ready: localWheelReady,
      gyro: onlineWheelStatus.gyro,
      gyroReady: onlineWheelStatus.gyroReady,
      carId: selectedCarW,
    };
    sendRelay(payload);
    const timer = window.setInterval(() => sendRelay(payload), 1500);
    return () => window.clearInterval(timer);
  }, [
    color,
    localWheelReady,
    onlineWheelConnected,
    onlineWheelStatus.gyro,
    onlineWheelStatus.gyroReady,
    peerConnected,
    screen,
    selectedCarW,
    sendRelay,
  ]);

  useEffect(() => {
    if (onlineWheelConnected) return;
    const frame = window.requestAnimationFrame(() =>
      setOnlineWheelStatus(EMPTY_WHEEL_STATUS),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [onlineWheelConnected]);

  useEffect(() => {
    if (screen !== "online" && screen !== "online-setup") return;
    if (!color) return;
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
      screen === "join" ||
      screen === "online-setup" ||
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
    setPeerHostCar(null);
    setLobbyOpen(true);
    setScreen("menu");
  }

  function startJoin(): void {
    playUiClick();
    setGuestCarB(null);
    setPeerHostCar(null);
    setLobbyOpen(false);
    setPendingInviteCode(null);
    setScreen("join");
  }

  function joinOnlineRoom(code: string, name: string): void {
    setGuestCarB(null);
    setPeerHostCar(null);
    setLobbyOpen(false);
    setPendingInviteCode(null);
    joinRoom(code, name);
  }

  function backFromJoin(): void {
    leaveRoom();
    onlineWheelWs.leaveRoom();
    onlineWheelCreatedRef.current = false;
    onlineWheelRelay.reset();
    setOnlineWheelQr(null);
    setOnlineWheelStatus(EMPTY_WHEEL_STATUS);
    setPeerWheelStatus(null);
    setGuestCarB(null);
    setPeerHostCar(null);
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setScreen("menu");
  }

  function beginOnlineRace(): void {
    if (color !== "w" || !canStartOnline) return;
    sendRelay({ t: "race-start" });
    resetRace();
    setScreen("online");
  }

  function startSix(): void {
    setScreen("six");
  }

  function startMode(mode: RaceModeId): void {
    setSettingsOpen(false);
    if (mode === "split") startSplit();
    else if (mode === "online") startOnline();
    else if (mode === "six") startSix();
    else startPractice();
  }

  function closeLobby(): void {
    leaveRoom();
    onlineWheelWs.leaveRoom();
    onlineWheelCreatedRef.current = false;
    onlineWheelRelay.reset();
    setOnlineWheelQr(null);
    setOnlineWheelStatus(EMPTY_WHEEL_STATUS);
    setPeerWheelStatus(null);
    setGuestCarB(null);
    setPeerHostCar(null);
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
    setOnlineWheelStatus(EMPTY_WHEEL_STATUS);
    setPeerWheelStatus(null);
    leaveRoom();
    setGuestCarB(null);
    setPeerHostCar(null);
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

  if (screen === "join") {
    return (
      <RaceJoinRoom
        key={pendingInviteCode ?? "manual-join"}
        initialCode={pendingInviteCode}
        defaultName={defaultName}
        hostOrigin={hostOrigin ?? ""}
        phase={phase}
        error={multiplayerError}
        onJoinTwoPlayer={joinOnlineRoom}
        onBack={backFromJoin}
      />
    );
  }

  if (screen === "online-setup" && color) {
    const isHost = color === "w";
    const trackName =
      RACE_TRACK_LIST.find((track) => track.id === selectedTrack)?.name ??
      selectedTrack;
    const accent = isHost ? "#22d3ee" : "#fb7185";
    return (
      <RaceConsoleFrame
        eyebrow={`Online 2P · ${isHost ? "Player 1" : "Player 2"}`}
        title="Wheel Check-In"
        subtitle="Choose a car, scan your wheel QR, calibrate tilt, and tap Ready. The host starts only when every driver is ready."
        accent={accent}
        statusLabel={`Room ${roomCode ?? "—"}`}
        statusTone={canStartOnline ? "success" : "info"}
        backLabel="Leave room"
        onBack={closeLobby}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={handleExit}
            className="border-white/20 bg-black/30 text-white/75 hover:bg-white/10 hover:text-white"
          >
            All Games
          </Button>
        }
      >
        <div className="grid flex-1 gap-4 lg:grid-cols-[1fr_auto_1fr] lg:items-stretch">
          <RaceWheelCard
            title="You"
            subtitle={isHost ? "Cyan car" : "Rose car"}
            accent={isHost ? "cyan" : "rose"}
            qr={onlineWheelQr}
            code={onlineWheelCode}
            connected={onlineWheelConnected}
            ready={localWheelReady}
            gyro={onlineWheelStatus.gyro}
            gyroReady={onlineWheelStatus.gyroReady}
            isSelf
            carId={selectedCarW}
            onCarChange={setSelectedCarW}
          />

          <div className="mx-auto flex w-full max-w-xs flex-col justify-center rounded-3xl border border-white/12 bg-black/45 p-4 text-center backdrop-blur-xl lg:w-64">
            <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/35">
              {trackName} · {selectedLaps} laps
            </div>
            <div className="mt-4 flex items-center justify-center gap-4">
              <span className="text-xs font-black uppercase tracking-[0.18em] text-cyan-300">
                P1
              </span>
              <span className="text-2xl font-black italic text-white/25">VS</span>
              <span className="text-xs font-black uppercase tracking-[0.18em] text-rose-300">
                P2
              </span>
            </div>
            <div className="mt-2 font-mono text-[9px] uppercase tracking-[0.16em] text-white/30">
              {isHost ? "You are the host" : "Host controls the start"}
            </div>

            <Button
              variant="accent"
              onClick={beginOnlineRace}
              disabled={!isHost || !canStartOnline}
              className="mt-5 h-14 w-full rounded-xl text-sm font-black uppercase tracking-[0.16em]"
            >
              {isHost
                ? canStartOnline
                  ? "Start race"
                  : bothWheelsReady && !peerCarChosen
                    ? "Waiting for car"
                    : "Waiting for wheels"
                : canStartOnline
                  ? "Waiting for host"
                  : "Waiting for wheels"}
            </Button>

            <p className="mt-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.14em] text-white/35">
              {canStartOnline
                ? isHost
                  ? "All players ready — lights out when you are"
                  : "All players ready — the host can start"
                : localWheelReady && peerWheelReady && !peerCarChosen
                  ? "Both wheels ready — waiting for your opponent's car"
                  : !onlineWheelConnected
                    ? "Scan your QR to link this player's phone"
                    : !localWheelReady
                      ? "Phone linked — choose a car, then tap Ready"
                      : "Your wheel is ready — waiting for your opponent"}
            </p>

            {(qrError || multiplayerError) && (
              <p className="mt-3 text-[11px] text-rose-300">
                {qrError ?? multiplayerError}
              </p>
            )}

            <label className="mt-4 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-2.5 py-2">
              <span className="shrink-0 font-mono text-[8px] uppercase tracking-[0.16em] text-white/30">
                Host URL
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
                className="min-w-0 flex-1 bg-transparent text-right font-mono text-[9px] text-white/45 outline-none"
                aria-label="Controller host URL"
              />
            </label>
          </div>

          <RaceWheelCard
            title={peerName ?? "Opponent"}
            subtitle={isHost ? "Rose car" : "Cyan car"}
            accent={isHost ? "rose" : "cyan"}
            qr={null}
            code={null}
            connected={Boolean(peerWheelStatus?.connected)}
            ready={peerWheelReady}
            gyro={Boolean(peerWheelStatus?.gyro)}
            gyroReady={Boolean(peerWheelStatus?.gyroReady)}
            isSelf={false}
            carId={isHost ? guestCarB : peerHostCar}
          />
        </div>
      </RaceConsoleFrame>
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
        carW={
          onlineRole === "host"
            ? selectedCarW
            : (peerHostCar ?? DEFAULT_PLAYER_CAR)
        }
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
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="accent" size="sm" onClick={startJoin}>
                🔑 Join room
              </Button>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/35">
                2-player or 6-player code
              </span>
            </div>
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
              Host 2P Online
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              Create a room and share the code. Both drivers then scan a
              personal wheel QR, calibrate gyro, and ready up before the start.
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
