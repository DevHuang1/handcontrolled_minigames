"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export type PlayableGameId =
  | "chess3d"
  | "chess2d"
  | "checkers"
  | "oddParts"
  | "wand"
  | "pong"
  | "airHockey"
  | "badminton"
  | "racing";

type GameCatalogEntry = {
  id: PlayableGameId;
  title: string;
  emoji: string;
  category: string;
  controls: string;
  blurb: string;
  cover: string;
  accent: string;
  accentSoft: string;
  secondaryAction?: {
    id: PlayableGameId;
    label: string;
  };
};

const GAME_CATALOG: GameCatalogEntry[] = [
  {
    id: "chess3d",
    title: "3D Hand Chess",
    emoji: "♟️",
    category: "Flagship · Emotion-Adaptive",
    controls: "Palm to aim · Fist to grab · Dwell or palm to place",
    blurb:
      "The original Sentio emotion-adaptive Chess experience — play face-to-face in 3D with hand gestures, 3D avatars, and online rooms, or open the classic 2D board.",
    cover: "/minigames/chess.svg",
    accent: "#f59e0b",
    accentSoft: "rgba(245, 158, 11, 0.18)",
    secondaryAction: {
      id: "chess2d",
      label: "Classic 2D Board",
    },
  },
  {
    id: "racing",
    title: "Neon GP",
    emoji: "🏎️",
    category: "Racing · 1v1 Split & Online",
    controls: "Phone steering wheel · W/S/A/D fallback",
    blurb:
      "Ten laps around expanded high-speed circuits. Split screen puts two phone steering wheels on one display, or race a friend across two devices with host-authoritative physics.",
    cover: "/minigames/racing.svg",
    accent: "#22d3ee",
    accentSoft: "rgba(34, 211, 238, 0.18)",
  },
  {
    id: "checkers",
    title: "Checkers",
    emoji: "⚫",
    category: "Board · 3D Hand Arena",
    controls: "Fist to grab · Open palm to drop · Click also works",
    blurb:
      "Mandatory captures, kings, and multi-jumps on a 3D walnut board. Practice vs AI, local pass-and-play, or online rooms.",
    cover: "/minigames/checkers.svg",
    accent: "#34d399",
    accentSoft: "rgba(52, 211, 153, 0.18)",
  },
  {
    id: "oddParts",
    title: "Odd Parts",
    emoji: "⚙️",
    category: "Puzzle · Repair Under Pressure",
    controls: "Slot weird rules · Rotate with ← → · Classic or Endless remix",
    blurb:
      "Remix mechanics from Chess, Ping Pong, Wand Duel, Neon GP, Air Hockey, and Badminton. Slot each wrong rule into its matching game before the core overloads.",
    cover: "/minigames/odd-parts.svg",
    accent: "#fbbf24",
    accentSoft: "rgba(251, 191, 36, 0.18)",
  },
  {
    id: "wand",
    title: "Wand Duel",
    emoji: "🪄",
    category: "Arcane · 6-Spell Drawing",
    controls: "Point index finger to draw Circle, Triangle, Square, Zigzag, ∞, or Spiral",
    blurb:
      "Draw 6 glowing arcane spells in mid-air — Shield, Fire Bolt, Frost Nova, Lightning, Arcane Heal, and Meteor — with live spell preview.",
    cover: "/minigames/wand-duel.svg",
    accent: "#c084fc",
    accentSoft: "rgba(192, 132, 252, 0.18)",
  },
  {
    id: "pong",
    title: "Ping Pong",
    emoji: "🏓",
    category: "Arcade · Depth & Reflex",
    controls: "Move hand left/right · Push forward for spin & power",
    blurb:
      "Fast 3D table tennis rallies with depth-powered returns against an animated 3D opponent or online friend.",
    cover: "/minigames/ping-pong.svg",
    accent: "#22d3ee",
    accentSoft: "rgba(34, 211, 238, 0.18)",
  },
  {
    id: "airHockey",
    title: "Air Hockey",
    emoji: "🥅",
    category: "Arcade · 3D Depth Rink",
    controls: "Glide left/right & push/pull depth to strike the puck",
    blurb:
      "Defend your goal and slap the puck across a neon rink using real 3D hand depth and lateral movement.",
    cover: "/minigames/air-hockey.svg",
    accent: "#f472b6",
    accentSoft: "rgba(244, 114, 182, 0.18)",
  },
  {
    id: "badminton",
    title: "Badminton",
    emoji: "🏸",
    category: "Sports · 3D Court",
    controls: "Raise and sweep your hand · Push forward to smash",
    blurb:
      "Track the shuttlecock in 3D with aerodynamic drag and depth-boosted smashes against a 3D court opponent.",
    cover: "/minigames/badminton.svg",
    accent: "#5eead4",
    accentSoft: "rgba(94, 234, 212, 0.18)",
  },
];

type GameHubProps = {
  onStartGame: (game: PlayableGameId) => void;
  onOpenLearningLab: () => void;
  theme: "dark" | "light";
  setTheme: (theme: "dark" | "light") => void;
  soundMuted: boolean;
  setSoundMuted: (muted: boolean) => void;
};

/**
 * Console-style game library shown as the first screen of the app.
 *
 * The selected cover fills the background, the hero shows the active game's
 * controls and artwork, and the bottom row is the actual game list. Keyboard
 * left/right and Enter mirror a console launcher; clicking a cover selects,
 * double-clicking (or Play) launches.
 */
export default function GameHub({
  onStartGame,
  onOpenLearningLab,
  theme,
  setTheme,
  soundMuted,
  setSoundMuted,
}: GameHubProps) {
  const [selected, setSelected] = useState(0);
  const current = GAME_CATALOG[selected];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setSelected((index) => (index + 1) % GAME_CATALOG.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setSelected(
          (index) => (index - 1 + GAME_CATALOG.length) % GAME_CATALOG.length,
        );
      } else if (event.key === "Enter") {
        const target = event.target as HTMLElement | null;
        if (
          target?.closest(
            "button, a, input, textarea, select, [contenteditable='true']",
          )
        ) {
          return;
        }
        onStartGame(current.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current.id, onStartGame]);

  return (
    <section
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#05070f] text-white"
      aria-label="Game Library"
    >
      <style>{`
        @keyframes hub-cover-in { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: scale(1); } }
        @keyframes hub-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>

      <div
        key={current.id}
        className="absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${current.cover})`,
          animation: "hub-cover-in 550ms ease-out",
        }}
      />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(3,5,12,0.97)_0%,rgba(3,5,12,0.88)_38%,rgba(3,5,12,0.25)_72%,rgba(3,5,12,0.55)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(3,5,12,0.99)_0%,rgba(3,5,12,0.25)_38%,rgba(3,5,12,0.1)_100%)]" />
      <div
        className="pointer-events-none absolute -right-40 top-10 h-[32rem] w-[32rem] rounded-full blur-[120px]"
        style={{ backgroundColor: current.accentSoft }}
      />

      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-6 py-5 lg:px-12">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-white/5 shadow-[0_0_26px_rgba(255,255,255,0.12)]">
            <span className="text-base font-black tracking-tighter">S</span>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.4em] text-white/55">
              Sentio
            </div>
            <div className="text-sm font-medium tracking-[0.16em] text-white/90">
              GAME LIBRARY
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden rounded-full border border-white/15 bg-black/30 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/60 sm:inline">
            Hand tracking · mouse fallback
          </span>
          <Button
            variant="outline"
            size="sm"
            className="border-white/20 bg-white/5 text-xs text-white/80 hover:border-white/40 hover:bg-white/10"
            onClick={onOpenLearningLab}
          >
            Learning &amp; AI Lab →
          </Button>
          <button
            type="button"
            aria-label={soundMuted ? "Enable sound" : "Mute sound"}
            title={soundMuted ? "Sound muted" : "Sound on"}
            onClick={() => setSoundMuted(!soundMuted)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-sm transition hover:border-white/35 hover:bg-white/10"
          >
            {soundMuted ? "🔇" : "🔊"}
          </button>
          <button
            type="button"
            aria-label="Toggle light / dark mode"
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-sm transition hover:border-white/35 hover:bg-white/10"
          >
            {theme === "dark" ? "☀️" : "🌙"}
          </button>
        </div>
      </header>

      <div className="relative z-20 flex min-h-0 flex-1 flex-col justify-center px-6 pb-2 lg:px-12">
        <div
          key={current.id}
          className="max-w-2xl"
          style={{ animation: "hub-rise 500ms ease-out" }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.22em]"
              style={{
                color: current.accent,
                backgroundColor: current.accentSoft,
              }}
            >
              {current.category}
            </span>
            <span className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/65">
              2 players
            </span>
            <span className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/65">
              Ready
            </span>
          </div>

          <h1 className="mt-7 text-5xl font-black tracking-[-0.045em] text-white drop-shadow-[0_8px_30px_rgba(0,0,0,0.8)] sm:text-6xl xl:text-7xl">
            {current.title}
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-white/70">
            {current.blurb}
          </p>
          <p className="mt-3 max-w-xl font-mono text-[11px] text-white/45">
            {current.controls}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-label={`Play ${current.title}`}
              onClick={() => onStartGame(current.id)}
              className="group flex items-center gap-3 rounded-full px-7 py-3 text-sm font-bold uppercase tracking-[0.16em] text-[#05070f] shadow-[0_12px_40px_rgba(0,0,0,0.5)] transition hover:scale-[1.03]"
              style={{ backgroundColor: current.accent }}
            >
              <span className="text-lg leading-none">▶</span>
              Play
            </button>
            {current.secondaryAction && (
              <button
                type="button"
                onClick={() => onStartGame(current.secondaryAction!.id)}
                className="rounded-full border border-white/20 bg-white/5 px-5 py-3 text-xs font-medium text-white/80 backdrop-blur-sm transition hover:border-white/40 hover:bg-white/10"
              >
                {current.secondaryAction.label}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-20 px-6 pb-6 pt-3 lg:px-12">
        <div className="mb-2 flex items-end justify-between">
          <div>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.32em] text-white/55">
              Your games
            </h2>
            <p className="mt-1 text-[10px] text-white/35">
              {GAME_CATALOG.length} games · ← → browse · Enter plays
            </p>
          </div>
          <span className="hidden text-[10px] uppercase tracking-[0.18em] text-white/35 sm:inline">
            All games · hand control
          </span>
        </div>

        <div className="flex gap-3 overflow-x-auto px-2 pb-2 pt-2 [scrollbar-width:none]">
          {GAME_CATALOG.map((entry, index) => {
            const active = index === selected;
            return (
              <button
                key={entry.id}
                type="button"
                aria-label={`Select ${entry.title}`}
                aria-pressed={active}
                onMouseEnter={() => setSelected(index)}
                onClick={() => {
                  if (active) onStartGame(entry.id);
                  else setSelected(index);
                }}
                onDoubleClick={() => onStartGame(entry.id)}
                className={`group relative aspect-[3/4] w-36 shrink-0 overflow-hidden rounded-xl border bg-cover bg-center text-left transition-all duration-300 sm:w-40 xl:w-44 ${
                  active
                    ? "scale-[1.06] border-white/80 shadow-[0_0_0_1px_rgba(255,255,255,0.5),0_18px_50px_rgba(0,0,0,0.65)]"
                    : "border-white/15 opacity-70 hover:scale-[1.03] hover:border-white/40 hover:opacity-100"
                }`}
                style={{ backgroundImage: `url(${entry.cover})` }}
              >
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
                <span
                  className="absolute right-2 top-2 h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.accent }}
                />
                {active && (
                  <span className="absolute left-2 top-2 rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-white backdrop-blur-sm">
                    Selected
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
