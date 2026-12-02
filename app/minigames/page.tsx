"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

const CheckersPage = dynamic(
  () => import("@/components/minigames/CheckersPage"),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-screen place-items-center bg-[#070b12] text-sm text-zinc-400">
        Loading checkers…
      </div>
    ),
  },
);

const WandPage = dynamic(() => import("@/components/minigames/WandPage"), {
  ssr: false,
  loading: () => (
    <div className="grid min-h-screen place-items-center bg-[#05040c] text-sm text-zinc-400">
      Loading wand duel…
    </div>
  ),
});

const PingPongPage = dynamic(
  () => import("@/components/minigames/PingPongPage"),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-screen place-items-center bg-[#070b12] text-sm text-zinc-400">
        Loading ping pong…
      </div>
    ),
  },
);

const AirHockeyPage = dynamic(
  () => import("@/components/minigames/AirHockeyPage"),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-screen place-items-center bg-[#060a12] text-sm text-zinc-400">
        Loading air hockey…
      </div>
    ),
  },
);

const BadmintonPage = dynamic(
  () => import("@/components/minigames/BadmintonPage"),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-screen place-items-center bg-[#050b14] text-sm text-zinc-400">
        Loading badminton…
      </div>
    ),
  },
);

type GameId = "checkers" | "wand" | "pong" | "airHockey" | "badminton";

const GAMES: {
  id: GameId;
  title: string;
  emoji: string;
  blurb: string;
  status: "Playable" | "Next";
}[] = [
  {
    id: "checkers",
    title: "Checkers",
    emoji: "⚫",
    blurb:
      "Fist to grab, palm to drop. Mandatory captures, kings and multi-jumps on a 3D board.",
    status: "Playable",
  },
  {
    id: "wand",
    title: "Wand Duel",
    emoji: "🪄",
    blurb:
      "Draw glyphs in the air to cast spells, raise shields and counter your opponent.",
    status: "Playable",
  },
  {
    id: "pong",
    title: "Ping Pong",
    emoji: "🏓",
    blurb:
      "Swing a hand-controlled paddle. Host-authoritative ball physics and fast rallies.",
    status: "Playable",
  },
  {
    id: "airHockey",
    title: "Air Hockey",
    emoji: "🥅",
    blurb:
      "Defend the goal and slap the puck with your palm. Host-authoritative physics.",
    status: "Playable",
  },
  {
    id: "badminton",
    title: "Badminton",
    emoji: "🏸",
    blurb:
      "Track the shuttle in 3D and smash with a hand swing. Needs the most tuning.",
    status: "Playable",
  },
];

export default function MinigamesPage() {
  const [game, setGame] = useState<GameId | null>(null);

  if (game === "checkers") {
    return <CheckersPage onExit={() => setGame(null)} />;
  }
  if (game === "wand") {
    return <WandPage onExit={() => setGame(null)} />;
  }
  if (game === "pong") {
    return <PingPongPage onExit={() => setGame(null)} />;
  }
  if (game === "airHockey") {
    return <AirHockeyPage onExit={() => setGame(null)} />;
  }
  if (game === "badminton") {
    return <BadmintonPage onExit={() => setGame(null)} />;
  }

  return (
    <main className="min-h-screen bg-[#070b12] px-4 py-10 text-zinc-100 light:bg-[#efe7d7] light:text-stone-900">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.22em] text-cyan-300 light:text-teal-700">
              Sentio · hand arena
            </div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Minigames
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-zinc-400 light:text-stone-600">
              Camera-tracked 3D games for two people. All five games are live:
              checkers, the Wand Duel, ping pong, air hockey and badminton,
              sharing the same room, emote and face-sharing layer.
            </p>
          </div>
          <Link
            href="/"
            className="rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800 light:border-stone-300 light:text-stone-700 light:hover:bg-stone-200"
          >
            ← Chess arena
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {GAMES.map((entry) => {
            const playable = entry.status === "Playable";
            return (
              <Card
                key={entry.id}
                className={`h-full border-zinc-700/70 bg-[#0b0d14]/95 transition ${
                  playable
                    ? "hover:border-cyan-400/60 light:hover:border-teal-400"
                    : "opacity-70"
                } light:border-stone-300 light:bg-[#fffdf8]`}
              >
                <CardContent className="flex h-full flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-3xl" aria-hidden="true">
                      {entry.emoji}
                    </span>
                    <Badge variant={playable ? "success" : "muted"}>
                      {entry.status}
                    </Badge>
                  </div>
                  <h2 className="mt-3 text-lg font-semibold">{entry.title}</h2>
                  <p className="mt-1 flex-1 text-xs leading-relaxed text-zinc-400 light:text-stone-600">
                    {entry.blurb}
                  </p>
                  <button
                    type="button"
                    disabled={!playable}
                    onClick={() => playable && setGame(entry.id)}
                    className={`mt-4 rounded-md px-3 py-2 text-xs font-medium transition ${
                      playable
                        ? "bg-cyan-500 text-zinc-950 hover:bg-cyan-400 disabled:opacity-50"
                        : "cursor-not-allowed bg-zinc-800 text-zinc-500 light:bg-stone-200 light:text-stone-500"
                    }`}
                  >
                    {playable ? "Open game" : "In the queue"}
                  </button>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <p className="mt-8 text-[11px] leading-relaxed text-zinc-600 light:text-stone-500">
          Room codes, reconnect, live face cameras and emotes are shared with
          the chess arena. Every versus game uses the same host-authoritative
          state model; the real-time sports stream interpolated snapshots.
        </p>
      </div>
    </main>
  );
}
