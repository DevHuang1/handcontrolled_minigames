"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SoundToggleButton from "@/components/SoundToggleButton";
import { playUiBack, playUiClick, playUiConfirm, playUiHover } from "@/lib/audio";
import { dynamicWithRetry } from "@/lib/dynamicWithRetry";
import { gameFromSearch, roomCodeFromSearch } from "@/lib/multiplayer";
import { isValidRaceRoomCode } from "@/lib/raceRooms";

const CheckersPage = dynamicWithRetry(
  () => import("@/components/minigames/CheckersPage"),
);
const WandPage = dynamicWithRetry(() => import("@/components/minigames/WandPage"));
const PingPongPage = dynamicWithRetry(
  () => import("@/components/minigames/PingPongPage"),
);
const AirHockeyPage = dynamicWithRetry(
  () => import("@/components/minigames/AirHockeyPage"),
);
const BadmintonPage = dynamicWithRetry(
  () => import("@/components/minigames/BadmintonPage"),
);
const RacingPage = dynamicWithRetry(
  () => import("@/components/minigames/RacingPage"),
);

type GameId =
  | "checkers"
  | "wand"
  | "pong"
  | "airHockey"
  | "badminton"
  | "racing";

type GameEntry = {
  id: GameId;
  title: string;
  subtitle: string;
  genre: string;
  players: string;
  mode: string;
  cover: string;
  accent: string;
  accentSoft: string;
  description: string;
  features: string[];
};

const GAMES: GameEntry[] = [
  {
    id: "racing",
    title: "Neon GP",
    subtitle: "1v1 arcade racing",
    genre: "Racing",
    players: "1–2 players",
    mode: "Split · Online · Practice",
    cover: "/minigames/racing.svg",
    accent: "#22d3ee",
    accentSoft: "rgba(34, 211, 238, 0.18)",
    description:
      "Expanded circuits plus one-way NFS sprint maps — Cornerstone, Chicago and London — with nitro pickups and boost. Split screen gives each player a phone steering wheel, or race a friend across two devices with host-authoritative physics.",
    features: ["Nitro boost", "NFS sprint maps", "1–6 players"],
  },
  {
    id: "checkers",
    title: "Checkers",
    subtitle: "Classic strategy",
    genre: "Board game",
    players: "2 players",
    mode: "AI · Local · Online",
    cover: "/minigames/checkers.svg",
    accent: "#34d399",
    accentSoft: "rgba(52, 211, 153, 0.18)",
    description:
      "A full American draughts board in 3D. Grab with a fist, drop with an open palm, and play mandatory captures, chains and crowned kings.",
    features: ["Hand tracking", "Checkers AI", "Online rooms"],
  },
  {
    id: "wand",
    title: "Wand Duel",
    subtitle: "Arcane action",
    genre: "Spellcasting",
    players: "2 players",
    mode: "Online · Practice",
    cover: "/minigames/wand-duel.svg",
    accent: "#c084fc",
    accentSoft: "rgba(192, 132, 252, 0.18)",
    description:
      "Draw glyphs in the air with your wand hand. A circle raises a shield, a triangle hurls a bolt and a zigzag calls lightning.",
    features: ["Glyph drawing", "Shields & counters", "AI duelist"],
  },
  {
    id: "pong",
    title: "Ping Pong",
    subtitle: "Arcade sports",
    genre: "Sports",
    players: "1–2 players",
    mode: "Online · Practice",
    cover: "/minigames/ping-pong.svg",
    accent: "#22d3ee",
    accentSoft: "rgba(34, 211, 238, 0.18)",
    description:
      "A neon table, a hand-controlled paddle and fast rallies. Cover the table, return the ball and race to seven points.",
    features: ["Hand paddle", "Ball physics", "AI practice"],
  },
  {
    id: "airHockey",
    title: "Air Hockey",
    subtitle: "Arcade sports",
    genre: "Sports",
    players: "1–2 players",
    mode: "Online · Practice",
    cover: "/minigames/air-hockey.svg",
    accent: "#f472b6",
    accentSoft: "rgba(244, 114, 182, 0.18)",
    description:
      "Guard your goal and strike the puck with a hand mallet. The 3D table reacts to every hit, bounce and save.",
    features: ["3D hand mallet", "Goal physics", "AI practice"],
  },
  {
    id: "badminton",
    title: "Badminton",
    subtitle: "Arcade sports",
    genre: "Sports",
    players: "1–2 players",
    mode: "Online · Practice",
    cover: "/minigames/badminton.svg",
    accent: "#5eead4",
    accentSoft: "rgba(94, 234, 212, 0.18)",
    description:
      "Meet the shuttle with a hand racket, clear the net and land it in the far court. Gravity and drag make every lift matter.",
    features: ["3D shuttle", "Net & court rules", "AI practice"],
  },
];

export default function MinigamesPage() {
  const [game, setGame] = useState<GameId | null>(null);
  const [selected, setSelected] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [sixInviteCode, setSixInviteCode] = useState<string | null>(null);
  const current = GAMES[selected];

  // Invite links generated inside a minigame look like
  // /minigames?game=racing&mp=ABC234 or /minigames?game=racing&six=AB234.
  // Launch that game directly into the room instead of the library dashboard.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      const rawSix = params.get("six");
      const sixCode = rawSix ? rawSix.trim().toUpperCase() : null;
      if (sixCode && isValidRaceRoomCode(sixCode)) {
        const racingIdx = GAMES.findIndex((gameEntry) => gameEntry.id === "racing");
        if (racingIdx >= 0) setSelected(racingIdx);
        setSixInviteCode(sixCode);
        setGame("racing");
        setLibraryOpen(false);
        return;
      }
      const code = roomCodeFromSearch(window.location.search);
      if (!code) return;
      const target = gameFromSearch(window.location.search);
      const match = GAMES.find((entry) => entry.id === target);
      const entry = match ?? GAMES.find((gameEntry) => gameEntry.id === "racing");
      if (!entry) return;
      setSelected(GAMES.findIndex((gameEntry) => gameEntry.id === entry.id));
      setInviteCode(code);
      setGame(entry.id);
      setLibraryOpen(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function exitGame(): void {
    setGame(null);
    setLibraryOpen(false);
    setInviteCode(null);
    setSixInviteCode(null);
  }

  function openLibrary(): void {
    playUiClick();
    // Let games clear held keys before their handlers are blocked.
    window.dispatchEvent(new Event("blur"));
    setLibraryOpen(true);
  }

  useEffect(() => {
    if (game) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        playUiHover();
        setSelected((index) => (index + 1) % GAMES.length);
        setDetailsOpen(false);
      } else if (event.key === "ArrowLeft") {
        playUiHover();
        setSelected((index) => (index - 1 + GAMES.length) % GAMES.length);
        setDetailsOpen(false);
      } else if (event.key === "Enter") {
        playUiConfirm();
        setGame(current.id);
        setLibraryOpen(false);
      } else if (event.key === "Escape") {
        playUiBack();
        setDetailsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current.id, game]);

  // While the library overlay covers a running game, stop the game's own
  // window key handlers and drive the library from the capture phase.
  useEffect(() => {
    if (!game || !libraryOpen) return;
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === "ArrowRight") {
        playUiHover();
        setSelected((index) => (index + 1) % GAMES.length);
        setDetailsOpen(false);
      } else if (event.key === "ArrowLeft") {
        playUiHover();
        setSelected((index) => (index - 1 + GAMES.length) % GAMES.length);
        setDetailsOpen(false);
      } else if (event.key === "Enter") {
        playUiConfirm();
        setGame(current.id);
        setLibraryOpen(false);
      } else if (event.key === "Escape") {
        playUiBack();
        setLibraryOpen(false);
      }
    };
    const blockKeyUp = (event: KeyboardEvent) => event.stopImmediatePropagation();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", blockKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", blockKeyUp, true);
    };
  }, [current.id, game, libraryOpen]);

  const inviteProps = {
    initialInviteCode: inviteCode,
    onInviteCodeConsumed: () => setInviteCode(null),
  };
  const gameView =
    game === "checkers" ? (
      <CheckersPage onExit={exitGame} {...inviteProps} />
    ) : game === "wand" ? (
      <WandPage onExit={exitGame} {...inviteProps} />
    ) : game === "pong" ? (
      <PingPongPage onExit={exitGame} {...inviteProps} />
    ) : game === "airHockey" ? (
      <AirHockeyPage onExit={exitGame} {...inviteProps} />
    ) : game === "badminton" ? (
      <BadmintonPage onExit={exitGame} {...inviteProps} />
    ) : game === "racing" ? (
      <RacingPage
        onExit={exitGame}
        {...inviteProps}
        initialSixCode={sixInviteCode}
        onSixCodeConsumed={() => setSixInviteCode(null)}
      />
    ) : null;

  return (
    <>
      <main
        className={`${
          game
            ? libraryOpen
              ? "fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden"
              : "hidden"
            : "relative overflow-hidden"
        } flex min-h-screen flex-col bg-[#05070f] text-white`}
      >
      <style>{`
        @keyframes sentio-cover-in { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: scale(1.0); } }
        @keyframes sentio-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>

      {/* Full-bleed selected cover */}
      <div
        key={current.id}
        className="absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(${current.cover})`,
          animation: "sentio-cover-in 600ms ease-out",
          filter: "saturate(1.05)",
        }}
      />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(3,5,12,0.97)_0%,rgba(3,5,12,0.88)_38%,rgba(3,5,12,0.25)_72%,rgba(3,5,12,0.55)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(3,5,12,0.98)_0%,rgba(3,5,12,0.25)_38%,rgba(3,5,12,0.1)_100%)]" />
      <div
        className="pointer-events-none absolute -right-40 top-10 h-[34rem] w-[34rem] rounded-full blur-[120px]"
        style={{ backgroundColor: current.accentSoft }}
      />

      {/* Top console bar */}
      <header className="relative z-20 flex items-center justify-between px-8 py-6 lg:px-14">
        <div className="flex items-center gap-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/5 shadow-[0_0_28px_rgba(255,255,255,0.12)]">
            <span className="text-lg font-black tracking-tighter">S</span>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.42em] text-white/60">
              Sentio
            </div>
            <div className="text-sm font-medium tracking-[0.16em] text-white/90">
              GAME LIBRARY
            </div>
          </div>
        </div>

        <nav className="hidden items-center gap-7 text-sm text-white/55 md:flex">
          <span className="relative pb-1 text-white">
            Games
            <span
              className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full"
              style={{ backgroundColor: current.accent }}
            />
          </span>
          <span>Party</span>
          <span>Replays</span>
          <span>Settings</span>
        </nav>

        <div className="flex items-center gap-3 text-sm text-white/70">
          {game && (
            <button
              type="button"
              onClick={() => setLibraryOpen(false)}
              className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/80 transition hover:border-white/40 hover:bg-white/20"
            >
              ▶ Resume Game
            </button>
          )}
          <SoundToggleButton variant="outline" size="sm" showLabel className="border-white/20 bg-black/30 text-white hover:bg-white/10" />
          <span className="hidden rounded-full border border-white/15 bg-black/30 px-3 py-1 text-[11px] uppercase tracking-[0.18em] sm:inline">
            2-player local &amp; online
          </span>
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xs font-semibold">
            YZ
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative z-20 mx-auto w-full max-w-[1500px] flex-1 px-8 pt-4 lg:px-14">
        <div className="max-w-2xl" style={{ animation: "sentio-rise 500ms ease-out" }}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.22em]"
              style={{
                color: current.accent,
                backgroundColor: current.accentSoft,
              }}
            >
              {current.genre}
            </span>
            <span className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/65">
              {current.players}
            </span>
            <span className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-white/65">
              {current.mode}
            </span>
          </div>

          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.4em] text-white/45">
            {current.subtitle}
          </p>
          <h1 className="mt-3 text-6xl font-black tracking-[-0.045em] text-white drop-shadow-[0_8px_30px_rgba(0,0,0,0.8)] sm:text-7xl lg:text-8xl">
            {current.title}
          </h1>
          <p className="mt-5 max-w-xl text-sm leading-relaxed text-white/70 sm:text-base">
            {current.description}
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                playUiConfirm();
                setGame(current.id);
                setLibraryOpen(false);
              }}
              className="group flex items-center gap-3 rounded-full px-7 py-3.5 text-sm font-bold uppercase tracking-[0.16em] text-[#05070f] shadow-[0_12px_40px_rgba(0,0,0,0.5)] transition hover:scale-[1.03]"
              style={{ backgroundColor: current.accent }}
            >
              <span className="text-lg leading-none">▶</span>
              Play
            </button>
            <button
              type="button"
              onClick={() => {
                playUiClick();
                setDetailsOpen((open) => !open);
              }}
              className="rounded-full border border-white/20 bg-white/5 px-6 py-3.5 text-sm font-medium text-white/80 backdrop-blur-sm transition hover:border-white/40 hover:bg-white/10"
            >
              {detailsOpen ? "Close details" : "Details"}
            </button>
          </div>

          <div className="mt-5 flex flex-wrap gap-2 text-[11px] text-white/50">
            {current.features.map((feature) => (
              <span key={feature} className="rounded-full border border-white/10 px-2.5 py-1">
                {feature}
              </span>
            ))}
          </div>

          {detailsOpen && (
            <div className="mt-5 max-w-xl rounded-2xl border border-white/10 bg-black/45 p-4 text-xs leading-relaxed text-white/65 backdrop-blur-md">
              <p>
                Every game is built for the camera: hand tracking runs locally,
                mouse controls are always available, and online matches use the
                shared room code, reconnect, face-camera and emote layer.
              </p>
              <p className="mt-2 text-white/45">
                Press ← → to browse, Enter to play, or click a cover below.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Library row */}
      <section className="relative z-20 px-8 pb-7 pt-6 lg:px-14">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.32em] text-white/60">
              Your games
            </h2>
            <p className="mt-1 text-[11px] text-white/35">
              {GAMES.length} games · hand tracking · friends
            </p>
          </div>
          <Link
            href="/"
            className="text-[11px] uppercase tracking-[0.18em] text-white/45 transition hover:text-white"
          >
            ← Chess arena
          </Link>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-2 pt-1 [scrollbar-width:none]">
          {GAMES.map((entry, index) => {
            const active = index === selected;
            return (
              <button
                key={entry.id}
                type="button"
                aria-label={`Select ${entry.title}`}
                aria-pressed={active}
                onMouseEnter={() => {
                  if (index !== selected) playUiHover();
                  setSelected(index);
                }}
                onClick={() => {
                  if (active) {
                    playUiConfirm();
                    setGame(entry.id);
                    setLibraryOpen(false);
                  } else {
                    playUiClick();
                    setSelected(index);
                  }
                }}
                className={`group relative h-44 w-32 shrink-0 overflow-hidden rounded-xl border bg-cover bg-center text-left transition-all duration-300 sm:h-52 sm:w-40 ${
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
      </section>
      </main>

      {game && (
        <div
          className={`fixed inset-0 z-50 ${
            libraryOpen ? "pointer-events-none" : ""
          }`}
        >
          {gameView}
          <button
            type="button"
            aria-label="Open game library"
            onClick={openLibrary}
            className="group fixed left-3 top-1/2 z-[90] flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/65 text-sm font-black text-white shadow-[0_8px_30px_rgba(0,0,0,0.6)] backdrop-blur-md transition hover:scale-105 hover:border-white/50 hover:bg-white/10"
          >
            S
            <span className="pointer-events-none absolute left-full ml-2 whitespace-nowrap rounded-full border border-white/15 bg-black/75 px-2.5 py-1 text-[9px] font-medium uppercase tracking-[0.18em] text-white/70 opacity-0 backdrop-blur-md transition group-hover:opacity-100">
              Library
            </span>
          </button>
        </div>
      )}
    </>
  );
}
