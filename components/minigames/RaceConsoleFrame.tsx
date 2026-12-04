"use client";

import type { ReactNode } from "react";
import SoundToggleButton from "@/components/SoundToggleButton";
import { Button } from "@/components/ui/button";

type RaceConsoleFrameProps = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  accent?: string;
  statusLabel?: string;
  statusTone?: "info" | "success" | "warning";
  backLabel?: string;
  onBack?: () => void;
  secondaryBackLabel?: string;
  onSecondaryBack?: () => void;
  actions?: ReactNode;
  children: ReactNode;
  contentClassName?: string;
  hideSubtitleOnSmall?: boolean;
};

const TONE_CLASS: Record<
  NonNullable<RaceConsoleFrameProps["statusTone"]>,
  string
> = {
  info: "border-white/20 bg-white/5 text-white/70",
  success: "border-emerald-300/35 bg-emerald-400/10 text-emerald-200",
  warning: "border-amber-300/35 bg-amber-400/10 text-amber-200",
};

/**
 * Shared full-bleed console shell for the Neon GP screens that sit between the
 * cover-art library and the race itself. It mirrors the library's big-type,
 * cover-art treatment so the game does not collapse into a settings page.
 */
export default function RaceConsoleFrame({
  eyebrow,
  title,
  subtitle,
  accent = "#22d3ee",
  statusLabel,
  statusTone = "info",
  backLabel = "Back",
  onBack,
  secondaryBackLabel,
  onSecondaryBack,
  actions,
  children,
  contentClassName = "",
  hideSubtitleOnSmall = false,
}: RaceConsoleFrameProps) {
  return (
    <main className="relative flex min-h-full flex-col overflow-hidden bg-[#03050c] text-white">
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: "url(/minigames/racing.svg)",
          filter: "saturate(1.08)",
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(3,5,12,0.99)_0%,rgba(3,5,12,0.92)_36%,rgba(3,5,12,0.38)_72%,rgba(3,5,12,0.78)_100%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(3,5,12,0.99)_0%,rgba(3,5,12,0.55)_45%,rgba(3,5,12,0.6)_100%)]" />
      <div
        className="pointer-events-none absolute -right-40 top-10 h-[34rem] w-[34rem] rounded-full blur-[120px]"
        style={{ backgroundColor: `${accent}22` }}
      />

      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-6 py-5 lg:px-12">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/5 shadow-[0_0_28px_rgba(255,255,255,0.12)]">
            <span className="text-lg font-black tracking-tighter">S</span>
          </div>
          <div className="hidden sm:block">
            <div className="text-[10px] font-semibold uppercase tracking-[0.4em] text-white/55">
              Sentio
            </div>
            <div className="text-sm font-medium tracking-[0.16em] text-white/90">
              NEON GRAND PRIX
            </div>
          </div>
          {onBack && (
            <Button
              variant="outline"
              size="sm"
              onClick={onBack}
              className="border-white/20 bg-black/30 text-white/75 hover:bg-white/10 hover:text-white"
            >
              ← {backLabel}
            </Button>
          )}
          {onSecondaryBack && secondaryBackLabel && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onSecondaryBack}
              className="text-white/45 hover:bg-white/10 hover:text-white"
            >
              {secondaryBackLabel}
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {statusLabel && (
            <span
              className={`hidden rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] sm:inline ${TONE_CLASS[statusTone]}`}
            >
              {statusLabel}
            </span>
          )}
          <SoundToggleButton
            variant="outline"
            size="sm"
            showLabel={false}
            className="border-white/20 bg-black/30 text-white hover:bg-white/10"
          />
        </div>
      </header>

      <section className="relative z-20 flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 lg:px-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-3xl">
            <p
              className="font-mono text-[10px] uppercase tracking-[0.4em]"
              style={{ color: accent }}
            >
              {eyebrow}
            </p>
            <h1 className="mt-2 text-5xl font-black tracking-[-0.045em] text-white drop-shadow-[0_8px_30px_rgba(0,0,0,0.75)] sm:text-6xl xl:text-7xl">
              {title}
            </h1>
            {subtitle && (
              <p
                className={`mt-3 max-w-2xl text-sm leading-relaxed text-white/60 ${
                  hideSubtitleOnSmall ? "hidden sm:block" : ""
                }`}
              >
                {subtitle}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>

        <div className={`mt-6 flex min-h-0 flex-1 flex-col ${contentClassName}`}>
          {children}
        </div>
      </section>
    </main>
  );
}
