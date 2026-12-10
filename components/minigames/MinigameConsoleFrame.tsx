"use client";

import type { ReactNode } from "react";
import SoundToggleButton from "@/components/SoundToggleButton";
import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";

type MinigameConsoleFrameProps = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  accent?: string;
  cover: string;
  brandLabel?: string;
  statusLabel?: string;
  statusTone?: "info" | "success" | "warning";
  backLabel?: string;
  onBack?: () => void;
  actions?: ReactNode;
  children: ReactNode;
};

const TONE_CLASS: Record<
  NonNullable<MinigameConsoleFrameProps["statusTone"]>,
  string
> = {
  info: "border-white/20 bg-white/5 text-white/70",
  success: "border-emerald-300/35 bg-emerald-400/10 text-emerald-200",
  warning: "border-amber-300/35 bg-amber-400/10 text-amber-200",
};

/**
 * Full-bleed console shell shared by the non-racing minigame menus. It mirrors
 * the PlayStation library and the racing screens (cover art, big type, accent
 * glow) so every game menu feels like part of the same system instead of a
 * plain settings card.
 */
export default function MinigameConsoleFrame({
  eyebrow,
  title,
  subtitle,
  accent = "#22d3ee",
  cover,
  brandLabel = "Sentio Arena",
  statusLabel,
  statusTone = "info",
  backLabel = "All games",
  onBack,
  actions,
  children,
}: MinigameConsoleFrameProps) {
  return (
    <main className="relative flex min-h-full flex-col overflow-hidden bg-[#03050c] text-white">
      <style>{`
        @keyframes minigame-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes minigame-cover { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: scale(1); } }
      `}</style>
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${cover})`,
          filter: "saturate(1.08)",
          animation: "minigame-cover 700ms ease-out",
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
              {brandLabel}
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

      <section className="relative z-20 flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-8 lg:px-12">
        <div
          className="flex flex-wrap items-end justify-between gap-4"
          style={{ animation: "minigame-rise 500ms ease-out" }}
        >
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
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/60">
                {subtitle}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>

        <div className="mt-6 flex min-h-0 flex-1 flex-col">{children}</div>
      </section>
    </main>
  );
}

export function MinigameModeTile({
  title,
  description,
  meta,
  accent = "#22d3ee",
  primary = false,
  onClick,
}: {
  title: string;
  description: string;
  meta: string;
  accent?: string;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        playUiClick();
        onClick();
      }}
      className="group w-full rounded-2xl border p-4 text-left backdrop-blur-xl transition hover:-translate-y-0.5 hover:bg-white/[0.07]"
      style={{
        borderColor: primary ? accent : "rgba(255,255,255,0.14)",
        backgroundColor: primary ? `${accent}1f` : "rgba(0,0,0,0.45)",
        boxShadow: primary ? `0 0 32px ${accent}26` : undefined,
      }}
    >
      <div
        className="font-mono text-[9px] font-semibold uppercase tracking-[0.22em]"
        style={{ color: accent }}
      >
        {meta}
      </div>
      <div className="mt-1.5 text-lg font-black text-white">{title}</div>
      <p className="mt-1 text-xs leading-relaxed text-white/55">{description}</p>
      <div
        className="mt-3 text-[11px] font-bold uppercase tracking-[0.16em] transition group-hover:translate-x-0.5"
        style={{ color: accent }}
      >
        Play →
      </div>
    </button>
  );
}

export function HowToPlay({
  steps,
  accent = "#22d3ee",
}: {
  steps: { title: string; body: string }[];
  accent?: string;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-3">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.28em] text-white/45">
          How to play
        </span>
        <span className="h-px flex-1 bg-white/10" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {steps.map((step, index) => (
          <div
            key={step.title}
            className="rounded-2xl border border-white/12 bg-black/45 p-4 backdrop-blur-xl"
          >
            <div
              className="flex h-7 w-7 items-center justify-center rounded-full border font-mono text-[11px] font-black"
              style={{
                color: accent,
                borderColor: `${accent}66`,
                backgroundColor: `${accent}14`,
              }}
            >
              {index + 1}
            </div>
            <div className="mt-2.5 text-sm font-bold text-white">
              {step.title}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-white/50">
              {step.body}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
