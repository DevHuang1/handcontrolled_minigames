"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  playGameLoseSound,
  playGameWinSound,
  playPuzzleCorrectSound,
  playPuzzleWrongSound,
  playUiClick,
  playUiConfirm,
} from "@/lib/audio";

const PARTS = [
  { id: "eye", name: "Chess: knight tax", game: "CHECKERS / CHESS", glyph: "◉", color: "#7dd3fc", shape: "circle" },
  { id: "bolt", name: "Pong: reverse bounce", game: "PING PONG", glyph: "↯", color: "#fbbf24", shape: "bolt" },
  { id: "tooth", name: "Wand: spell echo", game: "WAND DUEL", glyph: "✦", color: "#fb7185", shape: "star" },
  { id: "coil", name: "Race: nitro tax", game: "NEON GP", glyph: "∞", color: "#c084fc", shape: "coil" },
  { id: "leaf", name: "Hockey: goal swap", game: "AIR HOCKEY", glyph: "◒", color: "#34d399", shape: "leaf" },
  { id: "key", name: "Badminton: odd wind", game: "BADMINTON", glyph: "⌁", color: "#f97316", shape: "key" },
] as const;

type Part = (typeof PARTS)[number];
type Socket = { id: string; partId: Part["id"]; label: string; x: number; y: number };

type Round = { parts: Part[]; sockets: Socket[] };

const SOCKET_POSITIONS = [
  { x: 22, y: 27 },
  { x: 50, y: 22 },
  { x: 76, y: 30 },
  { x: 31, y: 70 },
  { x: 63, y: 72 },
  { x: 84, y: 68 },
];

function makeRound(level: number): Round {
  const offset = (level * 2) % PARTS.length;
  const parts = PARTS.map((_, index) => PARTS[(index + offset) % PARTS.length]).slice(
    0,
    Math.min(3 + level, PARTS.length),
  );
  const shuffled = [...parts].sort((a, b) => (a.id < b.id ? 1 : -1));
  const sockets = shuffled.map((part, index) => ({
    id: `socket-${part.id}`,
    partId: part.id,
    label: `${part.name} socket`,
    ...SOCKET_POSITIONS[index],
  }));
  return { parts, sockets };
}

function rotateLabel(rotation: number): string {
  return `${rotation * 90}°`;
}

export default function OddPartsPage({ onExit }: { onExit: () => void }) {
  const [mode, setMode] = useState<"classic" | "endless">("classic");
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState<Round>(() => makeRound(1));
  const [selectedId, setSelectedId] = useState<Part["id"] | null>(null);
  const [placed, setPlaced] = useState<Record<string, string>>({});
  const [rotations, setRotations] = useState<Record<string, number>>({});
  const [timeLeft, setTimeLeft] = useState(42);
  const [score, setScore] = useState(0);
  const [message, setMessage] = useState("Pick a weird mechanic from an existing game and slot it into the remix.");
  const [complete, setComplete] = useState(false);

  const availableParts = useMemo(
    () => round.parts.filter((part) => !Object.values(placed).includes(part.id)),
    [round.parts, placed],
  );

  const buzz = useCallback((pattern: number | number[]) => {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(pattern);
    }
  }, []);

  const startRound = useCallback((nextLevel: number, nextMode = mode) => {
    setLevel(nextLevel);
    setRound(makeRound(nextLevel));
    setSelectedId(null);
    setPlaced({});
    setRotations({});
    setTimeLeft(
      nextMode === "endless"
        ? Math.max(14, 42 - nextLevel * 2)
        : Math.max(28, 42 - (nextLevel - 1) * 5),
    );
    setComplete(false);
    setMessage(
      nextMode === "endless"
        ? `Endless remix ${nextLevel}: another game mechanic has gone sideways.`
        : nextLevel === 1
          ? "Find a home for every odd mechanic."
          : "The remix got stranger. Keep going.",
    );
  }, [mode]);

  useEffect(() => {
    if (complete) return;
    const timer = window.setInterval(() => {
      setTimeLeft((value) => {
        if (value <= 1) {
          setComplete(true);
          setMessage("OVERLOAD. The rules are now legally classified as weird.");
          playGameLoseSound();
          buzz([40, 50, 80]);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [complete]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        reset();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        rotate(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        rotate(1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        onExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function rotate(direction: 1 | -1): void {
    if (!selectedId || complete) return;
    playUiClick();
    buzz(12);
    setRotations((current) => ({
      ...current,
      [selectedId]: ((current[selectedId] ?? 0) + direction + 4) % 4,
    }));
  }

  function place(socket: Socket): void {
    if (!selectedId || complete) return;
    if (socket.partId !== selectedId) {
      setMessage("That modifier belongs to a different game. The rules object.");
      setScore((value) => Math.max(0, value - 10));
      playPuzzleWrongSound();
      buzz([20, 40, 20]);
      return;
    }
    setPlaced((current) => ({ ...current, [socket.id]: selectedId }));
    setSelectedId(null);
    setScore((value) => value + 100 + timeLeft * 2);
    setMessage("Modifier installed. One existing game is now delightfully wrong.");
    playPuzzleCorrectSound();
    buzz(22);
  }

  useEffect(() => {
    if (Object.keys(placed).length !== round.parts.length || complete) return;
    if (mode === "classic" && level >= 3) {
      setComplete(true);
      setMessage("REMIX COMPLETE. Six familiar games, six brand-new wrong rules.");
      playGameWinSound();
      buzz([25, 45, 25, 45, 80]);
      return;
    }
    const next = window.setTimeout(() => startRound(level + 1, mode), 900);
    return () => window.clearTimeout(next);
  }, [complete, level, mode, placed, round.parts.length, startRound, buzz]);

  function reset(nextMode = mode): void {
    setScore(0);
    setMode(nextMode);
    startRound(1, nextMode);
  }

  return (
    <main className="min-h-full bg-[#081014] text-white">
      <style>{`
        @keyframes odd-pulse { 0%,100% { transform: scale(1); opacity:.72 } 50% { transform: scale(1.08); opacity:1 } }
        @keyframes odd-float { 0%,100% { transform: translateY(0) rotate(-3deg) } 50% { transform: translateY(-6px) rotate(3deg) } }
      `}</style>
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[1440px] flex-col px-5 py-5 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.32em] text-[#fbbf24]">
              <span className="h-2 w-2 rounded-full bg-[#fbbf24] shadow-[0_0_14px_#fbbf24]" /> Sentio / Odd Parts
            </div>
            <p className="mt-2 text-xs text-white/45">A remix mode for mechanics that should not have been combined.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => reset("classic")} className={`rounded-full border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] transition ${mode === "classic" ? "border-[#fbbf24]/60 bg-[#fbbf24]/15 text-[#fde68a]" : "border-white/15 bg-white/5 text-white/55 hover:border-white/35"}`}>Classic remix</button>
            <button onClick={() => reset("endless")} className={`rounded-full border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] transition ${mode === "endless" ? "border-[#c084fc]/60 bg-[#c084fc]/15 text-[#e9d5ff]" : "border-white/15 bg-white/5 text-white/55 hover:border-white/35"}`}>Endless remix</button>
            <button onClick={onExit} className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-white/70 transition hover:border-white/40 hover:bg-white/10">← Library</button>
          </div>
        </header>

        <section className="mt-7 grid flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="relative overflow-hidden rounded-[30px] border border-[#fbbf24]/20 bg-[radial-gradient(circle_at_50%_22%,rgba(251,191,36,.12),transparent_34%),linear-gradient(145deg,#111c20,#0a1014)] p-5 shadow-[0_24px_80px_rgba(0,0,0,.35)] sm:p-8">
            <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#c084fc]/10 blur-3xl" />
            <div className="relative flex items-start justify-between gap-4">
              <div><p className="text-[10px] font-bold uppercase tracking-[0.28em] text-white/40">Remix bay {level} {mode === "classic" ? "/ 3" : "· endless"}</p><h1 className="mt-2 text-4xl font-black tracking-[-0.05em] sm:text-6xl">Odd Parts</h1></div>
              <div className={`rounded-2xl border px-4 py-3 text-right ${timeLeft < 10 ? "border-rose-400/50 bg-rose-400/10 text-rose-200" : "border-white/10 bg-black/20 text-white"}`}><p className="text-[9px] uppercase tracking-[0.2em] text-white/40">Overload in</p><p className="mt-1 font-mono text-2xl font-bold">{String(timeLeft).padStart(2, "0")}s</p></div>
            </div>

            <div className="relative mx-auto mt-8 aspect-[1.2] max-w-[760px] overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1519] shadow-[inset_0_0_50px_rgba(0,0,0,.5)]">
              <div className="absolute inset-[7%] rounded-full border border-[#fbbf24]/20" />
              <div className="absolute left-1/2 top-[7%] h-2 w-2 -translate-x-1/2 rounded-full bg-[#fbbf24] shadow-[0_0_18px_#fbbf24]" style={{ animation: "odd-pulse 2.2s infinite" }} />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center"><div className="text-5xl text-white/10">⚙</div><p className="mt-2 text-[9px] font-bold uppercase tracking-[0.32em] text-white/25">unstable core</p></div>
              {round.sockets.map((socket) => {
                const installed = Boolean(placed[socket.id]);
                const selected = selectedId === socket.partId;
                const installedPart = round.parts.find((part) => part.id === placed[socket.id]);
                return <button key={socket.id} aria-label={socket.label} onClick={() => place(socket)} className={`absolute flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-2xl border transition sm:h-20 sm:w-20 ${installed ? "border-emerald-300/60 bg-emerald-400/15" : selected ? "border-[#fbbf24] bg-[#fbbf24]/15 shadow-[0_0_28px_rgba(251,191,36,.35)]" : "border-white/15 bg-white/[.04] hover:border-white/40"}`} style={{ left: `${socket.x}%`, top: `${socket.y}%` }}>{installedPart ? <span className="text-3xl" style={{ color: installedPart.color }}>{installedPart.glyph}</span> : <><span className="text-xl text-white/20">＋</span><span className="mt-1 text-[7px] uppercase tracking-wider text-white/35">socket</span></>}</button>;
              })}
            </div>
            <p className="mx-auto mt-5 max-w-xl text-center text-sm text-white/65">{message}</p>
          </div>

          <aside className="flex flex-col rounded-[30px] border border-white/10 bg-white/[.035] p-5 sm:p-6">
            <div className="flex items-end justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/35">Weird mechanics</p><p className="mt-1 text-sm text-white/60">Select, rotate, remix.</p></div><div className="text-right"><p className="text-[9px] uppercase tracking-[0.2em] text-white/35">Score</p><p className="font-mono text-2xl font-bold text-[#fbbf24]">{score}</p></div></div>
            <div className="mt-5 grid grid-cols-2 gap-3">{availableParts.map((part) => { const active = selectedId === part.id; const rotation = rotations[part.id] ?? 0; return <button key={part.id} onClick={() => { setSelectedId(part.id); playUiClick(); buzz(10); }} className={`group rounded-2xl border p-3 text-left transition ${active ? "border-[#fbbf24] bg-[#fbbf24]/10" : "border-white/10 bg-black/15 hover:border-white/30"}`}><div className="flex items-center justify-between"><span className="text-3xl" style={{ color: part.color, transform: `rotate(${rotation * 90}deg)`, animation: active ? "odd-float 2s infinite" : undefined }}>{part.glyph}</span><span className="font-mono text-[9px] text-white/35">{rotateLabel(rotation)}</span></div><p className="mt-3 text-[10px] font-semibold text-white/75">{part.name}</p><p className="mt-1 text-[8px] font-bold uppercase tracking-[0.14em] text-white/35">{part.game}</p></button>; })}</div>
            <div className="mt-auto pt-6"><div className="grid grid-cols-2 gap-2"><button onClick={() => rotate(-1)} disabled={!selectedId || complete} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-[10px] font-bold uppercase tracking-wider text-white/70 transition hover:bg-white/10 disabled:opacity-30">↺ Rotate</button><button onClick={() => rotate(1)} disabled={!selectedId || complete} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-[10px] font-bold uppercase tracking-wider text-white/70 transition hover:bg-white/10 disabled:opacity-30">Rotate ↻</button></div><p className="mt-4 text-center text-[10px] leading-relaxed text-white/35">Tip: keyboard ← → rotates the selected mechanic. Press R to reset.</p>{complete && <button onClick={() => reset()} className="mt-4 w-full rounded-xl bg-[#fbbf24] px-4 py-3 text-xs font-black uppercase tracking-[0.15em] text-[#111] transition hover:bg-[#fcd34d]">Run it again</button>}</div>
          </aside>
        </section>
      </div>
    </main>
  );
}
