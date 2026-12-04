"use client";

import {
  RESOLUTION_PRESETS,
  nextResolutionPreset,
  setResolutionPreset,
  type ResolutionPreset,
} from "@/lib/racingSettings";

type RaceTelemetryBadgeProps = {
  fps: number;
  pingMs: number | null;
  online: boolean;
  resolution: ResolutionPreset;
  className?: string;
};

export default function RaceTelemetryBadge({
  fps,
  pingMs,
  online,
  resolution,
  className = "",
}: RaceTelemetryBadgeProps) {
  const fpsTone =
    fps >= 50
      ? "text-emerald-300"
      : fps >= 30
        ? "text-amber-300"
        : "text-rose-300";

  const pingTone =
    pingMs === null
      ? "text-white/45"
      : pingMs < 60
        ? "text-emerald-300"
        : pingMs <= 140
          ? "text-amber-300"
          : "text-rose-300";

  const pingDot =
    pingMs === null
      ? "bg-white/30"
      : pingMs < 60
        ? "bg-emerald-400"
        : pingMs <= 140
          ? "bg-amber-400"
          : "bg-rose-400";

  const resLabel =
    RESOLUTION_PRESETS.find((item) => item.id === resolution)?.shortLabel ??
    "AUTO";

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-lg border border-white/12 bg-black/55 px-2.5 py-1.5 font-mono text-[10px] backdrop-blur-md ${className}`}
    >
      <span className="flex items-center gap-1 tabular-nums">
        <span className="text-white/40">FPS</span>
        <span className={`font-bold ${fpsTone}`}>{fps > 0 ? fps : "—"}</span>
      </span>

      <span className="h-3 w-px bg-white/12" />

      <span className="flex items-center gap-1.5 tabular-nums">
        <span className={`h-1.5 w-1.5 rounded-full ${pingDot}`} />
        <span className="text-white/40">PING</span>
        <span className={`font-bold ${pingTone}`}>
          {online ? (pingMs !== null ? `${pingMs}ms` : "…") : "LOCAL"}
        </span>
      </span>

      <span className="h-3 w-px bg-white/12" />

      <button
        type="button"
        onClick={() => setResolutionPreset(nextResolutionPreset(resolution))}
        title="Click to cycle render resolution"
        className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.1em] text-cyan-200 transition hover:border-cyan-300/50 hover:bg-cyan-400/15"
      >
        RES {resLabel}
      </button>
    </div>
  );
}
