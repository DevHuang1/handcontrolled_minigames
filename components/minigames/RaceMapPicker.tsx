"use client";

import { useState } from "react";
import { playUiClick } from "@/lib/audio";
import MapShowroom3D from "@/components/minigames/MapShowroom3D";
import { RACE_TRACK_LIST, type RaceTrackId } from "@/lib/racing";

type RaceMapPickerProps = {
  trackId: RaceTrackId;
  onTrackChange: (next: RaceTrackId) => void;
  label?: string;
  className?: string;
};

const NFS_TRACKS = RACE_TRACK_LIST.filter((track) => Boolean(track.mapUrl));

/** Compact quick-pick for the imported NFS sprint maps. */
export default function RaceMapPicker({
  trackId,
  onTrackChange,
  label = "NFS Sprint Map",
  className = "",
}: RaceMapPickerProps) {
  const [galleryOpen, setGalleryOpen] = useState(false);

  return (
    <div
      className={`rounded-2xl border border-cyan-300/25 bg-cyan-400/[0.045] p-3 ${className}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-[0.22em] text-cyan-200/80">
          {label}
        </span>
        <button
          type="button"
          onClick={() => {
            playUiClick();
            setGalleryOpen(true);
          }}
          className="rounded-full border border-cyan-300/30 bg-cyan-400/10 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.14em] text-cyan-100 transition hover:border-cyan-200/60 hover:bg-cyan-400/20"
        >
          3D gallery →
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {NFS_TRACKS.map((track) => {
          const active = track.id === trackId;
          const distance = track.raceLength ?? track.totalLength;
          return (
            <button
              key={track.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                playUiClick();
                onTrackChange(track.id);
              }}
              className={`group min-w-0 rounded-xl border p-2 text-left transition ${
                active
                  ? "border-cyan-300/70 bg-cyan-400/15 shadow-[0_0_20px_rgba(34,211,238,0.14)]"
                  : "border-white/12 bg-black/35 hover:border-white/30 hover:bg-white/[0.06]"
              }`}
            >
              <div className="flex items-center gap-2">
                <svg
                  viewBox="0 0 100 100"
                  className="h-8 w-8 shrink-0 rounded-md bg-black/45 p-1"
                  aria-hidden="true"
                >
                  <path
                    d={track.svgPath}
                    fill="none"
                    stroke={active ? "#22d3ee" : "#94a3b8"}
                    strokeWidth="8"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-bold text-white">
                    {track.name}
                  </div>
                  <div className="font-mono text-[8px] uppercase tracking-[0.1em] text-white/35">
                    Sprint ·{" "}
                    {distance >= 1000
                      ? `${(distance / 1000).toFixed(1)} km`
                      : `${Math.round(distance)} m`}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {galleryOpen && (
        <MapShowroom3D
          trackId={trackId}
          onTrackChange={onTrackChange}
          onContinue={() => setGalleryOpen(false)}
          onCancel={() => setGalleryOpen(false)}
        />
      )}
    </div>
  );
}
