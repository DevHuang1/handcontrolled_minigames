"use client";

type NitroSpeedOverlayProps = {
  active: boolean;
  accent?: string;
  className?: string;
};

const STREAK_ANGLES = [
  2, 11, 20, 29, 38, 47, 56, 65, 74, 83, 92, 101, 110, 119, 128, 137, 146, 155,
  164, 173, 182, 191, 200, 209, 218, 227, 236, 245, 254, 263, 272, 281, 290,
  299, 308, 317, 326, 335, 344, 353,
] as const;

/**
 * Cinema-grade peripheral warp speed-lines, chromatic edge glow, and bottom
 * afterburner heat-bloom shown while nitro boost is active. Leaves the center
 * driving lane crystal clear.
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
          0% { transform: scale(0.92); opacity: 0.78; }
          50% { transform: scale(1.08); opacity: 1; }
          100% { transform: scale(1.22); opacity: 0.58; }
        }
        @keyframes nitroWarpMid {
          0% { transform: scale(1.0); opacity: 0.92; }
          50% { transform: scale(1.16); opacity: 0.55; }
          100% { transform: scale(0.94); opacity: 0.88; }
        }
        @keyframes nitroRimPulse {
          0%, 100% { opacity: 0.84; }
          50% { opacity: 1; }
        }
      `}</style>

      {/* Dual-tone chromatic peripheral vignette (cyan + subtle indigo/violet rim) */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, transparent 48%, ${accent}22 72%, ${accent}55 90%, #818cf870 100%)`,
          animation: active ? "nitroRimPulse 0.42s ease-in-out infinite" : undefined,
        }}
      />

      {/* Bottom afterburner exhaust bloom behind the car */}
      <div
        className="absolute inset-x-0 bottom-0 h-1/3"
        style={{
          background: `radial-gradient(ellipse 46% 85% at 50% 108%, ${accent}44 0%, ${accent}16 48%, transparent 78%)`,
        }}
      />

      {/* Layer 1: Primary fast radial streaks */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpFast 0.28s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 !== 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 4 === 0 ? 33 : 39;
          const outerR = 75;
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
              stroke={idx % 6 === 0 ? "#ffffff" : idx % 8 === 0 ? "#a5b4fc" : accent}
              strokeOpacity={idx % 4 === 0 ? 0.65 : 0.38}
              strokeWidth={idx % 6 === 0 ? 0.48 : 0.26}
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      {/* Layer 2: Offset counter-phase warp streaks */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        style={
          active
            ? { animation: "nitroWarpMid 0.22s linear infinite" }
            : undefined
        }
      >
        {STREAK_ANGLES.map((deg, idx) => {
          if (idx % 2 === 0) return null;
          const rad = (deg * Math.PI) / 180;
          const innerR = idx % 3 === 0 ? 36 : 42;
          const outerR = 75;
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
              stroke={idx % 5 === 0 ? "#e0f2fe" : accent}
              strokeOpacity={0.44}
              strokeWidth={0.3}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
