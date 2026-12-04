"use client";

const PS_SHAPES = [
  { glyph: "△", className: "text-emerald-400" },
  { glyph: "○", className: "text-rose-400" },
  { glyph: "✕", className: "text-sky-400" },
  { glyph: "□", className: "text-pink-400" },
] as const;

const NITRO_SEGMENTS = 20;

export type NitroHudProps = {
  nitro: number;
  boosting?: boolean;
  label?: string;
  accent?: string;
  compact?: boolean;
  className?: string;
};

/**
 * PlayStation-flavoured nitrogen gauge. The segmented tank, face-button motif,
 * and R2 prompt are intentionally console-like rather than another neon panel.
 */
export default function NitroHud({
  nitro,
  boosting = false,
  label = "Nitro",
  accent = "#38bdf8",
  compact = false,
  className = "",
}: NitroHudProps) {
  const value = Math.max(0, Math.min(100, nitro));
  const filled = Math.round((value / 100) * NITRO_SEGMENTS);
  const full = value >= 99.5;
  const status = boosting ? "Boost active" : full ? "Full tank" : "R2 / Shift";

  if (compact) {
    return (
      <div
        className={`flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/65 px-2 py-1 backdrop-blur-md ${
          boosting ? "border-sky-300/70 shadow-[0_0_18px_rgba(56,189,248,0.4)]" : ""
        } ${className}`}
        aria-label={`${label} ${Math.round(value)} percent`}
      >
        <span className="grid h-4 w-5 shrink-0 place-items-center rounded-[4px] bg-[#0070d1] font-mono text-[6px] font-black text-white">
          R2
        </span>
        <span className="font-mono text-[7px] font-bold uppercase tracking-[0.14em] text-white/55">
          {label}
        </span>
        <div className="flex h-1.5 min-w-0 flex-1 gap-[1px]">
          {Array.from({ length: NITRO_SEGMENTS }, (_, index) => (
            <span
              key={index}
              className="h-full flex-1 rounded-[1px]"
              style={{
                backgroundColor:
                  index < filled ? accent : "rgba(255,255,255,0.1)",
                boxShadow:
                  index < filled && boosting
                    ? `0 0 5px ${accent}`
                    : undefined,
              }}
            />
          ))}
        </div>
        <span className="w-6 shrink-0 text-right font-mono text-[7px] font-bold tabular-nums text-white/70">
          {Math.round(value)}%
        </span>
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-none select-none rounded-2xl border border-white/15 bg-[#040914]/85 px-3 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-colors ${
        boosting
          ? "border-sky-300/70 shadow-[0_0_34px_rgba(56,189,248,0.35)]"
          : full
            ? "border-sky-400/35"
            : ""
      } ${className}`}
      aria-label={`${label} ${Math.round(value)} percent${boosting ? ", boosting" : ""}`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`grid h-6 w-7 shrink-0 place-items-center rounded-md border font-mono text-[8px] font-black tracking-tight text-white shadow-inner ${
            boosting
              ? "border-sky-200/80 bg-[#0b8ce8]"
              : "border-white/25 bg-[#0070d1]"
          }`}
        >
          R2
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[8px] font-bold uppercase tracking-[0.28em] text-white/55">
              {label}
            </span>
            <span
              className={`font-mono text-[10px] font-black tabular-nums ${
                boosting ? "text-sky-200" : "text-white/80"
              }`}
            >
              {Math.round(value)}%
            </span>
          </div>
          <div className="mt-1 flex h-2.5 gap-[2px] rounded-[3px] border border-white/10 bg-black/50 p-[2px]">
            {Array.from({ length: NITRO_SEGMENTS }, (_, index) => (
              <span
                key={index}
                className="h-full flex-1 rounded-[1px] transition-colors"
                style={{
                  backgroundColor:
                    index < filled ? accent : "rgba(255,255,255,0.09)",
                  boxShadow:
                    index < filled && boosting
                      ? `0 0 6px ${accent}`
                      : undefined,
                }}
              />
            ))}
          </div>
        </div>
        <span
          aria-hidden="true"
          className="hidden shrink-0 items-center gap-0.5 font-sans text-[11px] font-black leading-none sm:flex"
        >
          {PS_SHAPES.map((shape) => (
            <span key={shape.glyph} className={shape.className}>
              {shape.glyph}
            </span>
          ))}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between font-mono text-[7px] uppercase tracking-[0.18em]">
        <span
          className={boosting ? "font-bold text-sky-300" : "text-white/35"}
        >
          {status}
        </span>
        <span className="text-white/25">N₂O tank</span>
      </div>
    </div>
  );
}
