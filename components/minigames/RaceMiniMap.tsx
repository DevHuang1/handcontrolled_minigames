"use client";

import {
  RACE_TRACKS,
  trackToMiniMap,
  type RaceTrackId,
} from "@/lib/racing";

export type MiniMapCar = {
  id: string;
  x: number;
  z: number;
  heading?: number;
  color: string;
  label: string;
  player?: boolean;
};

type RaceMiniMapProps = {
  trackId: RaceTrackId;
  cars: readonly MiniMapCar[];
  className?: string;
};

export default function RaceMiniMap({
  trackId,
  cars,
  className = "",
}: RaceMiniMapProps) {
  const track = RACE_TRACKS[trackId];
  return (
    <div
      className={`pointer-events-none rounded-xl border border-white/12 bg-black/65 p-2 backdrop-blur-md ${className}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.16em]">
        <span className="text-white/40">Track</span>
        <span className="truncate text-white/60">{track.name}</span>
      </div>
      <svg
        viewBox="0 0 100 100"
        className="block aspect-square w-full"
        role="img"
        aria-label={`${track.name} minimap with ${cars.length} cars`}
      >
        <path
          d={track.svgPath}
          fill="none"
          stroke="rgba(248,250,252,0.13)"
          strokeWidth="10"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={track.svgPath}
          fill="none"
          stroke="rgba(248,250,252,0.38)"
          strokeWidth="1.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {cars.map((car) => {
          const point = trackToMiniMap(trackId, car.x, car.z);
          const heading = car.heading ?? 0;
          const dx = Math.sin(heading) * 4.2;
          const dy = Math.cos(heading) * 4.2;
          return (
            <g key={car.id}>
              {car.player && (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="5.2"
                  fill="none"
                  stroke={car.color}
                  strokeWidth="0.9"
                  opacity="0.55"
                />
              )}
              <line
                x1={point.x}
                y1={point.y}
                x2={point.x + dx}
                y2={point.y + dy}
                stroke={car.color}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle
                cx={point.x}
                cy={point.y}
                r="3.4"
                fill={car.color}
                stroke="#05070f"
                strokeWidth="0.8"
              />
              <text
                x={point.x}
                y={point.y + 0.1}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="2.7"
                fontWeight="700"
                fill="#05070f"
              >
                {car.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
