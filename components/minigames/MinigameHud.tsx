"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { playUiConfirm } from "@/lib/audio";

function ScorePips({
  score,
  winScore,
  color,
  align = "left",
}: {
  score: number;
  winScore: number;
  color: string;
  align?: "left" | "right";
}) {
  return (
    <div
      className={`mt-1 flex gap-1 ${align === "right" ? "justify-end" : ""}`}
      aria-hidden="true"
    >
      {Array.from({ length: winScore }, (_, index) => (
        <span
          key={index}
          className="h-1.5 w-3 rounded-full transition-all duration-300"
          style={{
            backgroundColor:
              index < score ? color : "rgba(255,255,255,0.14)",
            boxShadow: index < score ? `0 0 8px ${color}66` : undefined,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Broadcast-style score bug shared by the hand-controlled arenas. Big tabular
 * scores, first-to pips, and a quiet sublabel keep the match state readable at
 * a glance without covering the playfield on desktop; on phones it drops below
 * the top-left button cluster.
 */
export function ArenaScoreBug({
  leftLabel,
  leftScore,
  rightLabel,
  rightScore,
  winScore,
  sublabel,
  rallyCount,
  leftAccent = "#22d3ee",
  rightAccent = "#fb7185",
}: {
  leftLabel: string;
  leftScore: number;
  rightLabel: string;
  rightScore: number;
  winScore?: number;
  sublabel?: string;
  rallyCount?: number;
  leftAccent?: string;
  rightAccent?: string;
}) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-[5.5rem] z-20 w-[min(92vw,30rem)] -translate-x-1/2 sm:top-20 lg:top-4">
      <div className="rounded-2xl border border-white/15 bg-black/60 px-4 py-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl light:border-stone-300/70 light:bg-[#fffdf8]/90 sm:px-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="min-w-0">
            <div
              className="truncate font-mono text-[9px] font-bold uppercase tracking-[0.2em]"
              style={{ color: leftAccent }}
            >
              {leftLabel}
            </div>
            <div className="text-3xl font-black tabular-nums leading-none text-white light:text-stone-900">
              {leftScore}
            </div>
            {winScore ? (
              <ScorePips score={leftScore} winScore={winScore} color={leftAccent} />
            ) : null}
          </div>

          <div className="px-1 text-center">
            <div className="text-lg font-black italic text-white/25">VS</div>
            {winScore ? (
              <div className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/35 light:text-stone-500">
                First to {winScore}
              </div>
            ) : null}
          </div>

          <div className="min-w-0 text-right">
            <div
              className="truncate font-mono text-[9px] font-bold uppercase tracking-[0.2em]"
              style={{ color: rightAccent }}
            >
              {rightLabel}
            </div>
            <div className="text-3xl font-black tabular-nums leading-none text-white light:text-stone-900">
              {rightScore}
            </div>
            {winScore ? (
              <ScorePips
                score={rightScore}
                winScore={winScore}
                color={rightAccent}
                align="right"
              />
            ) : null}
          </div>
        </div>

        {(sublabel || (rallyCount ?? 0) > 1) && (
          <div className="mt-1.5 flex items-center justify-center gap-2 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-white/45 light:text-stone-500">
            {sublabel && <span>{sublabel}</span>}
            {(rallyCount ?? 0) > 1 && (
              <span className="rounded-full border border-cyan-400/35 bg-cyan-400/15 px-2 py-0.5 font-mono text-[9px] font-bold tracking-normal text-cyan-200 light:text-teal-800">
                Rally {rallyCount}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Full-result card shown when a match ends. It replaces the old passive pill so
 * the result is unmissable and Play again is right where the player is looking.
 */
export function ArenaWinnerOverlay({
  title,
  subtitle,
  accent = "#f59e0b",
  onRematch,
  onExit,
  rematchLabel = "Play again",
}: {
  title: string;
  subtitle?: string;
  accent?: string;
  onRematch: () => void;
  onExit?: () => void;
  rematchLabel?: string;
}) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div
        className="w-full max-w-sm rounded-3xl border bg-[#070b14]/95 p-6 text-center shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-xl light:border-stone-300 light:bg-[#fffdf8]"
        style={{ borderColor: `${accent}80` }}
      >
        <div
          className="font-mono text-[10px] font-bold uppercase tracking-[0.3em]"
          style={{ color: accent }}
        >
          Match over
        </div>
        <div className="mt-2 text-4xl font-black tracking-tight text-white light:text-stone-900">
          {title}
        </div>
        {subtitle && (
          <p className="mt-2 text-sm leading-relaxed text-white/55 light:text-stone-600">
            {subtitle}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="accent"
            onClick={() => {
              playUiConfirm();
              onRematch();
            }}
            className="min-w-36"
          >
            ↻ {rematchLabel}
          </Button>
          {onExit && (
            <Button variant="outline" onClick={onExit}>
              ← All games
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Cinematic edge vignette + top/bottom scrims over the 3D view. Pure CSS,
 * sits below every HUD element (z-20) and above the WebGL canvas, giving the
 * arenas the same photographic depth as the racing screens at zero GPU cost.
 */
export function ArenaVignette() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5]"
      style={{
        background:
          "radial-gradient(ellipse 78% 68% at 50% 46%, transparent 58%, rgba(1,4,10,0.42) 100%), linear-gradient(to bottom, rgba(2,6,12,0.22), transparent 18%, transparent 84%, rgba(2,6,12,0.26))",
      }}
    />
  );
}

/** Bottom-left control hint panel with a live status line. */
export function ArenaControlHint({
  eyebrow,
  accent = "#22d3ee",
  statusMessage,
  children,
}: {
  eyebrow: string;
  accent?: string;
  statusMessage?: string;
  children: ReactNode;
}) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-20 max-w-[min(92vw,30rem)] rounded-2xl border border-white/14 bg-black/60 px-4 py-3 shadow-[0_16px_40px_rgba(0,0,0,0.4)] backdrop-blur-xl light:border-stone-300/70 light:bg-[#fffdf8]/90 sm:bottom-4 sm:left-4">
      <div className="flex items-center gap-2 font-mono text-[9px] font-bold uppercase tracking-[0.22em]">
        <span
          className="h-1.5 w-1.5 animate-pulse rounded-full"
          style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }}
        />
        <span style={{ color: accent }}>{eyebrow}</span>
      </div>
      <div className="mt-1 text-xs leading-relaxed text-white/75 light:text-stone-700">
        {children}
      </div>
      {statusMessage && (
        <div className="mt-1 text-[11px] text-white/40 light:text-stone-500">
          {statusMessage}
        </div>
      )}
    </div>
  );
}

/** Bottom-right side / input-state chip. */
export function ArenaStatusChip({
  label,
  detail,
  live = false,
}: {
  label: string;
  detail: string;
  live?: boolean;
}) {
  return (
    <div className="pointer-events-none absolute bottom-3 right-3 z-20 hidden rounded-xl border border-white/12 bg-black/55 px-3 py-2 text-right shadow-lg backdrop-blur-md light:border-stone-300/70 light:bg-[#fffdf8]/90 sm:bottom-4 sm:right-4 md:block">
      <div className="flex items-center justify-end gap-1.5 text-[11px] font-semibold text-white/85 light:text-stone-800">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            live ? "animate-pulse bg-emerald-400" : "bg-zinc-500"
          }`}
        />
        {label}
      </div>
      <div className="text-[10px] text-white/45 light:text-stone-500">
        {detail}
      </div>
    </div>
  );
}
