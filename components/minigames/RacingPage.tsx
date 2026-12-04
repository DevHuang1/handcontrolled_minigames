"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import CarShowroom3D from "@/components/minigames/CarShowroom3D";
import RaceConsoleFrame from "@/components/minigames/RaceConsoleFrame";
import RaceJoinRoom from "@/components/minigames/RaceJoinRoom";
import MapShowroom3D from "@/components/minigames/MapShowroom3D";
import RacingArena from "@/components/minigames/RacingArena";
import SixRacePage, { type SixRoomMode } from "@/components/minigames/SixRacePage";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import { useLocalRaceRelay } from "@/hooks/useLocalRaceRelay";
import {
  needsGyroPermissionPrompt,
  requestMobileGyroPermission,
  useMobileMode,
} from "@/lib/mobileDevice";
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
  type RaceEnvId,
} from "@/lib/racingEnvironments";
import { preloadTrackMap } from "@/lib/racingMapGlb";
import {
  GYRO_SENSITIVITY_MAX,
  GYRO_SENSITIVITY_MIN,
  RESOLUTION_PRESETS,
  getGyroSensitivity,
  getResolutionPreset,
  setGyroSensitivity,
  setResolutionPreset,
  subscribeGyroSensitivity,
  subscribeResolutionPreset,
  type ResolutionPreset,
} from "@/lib/racingSettings";
import {
  DEFAULT_RACE_TRACK,
  RACE_LAPS,
  RACE_LAP_OPTIONS,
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
  initialSixCode?: string | null;
  onSixCodeConsumed?: () => void;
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
    tag: "6P Online / Party",
    description: "Online 6-player room or local 6-way party screen. Empty seats race as AI.",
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

const RACE_MODE_NOTES: Record<RaceModeId, string> = {
  split: "Two phones on the same screen. P1 drives W/S/A/D, P2 uses the arrow keys if no phone is connected. Build nitro by driving and grabbing N2O pickups, then hold Shift/Space (or R2 on the phone).",
  online: "Two devices, one host-owned race. Both drivers scan a personal wheel and ready up before the start. Every car has the same balanced race spec and the same nitro rules.",
  six: "One host screen, up to six phones. Pick a car, calibrate gyro, and the host starts when everyone is ready. Empty seats race as AI and also hunt N2O pickups.",
  practice: "Solo against the AI. Scan a phone wheel or use the keyboard to learn the racing line, then spend the nitro tank on the straights.",
};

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
  onPickCar,
  mobileMode = false,
  mobileGyroGranted = false,
  mobileGyroStatus = null,
  onEnableMobileGyro,
  onToggleMobileReady,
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
  onPickCar?: () => void;
  mobileMode?: boolean;
  mobileGyroGranted?: boolean;
  mobileGyroStatus?: string | null;
  onEnableMobileGyro?: () => void;
  onToggleMobileReady?: () => void;
}) {
  const carSpec = carId ? resolveRaceCar(carId) : null;
  const accentText = accent === "cyan" ? "text-cyan-300" : "text-rose-300";
  const border = ready
    ? accent === "cyan"
      ? "border-cyan-400/55 bg-cyan-400/[0.06]"
      : "border-rose-400/55 bg-rose-400/[0.06]"
    : connected
      ? "border-amber-400/40 bg-amber-400/[0.04]"
      : "border-white/12 bg-white/[0.03]";
  const isMobileSelf = isSelf && mobileMode;
  const statusLabel = isMobileSelf
    ? ready
      ? mobileGyroGranted
        ? "Mobile gyro ready"
        : "Mobile ready"
      : "Tap Ready below"
    : ready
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

      {isMobileSelf ? (
        <div className="mt-4 rounded-xl border border-cyan-400/25 bg-black/35 p-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-emerald-300/35 bg-emerald-400/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-emerald-200">
              Mobile detected
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${
                mobileGyroGranted
                  ? "border-cyan-300/35 bg-cyan-400/10 text-cyan-200"
                  : "border-amber-300/35 bg-amber-400/10 text-amber-200"
              }`}
            >
              {mobileGyroGranted ? "Built-in gyro ready" : "Gyro permission needed"}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-white/55">
            No QR needed — steer by tilting your phone and use the on-screen
            GAS, BRAKE, and R2 NITRO pedals.
          </p>
          {mobileGyroStatus && (
            <p className="mt-1.5 text-[11px] text-amber-200/90">
              {mobileGyroStatus}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {!mobileGyroGranted && onEnableMobileGyro && (
              <Button
                variant="outline"
                size="sm"
                onClick={onEnableMobileGyro}
                className="border-cyan-300/40 bg-cyan-400/15 font-mono text-[10px] uppercase tracking-[0.14em] text-cyan-100"
              >
                Enable gyro
              </Button>
            )}
            {onToggleMobileReady && (
              <Button
                variant={ready ? "outline" : "accent"}
                size="sm"
                onClick={onToggleMobileReady}
                className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]"
              >
                {ready ? "Cancel ready" : "Ready to race"}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          {(isSelf || qr) && (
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
          )}
          <div
            className={`min-w-0 text-center sm:text-left ${
              !isSelf && !qr ? "flex-1" : ""
            }`}
          >
            {code && (
              <>
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
                  Controller code
                </div>
                <div className="font-mono text-2xl font-black tracking-[0.22em] text-white">
                  {code}
                </div>
              </>
            )}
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
                ? "Open the 3D picker to choose a car, then scan this with your phone, calibrate tilt, and tap Ready."
                : ready
                  ? "Your opponent is ready for the start."
                  : connected
                    ? "Your opponent is picking a car and setting up their wheel."
                    : "Waiting for your opponent to scan their own QR."}
            </p>
          </div>
        </div>
      )}

      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">
            Car
          </span>
          <div className="flex items-center gap-1.5">
            {carSpec && (
              <span className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-emerald-200/90">
                Balanced
              </span>
            )}
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/30">
              {carSpec ? carSpec.classLabel : "Choosing…"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-black/25 p-2.5">
          {carSpec ? (
            <>
              <span
                className="h-6 w-10 shrink-0 rounded-md border border-white/20"
                style={{
                  background: `linear-gradient(135deg, ${carSpec.swatch[0]}, ${carSpec.swatch[1]})`,
                }}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-white">
                  {carSpec.name}
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                  <StatBar
                    label="SPD"
                    value={carSpec.stats.speed}
                    accent={accent}
                  />
                  <StatBar
                    label="ACC"
                    value={carSpec.stats.accel}
                    accent={accent}
                  />
                  <StatBar
                    label="GRP"
                    value={carSpec.stats.grip}
                    accent={accent}
                  />
                </div>
              </div>
              {onPickCar && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onPickCar}
                  className="shrink-0 border-white/20 bg-white/[0.04] px-2.5 font-mono text-[9px] uppercase tracking-[0.14em]"
                >
                  3D
                </Button>
              )}
            </>
          ) : (
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
              Opponent is choosing…
            </span>
          )}
        </div>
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
  const currentTrack = RACE_TRACKS[trackId];
  const importedWorld = Boolean(currentTrack.envId && currentTrack.mapUrl);
  const [mapGalleryOpen, setMapGalleryOpen] = useState(false);
  const [resolution, setResolution] = useState<ResolutionPreset>(() =>
    getResolutionPreset(),
  );
  const [gyroSens, setGyroSens] = useState<number>(() => getGyroSensitivity());

  useEffect(() => subscribeResolutionPreset(setResolution), []);
  useEffect(() => subscribeGyroSensitivity(setGyroSens), []);
  const orderedTracks = [...RACE_TRACK_LIST].sort(
    (a, b) => Number(Boolean(b.mapUrl)) - Number(Boolean(a.mapUrl)),
  );

  return (
    <div className={compact ? "mt-5 space-y-3" : "mt-7 space-y-4"}>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
            Circuit Map
          </span>
          <span className="font-mono text-[10px] text-white/40">
            {Math.round(currentTrack.halfWidth * 2)}m wide roads
          </span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {orderedTracks.map((track) => {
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
                      {track.mapUrl ? "NFS · " : ""}
                      {track.difficulty} ·{" "}
                      {(track.raceLength ?? track.totalLength) >= 1000
                        ? `${((track.raceLength ?? track.totalLength) / 1000).toFixed(1)} km`
                        : `${Math.round(track.raceLength ?? track.totalLength)} m`}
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
            {importedWorld ? "Imported NFS lighting" : "Sky & shadows"}
          </span>
        </div>
        {importedWorld ? (
          <div className="flex items-center gap-3 rounded-xl border border-amber-300/35 bg-amber-400/[0.06] p-3">
            <span
              className="h-7 w-7 shrink-0 rounded-lg border border-white/20"
              style={{
                background: "linear-gradient(135deg, #f59e0b, #0f172a)",
              }}
            />
            <div>
              <div className="text-xs font-bold text-white">
                {currentTrack.name} imported world
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-white/45">
                This NFS map uses its own baked lighting, city, and trackside
                scenery.
              </p>
              <button
                type="button"
                onClick={() => {
                  playUiClick();
                  setMapGalleryOpen(true);
                }}
                className="mt-2 rounded-full border border-cyan-300/30 bg-cyan-400/10 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.14em] text-cyan-100 transition hover:border-cyan-200/60 hover:bg-cyan-400/20"
              >
                Open 3D map gallery →
              </button>
            </div>
          </div>
        ) : (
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
        )}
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
            {currentTrack.sprint ? "Loops seamlessly at finish" : "Circuit lap count"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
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
                {option} {option === 1 ? "Lap" : "Laps"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-black/25 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
              Resolution
            </span>
            <span className="font-mono text-[10px] text-white/40">
              {RESOLUTION_PRESETS.find((p) => p.id === resolution)?.detail ?? "Auto"}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {RESOLUTION_PRESETS.map((preset) => {
              const active = preset.id === resolution;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    playUiClick();
                    setResolutionPreset(preset.id);
                  }}
                  className={`rounded-lg border px-2 py-2 text-center font-mono text-[10px] font-bold transition ${
                    active
                      ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-200"
                      : "border-white/12 bg-white/[0.03] text-white/65 hover:border-white/25 hover:bg-white/[0.06]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/25 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
              Gyro Sensitivity
            </span>
            <span className="font-mono text-xs font-bold tabular-nums text-cyan-200">
              {gyroSens.toFixed(1)}×
            </span>
          </div>
          <div className="flex items-center gap-3 pt-1">
            <span className="font-mono text-[9px] text-white/40">Gentle</span>
            <input
              type="range"
              min={GYRO_SENSITIVITY_MIN}
              max={GYRO_SENSITIVITY_MAX}
              step={0.1}
              value={gyroSens}
              onChange={(event) => {
                setGyroSensitivity(Number(event.target.value));
              }}
              aria-label="Gyro steering sensitivity"
              className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
            />
            <span className="font-mono text-[9px] text-white/40">Sharp</span>
          </div>
        </div>
      </div>

      <MobileModeToggleRow />

      {mapGalleryOpen && (
        <MapShowroom3D
          trackId={trackId}
          onTrackChange={onTrackChange}
          onContinue={() => setMapGalleryOpen(false)}
          onCancel={() => setMapGalleryOpen(false)}
        />
      )}
    </div>
  );
}

function MobileModeToggleRow() {
  const { isMobile, setMobileMode } = useMobileMode();
  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/55">
          Device Mode
        </span>
        <span className="font-mono text-[10px] text-white/40">
          {isMobile
            ? "Built-in gyro · 60 FPS mobile graphics"
            : "Keyboard / QR wheel · full graphics"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            playUiClick();
            setMobileMode("mobile");
            setResolutionPreset("auto");
          }}
          className={`rounded-lg border px-3 py-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition ${
            isMobile
              ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-200"
              : "border-white/12 bg-white/[0.03] text-white/65 hover:border-white/25 hover:bg-white/[0.06]"
          }`}
        >
          Mobile (Gyro + Fast GFX)
        </button>
        <button
          type="button"
          onClick={() => {
            playUiClick();
            setMobileMode("desktop");
          }}
          className={`rounded-lg border px-3 py-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition ${
            !isMobile
              ? "border-cyan-300/70 bg-cyan-400/15 text-cyan-200"
              : "border-white/12 bg-white/[0.03] text-white/65 hover:border-white/25 hover:bg-white/[0.06]"
          }`}
        >
          Desktop (Keyboard / QR)
        </button>
      </div>
    </div>
  );
}

export default function RacingPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
  initialSixCode = null,
  onSixCodeConsumed,
}: RacingPageProps) {
  const { isMobile, needsPrompt: needsMobilePrompt, setMobileMode } =
    useMobileMode();
  const [mobileGyroGranted, setMobileGyroGranted] = useState<boolean>(
    () => !needsGyroPermissionPrompt(),
  );
  const [mobileGyroMessage, setMobileGyroMessage] = useState<string | null>(
    null,
  );
  const [mobileReady, setMobileReady] = useState(false);
  const [screen, setScreen] = useState<Screen>(
    initialSixCode ? "six" : initialInviteCode ? "join" : "garage",
  );
  const [selectedTrack, setSelectedTrack] =
    useState<RaceTrackId>(DEFAULT_RACE_TRACK);
  const [selectedEnv, setSelectedEnv] = useState<RaceEnvId>(DEFAULT_RACE_ENV);
  const [selectedCarW, setSelectedCarW] =
    useState<RaceCarId>(DEFAULT_PLAYER_CAR);
  const [selectedCarB, setSelectedCarB] =
    useState<RaceCarId>(DEFAULT_RIVAL_CAR);
  const [selectedLaps, setSelectedLaps] = useState<number>(RACE_LAPS);
  const raceLaps = selectedLaps;
  const [guestCarB, setGuestCarB] = useState<RaceCarId | null>(null);
  const [peerHostCar, setPeerHostCar] = useState<RaceCarId | null>(null);
  const [splitStarted, setSplitStarted] = useState(false);
  const [practiceStarted, setPracticeStarted] = useState(false);
  const [raceKey, setRaceKey] = useState(0);
  const [modeFocus, setModeFocus] = useState<RaceModeId>("online");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [carPickerOpen, setCarPickerOpen] = useState(false);
  const [mapGalleryOpen, setMapGalleryOpen] = useState(false);
  const carPickerPreviousRef = useRef<RaceCarId | null>(null);
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [sixInitialMode, setSixInitialMode] = useState<SixRoomMode>(
    initialSixCode ? "online-join" : "online-host",
  );
  const [sixOnlineCode, setSixOnlineCode] = useState<string | null>(
    initialSixCode ? initialSixCode.trim().toUpperCase() : null,
  );
  const [sixPlayerName, setSixPlayerName] = useState<string>("");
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
  const inputSeqRef = useRef(0);
  const lastMobileRelayAtRef = useRef(0);
  const lastMobileRelayRef = useRef<{ throttle: number; brake: boolean; boost: boolean }>({
    throttle: 0,
    brake: false,
    boost: false,
  });
  const lastGuestInputSeqRef = useRef(0);
  const lastWheelInputSeqRef = useRef(0);
  const lastSplitSeqARef = useRef(0);
  const lastSplitSeqBRef = useRef(0);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    splitStartedRef.current = splitStarted;
  }, [splitStarted]);

  // Warm imported NFS maps while the player is still browsing the garage so
  // the actual racing world is ready before the grid forms up.
  useEffect(() => {
    const track = RACE_TRACKS[selectedTrack];
    if (!track.mapUrl) return;
    preloadTrackMap(track.mapUrl, {
      scale: track.mapScale ?? 1,
      offsetX: track.mapOffsetX ?? 0,
      offsetZ: track.mapOffsetZ ?? 0,
    }, selectedTrack);
  }, [selectedTrack]);

  const setRelayControl = useCallback((color: RaceColor, payload: unknown) => {
    const control = sanitizeRaceControl(payload);
    if (!control) return;
    controlsRef.current[color] = { ...control, at: performance.now() };
    sourceRef.current[color] = "relay";
  }, []);

  const handleSplitRelayA = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.t !== "race-input") return;
      const seq = Number(payload.seq);
      if (Number.isFinite(seq)) {
        if (seq <= lastSplitSeqARef.current) return;
        lastSplitSeqARef.current = seq;
      }
      setRelayControl("w", payload);
    },
    [setRelayControl],
  );
  const handleSplitRelayB = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.t !== "race-input") return;
      const seq = Number(payload.seq);
      if (Number.isFinite(seq)) {
        if (seq <= lastSplitSeqBRef.current) return;
        lastSplitSeqBRef.current = seq;
      }
      setRelayControl("b", payload);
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
        const seq = Number(payload.seq);
        if (Number.isFinite(seq)) {
          if (seq <= lastWheelInputSeqRef.current) return;
          lastWheelInputSeqRef.current = seq;
        }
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
        const seq = Number(payload.seq);
        if (Number.isFinite(seq)) {
          if (seq <= lastGuestInputSeqRef.current) return;
          lastGuestInputSeqRef.current = seq;
        }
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
      setMobileReady(false);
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
    if (isMobile || screen !== "practice" || practiceCreatedRef.current || !hostOrigin) return;
    practiceCreatedRef.current = true;
    createPracticeRoom("Wheel 1");
  }, [createPracticeRoom, hostOrigin, isMobile, screen]);

  const practiceCode = practiceUsingLocal
    ? practiceRelay.code
    : practiceWs.roomCode;
  const practiceConnected = isMobile
    ? true
    : practiceUsingLocal
      ? practiceRelay.connected
      : practiceWs.peerConnected;
  const practiceError = practiceUsingLocal ? practiceRelay.error : null;

  useEffect(() => {
    if (isMobile || screen !== "practice") return;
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
  }, [hostOrigin, isMobile, practiceCode, practiceUsingLocal, screen]);

  // Each desktop player in an online 1v1 race gets their own personal phone-wheel
  // QR on their screen; mobile players drive directly with their built-in gyro.
  useEffect(() => {
    if (
      isMobile ||
      (screen !== "online" && screen !== "online-setup") ||
      !color ||
      !hostOrigin ||
      onlineWheelCreatedRef.current
    ) {
      return;
    }
    onlineWheelCreatedRef.current = true;
    createOnlineWheelRoom(color === "w" ? "Wheel 1" : "Wheel 2");
  }, [color, createOnlineWheelRoom, hostOrigin, isMobile, screen]);

  const onlineWheelCode = onlineWheelUsingLocal
    ? onlineWheelRelay.code
    : onlineWheelWs.roomCode;
  const onlineWheelConnected = isMobile
    ? true
    : onlineWheelUsingLocal
      ? onlineWheelRelay.connected
      : onlineWheelWs.peerConnected;
  const localWheelReady = isMobile
    ? mobileReady
    : onlineWheelConnected &&
      (onlineWheelUsingLocal || onlineWheelStatus.ready);
  const peerWheelReady = Boolean(
    peerConnected && peerWheelStatus?.connected && peerWheelStatus.ready,
  );
  const bothWheelsReady = localWheelReady && peerWheelReady;
  const peerCarChosen = color === "w" ? Boolean(guestCarB) : Boolean(peerHostCar);
  const canStartOnline =
    bothWheelsReady && peerCarChosen && !carPickerOpen;

  useEffect(() => {
    if (!splitA.peerConnected) lastSplitSeqARef.current = 0;
  }, [splitA.peerConnected]);

  useEffect(() => {
    if (!splitB.peerConnected) lastSplitSeqBRef.current = 0;
  }, [splitB.peerConnected]);

  useEffect(() => {
    if (!peerConnected) lastGuestInputSeqRef.current = 0;
  }, [peerConnected]);

  useEffect(() => {
    if (!onlineWheelConnected) lastWheelInputSeqRef.current = 0;
  }, [onlineWheelConnected]);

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
      ready: localWheelReady && !carPickerOpen,
      gyro: isMobile ? mobileGyroGranted : onlineWheelStatus.gyro,
      gyroReady: isMobile ? mobileGyroGranted : onlineWheelStatus.gyroReady,
      carId: selectedCarW,
    };
    sendRelay(payload);
    const timer = window.setInterval(() => sendRelay(payload), 1500);
    return () => window.clearInterval(timer);
  }, [
    carPickerOpen,
    color,
    isMobile,
    localWheelReady,
    mobileGyroGranted,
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
    if (isMobile) return;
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
  }, [color, hostOrigin, isMobile, onlineWheelCode, onlineWheelUsingLocal, screen]);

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
          "ShiftLeft",
          "ShiftRight",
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
        nitro: string[],
      ) => {
        const hasUp = up.some((key) => keys.has(key));
        const hasDown = down.some((key) => keys.has(key));
        const hasLeft = left.some((key) => keys.has(key));
        const hasRight = right.some((key) => keys.has(key));
        const wantsBoost = nitro.some((key) => keys.has(key));
        const hasAny = hasUp || hasDown || hasLeft || hasRight || wantsBoost;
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
          boost: wantsBoost,
          at: now,
        };
      };

      if (screenRef.current === "split") {
        update(
          "w",
          ["KeyW"],
          ["KeyS"],
          ["KeyA"],
          ["KeyD"],
          ["ShiftLeft", "Space"],
        );
        update(
          "b",
          ["ArrowUp"],
          ["ArrowDown"],
          ["ArrowLeft"],
          ["ArrowRight"],
          ["ShiftRight"],
        );
      } else if (screenRef.current === "practice") {
        update(
          "w",
          ["KeyW", "ArrowUp"],
          ["KeyS", "ArrowDown"],
          ["KeyA", "ArrowLeft"],
          ["KeyD", "ArrowRight"],
          ["ShiftLeft", "ShiftRight", "Space"],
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
          ["ShiftLeft", "ShiftRight", "Space"],
        );
        if (screenRef.current === "online" && color === "b" && peerConnected) {
          const control = controlsRef.current[local];
          sendRelay({
            t: "race-input",
            seq: ++inputSeqRef.current,
            steer: control.steer,
            throttle: control.throttle,
            brake: control.brake,
            boost: control.boost === true,
          });
        }
      }
    }, 16);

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

  async function handleEnableMobileGyro(): Promise<boolean> {
    playUiClick();
    const res = await requestMobileGyroPermission();
    if (res === "granted") {
      setMobileGyroGranted(true);
      setMobileGyroMessage(null);
      return true;
    }
    setMobileGyroGranted(false);
    setMobileGyroMessage(
      res === "insecure"
        ? "Gyro requires HTTPS — touch steer fallback will be used."
        : res === "denied"
          ? "Motion access denied — touch steer fallback will be used."
          : "Gyro sensor unavailable — touch steer fallback will be used.",
    );
    return false;
  }

  function beginPracticeRace(): void {
    setPracticeStarted(true);
    resetRace();
  }

  async function beginMobilePracticeRace(): Promise<void> {
    if (!mobileGyroGranted && needsGyroPermissionPrompt()) {
      await handleEnableMobileGyro();
    }
    beginPracticeRace();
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
    setMobileReady(false);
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

  useEffect(() => {
    const codeFromProp = initialSixCode?.trim().toUpperCase() ?? null;
    const codeFromUrl =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("six")?.trim().toUpperCase() ?? null
        : null;
    const sixCode = codeFromProp || codeFromUrl;
    if (!sixCode) return;
    const frame = window.requestAnimationFrame(() => {
      setSixInitialMode("online-join");
      setSixOnlineCode(sixCode);
      setScreen("six");
      onSixCodeConsumed?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialSixCode, onSixCodeConsumed]);

  function startSix(): void {
    setSixInitialMode("online-host");
    setSixOnlineCode(null);
    setScreen("six");
  }

  function joinSixOnlineRoom(code: string, name: string): void {
    setSixInitialMode("online-join");
    setSixOnlineCode(code);
    setSixPlayerName(name);
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setScreen("six");
  }

  function startMode(mode: RaceModeId): void {
    setSettingsOpen(false);
    if (mode === "split") startSplit();
    else if (mode === "online") startOnline();
    else if (mode === "six") startSix();
    else startPractice();
  }

  function openCarPicker(): void {
    carPickerPreviousRef.current = selectedCarW;
    playUiClick();
    setCarPickerOpen(true);
  }

  function closeCarPicker(confirm: boolean): void {
    if (!confirm && carPickerPreviousRef.current) {
      setSelectedCarW(carPickerPreviousRef.current);
    }
    carPickerPreviousRef.current = null;
    setCarPickerOpen(false);
    if (confirm) setMapGalleryOpen(true);
  }

  function closeLobby(): void {
    leaveRoom();
    onlineWheelWs.leaveRoom();
    onlineWheelCreatedRef.current = false;
    onlineWheelRelay.reset();
    setOnlineWheelQr(null);
    setOnlineWheelStatus(EMPTY_WHEEL_STATUS);
    setPeerWheelStatus(null);
    setMobileReady(false);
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
  const carPickerOverlay = carPickerOpen ? (
    <div className="fixed inset-0 z-[140]">
      <CarShowroom3D
        carW={selectedCarW}
        carB={selectedCarB}
        onCarWChange={setSelectedCarW}
        onCarBChange={setSelectedCarB}
        onContinue={() => closeCarPicker(true)}
        onExit={() => closeCarPicker(false)}
        onCancel={() => closeCarPicker(false)}
        pickerMode
        pickerLabel="Choose your race car"
      />
    </div>
  ) : null;
  const raceSetupOverlay = settingsOpen ? (
    <div className="fixed inset-0 z-[120] overflow-y-auto bg-black/75 p-3 backdrop-blur-md sm:p-6">
      <div className="mx-auto my-4 w-full max-w-5xl rounded-3xl border border-white/15 bg-[#070b14]/95 p-4 text-zinc-100 shadow-2xl sm:my-8 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-300/70">
              Race setup
            </div>
            <h2 className="mt-1 text-3xl font-black tracking-tight text-white">
              Tune the grid
            </h2>
            <p className="mt-1 text-xs text-white/45">
              Track, environment, cars, and distance. Changes apply to every
              mode.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSettingsOpen(false)}
            className="border-white/20 bg-white/5"
          >
            Done
          </Button>
        </div>
        <TrackAndEnvPicker
          trackId={selectedTrack}
          envId={selectedEnv}
          carW={selectedCarW}
          carB={selectedCarB}
          laps={raceLaps}
          onTrackChange={setSelectedTrack}
          onEnvChange={setSelectedEnv}
          onCarWChange={setSelectedCarW}
          onCarBChange={setSelectedCarB}
          onLapsChange={setSelectedLaps}
          onOpenShowroom={() => {
            setSettingsOpen(false);
            setScreen("garage");
          }}
          carWLabel="Your Car (P1)"
          carBLabel="P2 / AI Car"
        />
      </div>
    </div>
  ) : null;

  const mapGalleryOverlay = mapGalleryOpen ? (
    <MapShowroom3D
      trackId={selectedTrack}
      onTrackChange={setSelectedTrack}
      onContinue={() => setMapGalleryOpen(false)}
      onCancel={() => setMapGalleryOpen(false)}
    />
  ) : null;

  const mobilePromptOverlay = needsMobilePrompt ? (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="w-full max-w-md rounded-3xl border border-cyan-400/35 bg-[#070b14]/95 p-6 text-center text-white shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-400/10 text-3xl">
          📱
        </div>
        <div className="mt-3 font-mono text-[10px] uppercase tracking-[0.28em] text-cyan-300/80">
          Mobile device detected
        </div>
        <h2 className="mt-1 text-2xl font-black tracking-tight text-white">
          Playing on mobile?
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-white/60">
          Optimize for mobile to use built-in gyro steering (no QR code),
          streamlined 60 FPS graphics, and touch-friendly controls.
        </p>
        <div className="mt-5 flex flex-col gap-2.5">
          <Button
            variant="accent"
            onClick={() => {
              playUiClick();
              setMobileMode("mobile");
              setResolutionPreset("auto");
              if (needsGyroPermissionPrompt()) {
                void handleEnableMobileGyro();
              }
            }}
            className="h-12 w-full rounded-xl text-xs font-black uppercase tracking-[0.16em]"
          >
            Yes — Optimize for Mobile
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              playUiClick();
              setMobileMode("desktop");
            }}
            className="h-11 w-full rounded-xl border-white/20 bg-white/5 text-xs font-semibold text-white/75"
          >
            No — Use Desktop Mode
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  if (screen === "garage") {
    return (
      <>
        <CarShowroom3D
          carW={selectedCarW}
          carB={selectedCarB}
          onCarWChange={setSelectedCarW}
          onCarBChange={setSelectedCarB}
          onContinue={() => {
            setScreen("menu");
            setMapGalleryOpen(true);
          }}
          onExit={handleExit}
        />
        {mobilePromptOverlay}
      </>
    );
  }

  if (screen === "join") {
    return (
      <>
        <RaceJoinRoom
          key={pendingInviteCode ?? "manual-join"}
          initialCode={pendingInviteCode}
          defaultName={defaultName}
          hostOrigin={hostOrigin ?? ""}
          phase={phase}
          error={multiplayerError}
          onJoinTwoPlayer={joinOnlineRoom}
          onJoinSixOnline={joinSixOnlineRoom}
          onBack={backFromJoin}
        />
        {mobilePromptOverlay}
      </>
    );
  }

  if (screen === "online-setup" && color) {
    const isHost = color === "w";
    const trackName =
      RACE_TRACK_LIST.find((track) => track.id === selectedTrack)?.name ??
      selectedTrack;
    const accent = isHost ? "#22d3ee" : "#fb7185";
    return (
      <>
        <RaceConsoleFrame
          eyebrow={`Online 2P · ${isHost ? "Player 1" : "Player 2"}`}
        title="Wheel Check-In"
        subtitle={
          isMobile
            ? "Choose a car, enable your phone's built-in gyro, and tap Ready. No QR code needed."
            : "Choose a car, scan your wheel QR, calibrate tilt, and tap Ready. The host starts only when every driver is ready."
        }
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
            qr={isMobile ? null : onlineWheelQr}
            code={isMobile ? null : onlineWheelCode}
            connected={onlineWheelConnected}
            ready={localWheelReady}
            gyro={isMobile ? mobileGyroGranted : onlineWheelStatus.gyro}
            gyroReady={isMobile ? mobileGyroGranted : onlineWheelStatus.gyroReady}
            isSelf
            carId={selectedCarW}
            onPickCar={openCarPicker}
            mobileMode={isMobile}
            mobileGyroGranted={mobileGyroGranted}
            mobileGyroStatus={mobileGyroMessage}
            onEnableMobileGyro={() => void handleEnableMobileGyro()}
            onToggleMobileReady={() => {
              void (async () => {
                if (!mobileReady && !mobileGyroGranted && needsGyroPermissionPrompt()) {
                  await handleEnableMobileGyro();
                }
                setMobileReady((v) => !v);
              })();
            }}
          />

          <div className="mx-auto flex w-full max-w-xs flex-col justify-center rounded-3xl border border-white/12 bg-black/45 p-4 text-center backdrop-blur-xl lg:w-64">
            <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/35">
              {trackName} ·{" "}
              {raceLaps === 1 ? "1 lap" : `${raceLaps} laps`}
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
                      ? isMobile
                        ? "Choose a car, then tap Ready on your card"
                        : "Phone linked — choose a car, then tap Ready"
                      : "Your wheel is ready — waiting for your opponent"}
            </p>

            {(qrError || multiplayerError) && (
              <p className="mt-3 text-[11px] text-rose-300">
                {qrError ?? multiplayerError}
              </p>
            )}

            {!isMobile && (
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
            )}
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
        {carPickerOverlay}
        {mapGalleryOverlay}
      </>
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
        targetLaps={raceLaps}
        opponentName={peerName ?? "Opponent"}
        onExit={handleExit}
        onRematch={rematch}
        online={{
          roomCode,
          connected: peerConnected,
          pingMs: online.pingMs,
          onLeave: handleExit,
        }}
        phone={
          isMobile
            ? undefined
            : {
                connected: onlineWheelConnected,
                roomCode: onlineWheelCode,
                qr: onlineWheelQr,
              }
        }
        mobile={
          isMobile
            ? {
                enabled: true,
                gyroGranted: mobileGyroGranted,
                onControl: (control) => {
                  controlsRef.current[onlinePlayer] = control;
                  sourceRef.current[onlinePlayer] = "relay";
                  if (color === "b" && peerConnected) {
                    const now = performance.now();
                    const prev = lastMobileRelayRef.current;
                    const discreteChanged =
                      control.throttle !== prev.throttle ||
                      control.brake !== prev.brake ||
                      Boolean(control.boost) !== prev.boost;
                    if (discreteChanged || now - lastMobileRelayAtRef.current >= 14) {
                      lastMobileRelayAtRef.current = now;
                      lastMobileRelayRef.current = {
                        throttle: control.throttle,
                        brake: control.brake,
                        boost: control.boost === true,
                      };
                      sendRelay({
                        t: "race-input",
                        seq: ++inputSeqRef.current,
                        steer: control.steer,
                        throttle: control.throttle,
                        brake: control.brake,
                        boost: control.boost === true,
                      });
                    }
                  }
                },
              }
            : undefined
        }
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
        targetLaps={raceLaps}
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
        targetLaps={raceLaps}
        opponentName="AI"
        onExit={handleExit}
        onRematch={rematch}
        phone={
          isMobile
            ? undefined
            : {
                connected: practiceConnected,
                roomCode: practiceCode,
                qr: practiceQr,
              }
        }
        mobile={
          isMobile
            ? {
                enabled: true,
                gyroGranted: mobileGyroGranted,
                onControl: (control) => {
                  controlsRef.current.w = control;
                  sourceRef.current.w = "relay";
                },
              }
            : undefined
        }
      />
    );
  }

  if (screen === "practice") {
    const code = practiceCode;
    const connected = practiceConnected;
    const practiceTrack =
      RACE_TRACK_LIST.find((track) => track.id === selectedTrack)?.name ??
      selectedTrack;
    return (
      <>
        <RaceConsoleFrame
          eyebrow="Solo · Practice"
          title="Practice Run"
          subtitle={
            isMobile
              ? "Steer directly with your phone's built-in gyro and on-screen pedals — no QR needed."
              : "Learn the racing line against the AI. Scan a phone wheel or start with the keyboard."
          }
          accent="#fbbf24"
          statusLabel={
            isMobile
              ? mobileGyroGranted
                ? "Built-in gyro ready"
                : "Mobile gyro mode"
              : connected
                ? "Phone ready"
                : "Waiting for phone"
          }
          statusTone={isMobile ? (mobileGyroGranted ? "success" : "info") : connected ? "success" : "info"}
          backLabel="Racing modes"
          onBack={leavePractice}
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
          <div className="grid flex-1 gap-4 lg:grid-cols-[0.85fr_1.25fr]">
            {isMobile ? (
              <aside className="flex flex-col items-center justify-center rounded-3xl border border-cyan-400/25 bg-black/45 p-5 text-center backdrop-blur-xl">
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-cyan-300/80">
                    Mobile Controls
                  </div>
                  <Badge variant={mobileGyroGranted ? "success" : "warning"}>
                    {mobileGyroGranted ? "Gyro active" : "Enable gyro"}
                  </Badge>
                </div>
                <div className="mt-5 flex h-24 w-24 items-center justify-center rounded-3xl border border-cyan-400/30 bg-cyan-400/10 text-4xl">
                  📱
                </div>
                <div className="mt-4 text-base font-black text-white">
                  Built-in Gyro Steering
                </div>
                <p className="mt-2 max-w-xs text-[11px] leading-relaxed text-white/55">
                  No QR code needed on mobile. Tilt your phone to steer, and use
                  the on-screen GAS, BRAKE, and R2 NITRO pedals.
                </p>
                {!mobileGyroGranted && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleEnableMobileGyro()}
                    className="mt-4 border-cyan-300/40 bg-cyan-400/15 font-mono text-[10px] uppercase tracking-[0.16em] text-cyan-100"
                  >
                    Enable Gyro Sensor
                  </Button>
                )}
                {mobileGyroMessage && (
                  <p className="mt-3 text-[11px] text-amber-200/90">
                    {mobileGyroMessage}
                  </p>
                )}
              </aside>
            ) : (
              <aside className="flex flex-col items-center justify-center rounded-3xl border border-amber-400/25 bg-black/45 p-5 text-center backdrop-blur-xl">
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-amber-300/70">
                    Player 1
                  </div>
                  <Badge variant={connected ? "success" : "warning"}>
                    {connected ? "Phone connected" : "Waiting for phone"}
                  </Badge>
                </div>
                <div className="mt-4 flex h-52 w-52 items-center justify-center rounded-2xl border border-white/20 bg-white p-2 shadow-2xl">
                  {practiceQr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={practiceQr}
                      alt="QR code for the phone steering wheel"
                      className="h-full w-full rounded-xl"
                    />
                  ) : (
                    <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                      {code ? "Building QR…" : "Creating room…"}
                    </span>
                  )}
                </div>
                <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
                  Controller code
                </div>
                <div className="font-mono text-3xl font-black tracking-[0.24em] text-white">
                  {code ?? "—"}
                </div>
                <p className="mt-3 max-w-xs text-[11px] leading-relaxed text-white/45">
                  Put the phone and this screen on the same Wi-Fi. Scan once, hold
                  the phone sideways, and steer with tilt.
                </p>
                {(qrError || practiceError) && (
                  <p className="mt-3 text-[11px] text-rose-300">
                    {qrError ?? practiceError}
                  </p>
                )}
              </aside>
            )}

            <div className="flex min-h-0 flex-col gap-3">
              <div className="rounded-3xl border border-white/12 bg-black/35 p-4 backdrop-blur-xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-white/40">
                    Race summary
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setMapGalleryOpen(true)}
                      className="font-mono text-[9px] uppercase tracking-[0.16em] text-emerald-300 transition hover:text-emerald-200"
                    >
                      Map gallery →
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-300 transition hover:text-cyan-200"
                    >
                      Edit →
                    </button>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                  {[
                    ["Track", practiceTrack],
                    [
                      "Distance",
                      raceLaps === 1 ? "1 lap" : `${raceLaps} laps`,
                    ],
                    ["Your car", resolveRaceCar(selectedCarW).name],
                    ["AI car", resolveRaceCar(selectedCarB).name],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                    >
                      <div className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/30">
                        {label}
                      </div>
                      <div className="mt-1 truncate font-bold text-white/80">
                        {value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-3xl border border-white/12 bg-black/40 p-4 backdrop-blur-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-black text-white">Start solo</div>
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-white/35">
                      {isMobile
                        ? "Tilt to steer · touch pedals ready"
                        : connected
                          ? "Phone connected — ready to race"
                          : "Connect a phone, or start with the keyboard"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {isMobile ? (
                      <Button
                        variant="accent"
                        onClick={() => void beginMobilePracticeRace()}
                        className="h-12 min-w-40 rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                      >
                        Start race
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="accent"
                          disabled={!connected}
                          onClick={beginPracticeRace}
                          className="h-12 min-w-40 rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                        >
                          Start race
                        </Button>
                        <Button
                          variant="outline"
                          onClick={beginPracticeRace}
                          className="h-12 rounded-xl"
                        >
                          Keyboard only
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {!isMobile && (
                <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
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
                    className="min-w-0 flex-1 bg-transparent text-right font-mono text-[10px] text-white/55 outline-none"
                    aria-label="Controller host URL"
                  />
                </label>
              )}
            </div>
          </div>
        </RaceConsoleFrame>
        {raceSetupOverlay}
        {carPickerOverlay}
        {mapGalleryOverlay}
      </>
    );
  }

  if (screen === "split") {
    const splitTrack =
      RACE_TRACK_LIST.find((track) => track.id === selectedTrack)?.name ??
      selectedTrack;
    return (
      <>
        <RaceConsoleFrame
          eyebrow="Local · Split screen"
          title="Split Screen"
          subtitle="Two phones, two views on this screen. Scan a personal wheel QR for each driver, or start with the keyboard."
          accent="#22d3ee"
          statusLabel={`${splitA.peerConnected ? "P1 ready" : "P1 waiting"} · ${splitB.peerConnected ? "P2 ready" : "P2 waiting"}`}
          statusTone={splitReady ? "success" : "info"}
          backLabel="Racing modes"
          onBack={leaveSplit}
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
          <div className="grid flex-1 gap-4 md:grid-cols-2">
            {(["w", "b"] as const).map((side) => {
              const hook = side === "w" ? splitA : splitB;
              const connected = hook.peerConnected;
              const code = hook.roomCode;
              const qr = qrCodes[side];
              return (
                <div
                  key={side}
                  className={`flex flex-col items-center rounded-3xl border p-5 backdrop-blur-xl ${
                    connected
                      ? side === "w"
                        ? "border-cyan-400/45 bg-cyan-400/[0.07]"
                        : "border-rose-400/45 bg-rose-400/[0.07]"
                      : "border-white/12 bg-black/35"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-white/45">
                        {side === "w" ? "Player 1" : "Player 2"}
                      </div>
                      <div
                        className={`text-lg font-black ${
                          side === "w" ? "text-cyan-300" : "text-rose-300"
                        }`}
                      >
                        {side === "w" ? "Cyan car" : "Rose car"}
                      </div>
                    </div>
                    <Badge variant={connected ? "success" : "warning"}>
                      {connected
                        ? (hook.peerName ?? "Connected")
                        : "Waiting for phone"}
                    </Badge>
                  </div>

                  <div className="mt-5 flex h-52 w-52 items-center justify-center rounded-2xl border border-white/20 bg-white p-2 shadow-2xl">
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr}
                        alt={`QR code for Player ${side === "w" ? 1 : 2}`}
                        className="h-full w-full rounded-xl"
                      />
                    ) : (
                      <span className="px-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-[#05070f]/50">
                        {code ? "Building QR…" : "Creating room…"}
                      </span>
                    )}
                  </div>
                  <div className="mt-4 font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
                    Controller code
                  </div>
                  <div className="font-mono text-3xl font-black tracking-[0.24em] text-white">
                    {code ?? "—"}
                  </div>
                </div>
              );
            })}
          </div>

          {(qrError || splitA.error || splitB.error) && (
            <div className="mt-3 text-center text-xs text-rose-300">
              {qrError ?? splitA.error ?? splitB.error}
              {(splitA.error || splitB.error) && (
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
              )}
            </div>
          )}

          <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto]">
            <div className="rounded-3xl border border-white/12 bg-black/35 p-4 backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-white/40">
                  Race summary
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMapGalleryOpen(true)}
                    className="font-mono text-[9px] uppercase tracking-[0.16em] text-emerald-300 transition hover:text-emerald-200"
                  >
                    Map gallery →
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-300 transition hover:text-cyan-200"
                  >
                    Edit →
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                {[
                  ["Track", splitTrack],
                  [
                    "Distance",
                    raceLaps === 1 ? "1 lap" : `${raceLaps} laps`,
                  ],
                  ["P1 car", resolveRaceCar(selectedCarW).name],
                  ["P2 car", resolveRaceCar(selectedCarB).name],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                  >
                    <div className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/30">
                      {label}
                    </div>
                    <div className="mt-1 truncate font-bold text-white/80">
                      {value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex min-w-64 flex-col justify-center rounded-3xl border border-white/12 bg-black/40 p-4 backdrop-blur-xl">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="accent"
                  disabled={!splitReady}
                  onClick={beginSplitRace}
                  className="h-12 flex-1 rounded-xl text-xs font-black uppercase tracking-[0.16em]"
                >
                  Start race
                </Button>
                <Button
                  variant="outline"
                  onClick={beginSplitRace}
                  className="h-12 rounded-xl"
                >
                  Keyboard
                </Button>
              </div>
              <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">
                {splitReady
                  ? "Both wheels connected — ready to race"
                  : "Start unlocks when both phones connect"}
              </p>
            </div>
          </div>

          <label className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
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
              className="min-w-0 flex-1 bg-transparent text-right font-mono text-[10px] text-white/55 outline-none"
              aria-label="Controller host URL"
            />
          </label>
        </RaceConsoleFrame>
        {raceSetupOverlay}
        {carPickerOverlay}
        {mapGalleryOverlay}
      </>
    );
  }

  if (screen === "six") {
    return (
      <>
        <SixRacePage
          key={`${sixInitialMode}-${sixOnlineCode ?? "host"}`}
          trackId={selectedTrack}
          envId={selectedEnv}
          targetLaps={raceLaps}
          initialMode={sixInitialMode}
          initialOnlineCode={sixOnlineCode}
          initialPlayerName={sixPlayerName || defaultName}
          onOpenMapGallery={() => setMapGalleryOpen(true)}
          onExit={() => setScreen("menu")}
        />
        {mapGalleryOverlay}
        {mobilePromptOverlay}
      </>
    );
  }

  const focusedMode =
    RACE_MODE_TILES.find((mode) => mode.id === modeFocus) ??
    RACE_MODE_TILES[1];
  const trackMeta =
    RACE_TRACK_LIST.find((track) => track.id === selectedTrack) ??
    RACE_TRACK_LIST[0];
  const playerCar = resolveRaceCar(selectedCarW);
  const rivalCar = resolveRaceCar(selectedCarB);

  return (
    <>
      <RaceConsoleFrame
        eyebrow="Racing modes"
        title="Neon Grand Prix"
        subtitle="Pick a mode, tune the race, and go. Phone wheels become steering wheels with tilt, brake, and gas."
        accent={focusedMode.accent}
        statusLabel={`${trackMeta.name} · ${raceLaps === 1 ? "1 lap" : `${raceLaps} laps`}`}
        backLabel="All Games"
        onBack={onExit}
        secondaryBackLabel="3D Showroom"
        onSecondaryBack={() => {
          playUiClick();
          setScreen("garage");
        }}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                playUiClick();
                setSettingsOpen(true);
              }}
              className="border-white/20 bg-black/30 text-white/75 hover:bg-white/10 hover:text-white"
            >
              ⚙ Race setup
            </Button>
            <Button variant="accent" size="sm" onClick={startJoin}>
              🔑 Join room
            </Button>
          </>
        }
      >
        <div className="grid flex-1 gap-4 lg:grid-cols-[1.55fr_0.9fr]">
          <div className="flex min-h-0 flex-col">
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              {RACE_MODE_TILES.map((mode) => {
                const active = mode.id === modeFocus;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (active) {
                        startMode(mode.id);
                        return;
                      }
                      playUiClick();
                      setModeFocus(mode.id);
                    }}
                    onDoubleClick={() => startMode(mode.id)}
                    className={`group relative flex min-h-[8.75rem] flex-col overflow-hidden rounded-3xl border p-5 text-left transition-all duration-300 ${
                      active
                        ? "scale-[1.01] border-white/50 shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
                        : "border-white/12 bg-black/30 opacity-75 hover:-translate-y-0.5 hover:border-white/25 hover:opacity-100"
                    }`}
                    style={
                      active
                        ? {
                            borderColor: `${mode.accent}99`,
                            background: `linear-gradient(135deg, ${mode.accent}26, rgba(3,5,12,0.55))`,
                          }
                        : undefined
                    }
                  >
                    <div
                      className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl transition-opacity"
                      style={{
                        backgroundColor: mode.accent,
                        opacity: active ? 0.24 : 0.08,
                      }}
                    />
                    <div className="relative flex items-center justify-between">
                      <span className="text-3xl">{mode.icon}</span>
                      <span
                        className="rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.18em]"
                        style={{
                          borderColor: `${mode.accent}55`,
                          color: active ? mode.accent : "rgba(255,255,255,0.45)",
                          backgroundColor: active
                            ? `${mode.accent}18`
                            : "rgba(255,255,255,0.04)",
                        }}
                      >
                        {mode.tag}
                      </span>
                    </div>
                    <div className="relative mt-5">
                      <div className="text-xl font-black tracking-tight text-white">
                        {mode.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                        {mode.description}
                      </p>
                    </div>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-4 right-2 text-8xl opacity-[0.055]"
                    >
                      {mode.icon}
                    </span>
                    {active && (
                      <span
                        className="absolute bottom-4 right-4 rounded-full px-2 py-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.16em] text-[#041016]"
                        style={{ backgroundColor: mode.accent }}
                      >
                        Selected
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 rounded-3xl border border-white/12 bg-black/40 p-4 backdrop-blur-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div
                    className="font-mono text-[9px] uppercase tracking-[0.24em]"
                    style={{ color: focusedMode.accent }}
                  >
                    Selected mode
                  </div>
                  <div className="mt-1 truncate text-lg font-black tracking-tight text-white">
                    {focusedMode.title}
                  </div>
                  <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-white/45">
                    {RACE_MODE_NOTES[focusedMode.id]}
                  </p>
                </div>
                <Button
                  variant="accent"
                  onClick={() => startMode(focusedMode.id)}
                  className="h-12 min-w-40 rounded-xl text-xs font-black uppercase tracking-[0.18em]"
                >
                  Start mode
                </Button>
              </div>
            </div>
          </div>

          <aside className="hidden min-h-0 flex-col gap-3 lg:flex">
            <div
              className="relative min-h-44 flex-1 overflow-hidden rounded-3xl border border-white/12 bg-cover bg-center shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
              style={{ backgroundImage: "url(/minigames/racing.svg)" }}
            >
              <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(3,5,12,0.96),rgba(3,5,12,0.1)_70%)]" />
              <div className="absolute inset-x-0 bottom-0 p-4">
                <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-cyan-300/70">
                  Current race
                </div>
                <div className="mt-1 text-2xl font-black tracking-tight text-white">
                  {trackMeta.name}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-white/50">
                  <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5">
                    {trackMeta.difficulty}
                  </span>
                  <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5">
                    {raceLaps === 1 ? "1 lap" : `${raceLaps} laps`}
                  </span>
                  <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5">
                    {playerCar.name}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/12 bg-black/35 p-4 backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-white/40">
                  Race setup
                </span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-300 transition hover:text-cyan-200"
                >
                  Edit →
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[10px]">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/30">
                    Your car
                  </div>
                  <div className="mt-1 truncate font-bold text-white/80">
                    {playerCar.name}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/30">
                    Rival / AI
                  </div>
                  <div className="mt-1 truncate font-bold text-white/80">
                    {rivalCar.name}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-[11px] leading-relaxed text-white/45">
              <div className="font-mono text-[9px] uppercase tracking-[0.22em] text-white/35">
                Controls
              </div>
              <p className="mt-1.5">
                W / ↑ accelerate · S / ↓ brake · A D / ← → steer · Shift /
                Space nitro. On the phone wheel, drag the rim, hold GAS/BRAKE,
                and tap R2 for nitro.
              </p>
              <p className="mt-2 text-emerald-300/80">
                All cars share one balanced race spec, so online results come
                down to the driver.
              </p>
            </div>
          </aside>
        </div>
      </RaceConsoleFrame>

      {raceSetupOverlay}
      {mapGalleryOverlay}
      {mobilePromptOverlay}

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
    </>
  );
}
