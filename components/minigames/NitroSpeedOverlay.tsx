"use client";

type NitroSpeedOverlayProps = {
  active: boolean;
  accent?: string;
  className?: string;
};

const STREAK_ANGLES = [
  4, 16, 28, 40, 52, 64, 76, 88, 100, 112, 124, 136, 148, 160, 172, 184, 196,
  208, 220, 232, 244, 256, 268, 280, 292, 304, 316, 328, 340, 352,
] as const;

/**
 * Subtle rim-only warp speed-lines and peripheral edge glow shown while nitro
 * boost is active, keeping the car and driving lane completely unobstructed.
 */
export default function NitroSpeedOverlay({
  active,
  accent = "#38bdf8",
  className = "",
}: NitroSpeedOverlayProps) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none overflow-hidden transition-opacity duration-150 ${
        active ? "opacity-100" : "opacity-0"
      } ${className}`}
    >
      <style>{`
        @keyframes nitroWarpFast {
          0% { transform: scale(0.98); opacity: 0.55; }
          50% { transform: scale(1.06); opacity: 0.8; }
          100% { transform: scale(1.14); opacity: 0.45; }
        }
        @keyframes nitroWarpMid {
          0% { transform: scale(1.02); opacity: 0.65; }
          50% { transform: scale(1.1); opacity: 0.42; }
          100% { transform: scale(0.99); opacity: 0.6; }
        }
      `}</style>

      {/* Subtle rim-only peripheral vignette — center 70% stays completely clear */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, transparent 68%, ${accent}14 86%, ${accent}34 100%)`,
        }}
      />

      {/* Layer 1: Rim-only radial speed streaks */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpFast 0.3s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 !== 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 4 === 0 ? 45 : 48;
          const outerR = 72;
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
              stroke={idx % 6 === 0 ? "#e0f2fe" : accent}
              strokeOpacity={idx % 4 === 0 ? 0.36 : 0.22}
              strokeWidth={idx % 6 === 0 ? 0.28 : 0.18}
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      {/* Layer 2: Counter-phase rim streaks */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpMid 0.24s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 === 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 3 === 0 ? 46 : 49;
          const outerR = 72;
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
              strokeOpacity={0.26}
              strokeWidth={0.2}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
