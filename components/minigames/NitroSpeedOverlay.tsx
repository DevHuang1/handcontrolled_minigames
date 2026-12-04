"use client";

type NitroSpeedOverlayProps = {
  active: boolean;
  accent?: string;
  className?: string;
};

const STREAK_ANGLES = [
  4, 15, 26, 37, 48, 59, 71, 83, 95, 107, 119, 131, 143, 155, 167, 178, 190,
  202, 214, 226, 238, 250, 262, 274, 286, 298, 310, 322, 334, 346, 355,
] as const;

/**
 * Animated peripheral warp speed-lines and cyan rim vignette shown while nitro
 * boost is active. Leaves the center of the viewport unobstructed.
 */
export default function NitroSpeedOverlay({
  active,
  accent = "#38bdf8",
  className = "",
}: NitroSpeedOverlayProps) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none overflow-hidden transition-opacity duration-200 ${
        active ? "opacity-100" : "opacity-0"
      } ${className}`}
    >
      <style>{`
        @keyframes nitroWarpOut {
          0% { transform: scale(0.94); opacity: 0.72; }
          50% { transform: scale(1.06); opacity: 1; }
          100% { transform: scale(1.16); opacity: 0.65; }
        }
        @keyframes nitroWarpOutAlt {
          0% { transform: scale(1.02); opacity: 0.88; }
          50% { transform: scale(1.14); opacity: 0.55; }
          100% { transform: scale(0.96); opacity: 0.85; }
        }
      `}</style>
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, transparent 50%, ${accent}24 78%, ${accent}5e 100%)`,
        }}
      />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpOut 0.34s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 !== 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 4 === 0 ? 35 : 40;
          const outerR = 74;
          const x1 = 50 + Math.cos(rad) * innerR;
          const y1 = 50 + Math.sin(rad) * innerR;
          const x2 = 50 + Math.cos(rad) * outerR;
          const y2 = 50 + Math.sin(rad) * outerR;
          return (
            <line
              key={deg}
              x1={x1.toFixed(2)}
              y1={y1.toFixed(2)}
              x2={x2.toFixed(2)}
              y2={y2.toFixed(2)}
              stroke={idx % 6 === 0 ? "#f0f9ff" : accent}
              strokeOpacity={idx % 4 === 0 ? 0.55 : 0.34}
              strokeWidth={idx % 6 === 0 ? 0.42 : 0.24}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpOutAlt 0.28s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 === 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 3 === 0 ? 37 : 42;
          const outerR = 74;
          const x1 = 50 + Math.cos(rad) * innerR;
          const y1 = 50 + Math.sin(rad) * innerR;
          const x2 = 50 + Math.cos(rad) * outerR;
          const y2 = 50 + Math.sin(rad) * outerR;
          return (
            <line
              key={deg}
              x1={x1.toFixed(2)}
              y1={y1.toFixed(2)}
              x2={x2.toFixed(2)}
              y2={y2.toFixed(2)}
              stroke={idx % 5 === 0 ? "#bae6fd" : accent}
              strokeOpacity={0.36}
              strokeWidth={0.28}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
