"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Chess } from "chess.js";
import type { ChessboardOptions } from "react-chessboard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CHESSCOM_PIECES } from "@/components/pieces";
import {
  analyzeReviewFromEngine,
  analyzeReviewMove,
  reviewMoveAccuracy,
  type ReviewAnalysis,
  type ReviewQuality,
} from "@/lib/reviewAnalysis";
import { requestEngineReview } from "@/lib/reviewEngineClient";
import { isOpeningMove, lookupOpening } from "@/lib/openings";

const Chessboard = dynamic(
  () => import("react-chessboard").then((mod) => mod.Chessboard),
  {
    ssr: false,
    loading: () => (
      <div className="aspect-square w-full animate-pulse rounded-xl bg-zinc-900/70 light:bg-stone-200" />
    ),
  },
);

const START_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

type QualityMeta = {
  symbol: string;
  label: string;
  /** Translucent chip used in summaries/current-move labels. */
  className: string;
  /** Saturated gradient medallion used for symbols. */
  badgeClass: string;
  /** Ring/glow for the board medallion. */
  ringClass: string;
};

const QUALITY_META: Record<ReviewQuality, QualityMeta> = {
  book: {
    symbol: "📖",
    label: "Book",
    className:
      "bg-sky-500/15 text-sky-300 light:bg-sky-600/10 light:text-sky-700",
    badgeClass:
      "bg-gradient-to-br from-sky-200 via-sky-300 to-blue-400 text-sky-950",
    ringClass: "ring-sky-100/90 shadow-[0_4px_16px_rgba(56,189,248,0.45)]",
  },
  brilliant: {
    symbol: "!!",
    label: "Brilliant",
    className:
      "bg-cyan-500/15 text-cyan-300 light:bg-cyan-600/10 light:text-cyan-700",
    badgeClass:
      "bg-gradient-to-br from-cyan-200 via-cyan-300 to-teal-400 text-cyan-950",
    ringClass: "ring-cyan-50/95 shadow-[0_0_20px_rgba(34,211,238,0.65)]",
  },
  great: {
    symbol: "!",
    label: "Great",
    className:
      "bg-sky-500/15 text-sky-300 light:bg-sky-600/10 light:text-sky-700",
    badgeClass:
      "bg-gradient-to-br from-sky-200 via-blue-300 to-indigo-400 text-blue-950",
    ringClass: "ring-sky-50/95 shadow-[0_0_18px_rgba(56,189,248,0.55)]",
  },
  best: {
    symbol: "★",
    label: "Best",
    className:
      "bg-emerald-500/15 text-emerald-300 light:bg-emerald-600/10 light:text-emerald-700",
    badgeClass:
      "bg-gradient-to-br from-emerald-200 via-emerald-300 to-teal-400 text-emerald-950",
    ringClass: "ring-emerald-50/90 shadow-[0_4px_14px_rgba(52,211,153,0.4)]",
  },
  excellent: {
    symbol: "✓",
    label: "Excellent",
    className:
      "bg-lime-500/15 text-lime-300 light:bg-lime-600/10 light:text-lime-700",
    badgeClass:
      "bg-gradient-to-br from-lime-200 via-lime-300 to-green-400 text-lime-950",
    ringClass: "ring-lime-50/90 shadow-[0_4px_14px_rgba(163,230,53,0.4)]",
  },
  good: {
    symbol: "·",
    label: "Good",
    className:
      "bg-zinc-500/15 text-zinc-300 light:bg-stone-500/10 light:text-stone-700",
    badgeClass:
      "bg-gradient-to-br from-zinc-200 via-zinc-300 to-zinc-400 text-zinc-900",
    ringClass: "ring-zinc-100/80 shadow-[0_4px_12px_rgba(161,161,170,0.3)]",
  },
  inaccuracy: {
    symbol: "?!",
    label: "Inaccuracy",
    className:
      "bg-yellow-500/15 text-yellow-300 light:bg-yellow-600/10 light:text-yellow-800",
    badgeClass:
      "bg-gradient-to-br from-yellow-200 via-yellow-300 to-amber-400 text-yellow-950",
    ringClass: "ring-yellow-50/95 shadow-[0_0_18px_rgba(250,204,21,0.55)]",
  },
  mistake: {
    symbol: "?",
    label: "Mistake",
    className:
      "bg-orange-500/15 text-orange-300 light:bg-orange-600/10 light:text-orange-800",
    badgeClass:
      "bg-gradient-to-br from-orange-200 via-orange-300 to-orange-500 text-orange-950",
    ringClass: "ring-orange-50/95 shadow-[0_0_18px_rgba(251,146,60,0.55)]",
  },
  blunder: {
    symbol: "??",
    label: "Blunder",
    className:
      "bg-red-500/15 text-red-300 light:bg-red-600/10 light:text-red-700",
    badgeClass:
      "bg-gradient-to-br from-rose-200 via-rose-300 to-red-500 text-rose-950",
    ringClass: "ring-rose-50/95 shadow-[0_0_20px_rgba(244,63,94,0.6)]",
  },
};

const BOARD_MARKS: Record<
  ReviewQuality,
  { symbol: string; label: string }
> = {
  book: { symbol: "📖", label: "Book move" },
  brilliant: { symbol: "!!", label: "Brilliant move" },
  great: { symbol: "!", label: "Great move" },
  best: { symbol: "★", label: "Best move" },
  excellent: { symbol: "✓", label: "Excellent move" },
  good: { symbol: "·", label: "Good move" },
  inaccuracy: { symbol: "?!", label: "Inaccuracy" },
  mistake: { symbol: "?", label: "Mistake" },
  blunder: { symbol: "??", label: "Blunder" },
};

/**
 * Text glyphs such as ★ and ✓ render inconsistently across platforms. Use
 * crisp SVG shapes for those, and keep the punctuation marks as text.
 */
function QualityGlyph({
  quality,
  className = "h-3 w-3",
}: {
  quality: ReviewQuality;
  className?: string;
}) {
  if (quality === "best") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={className}
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M12 2.6l2.72 5.51 6.08.88-4.4 4.29 1.04 6.06L12 16.48l-5.44 2.86 1.04-6.06-4.4-4.29 6.08-.88L12 2.6z" />
      </svg>
    );
  }

  if (quality === "excellent") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 6.5L9.4 17 4 11.6" />
      </svg>
    );
  }

  if (quality === "good") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={className}
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
      </svg>
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center leading-none`}
      aria-hidden="true"
    >
      {QUALITY_META[quality].symbol}
    </span>
  );
}

function QualityMark({
  quality,
  title,
}: {
  quality: ReviewQuality;
  title?: string;
}) {
  const meta = QUALITY_META[quality];
  return (
    <span
      aria-hidden="true"
      title={title ?? meta.label}
      className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 font-mono text-[9px] font-black leading-none shadow-sm ring-1 ring-white/30 ${meta.badgeClass}`}
    >
      <QualityGlyph quality={quality} className="h-3 w-3" />
    </span>
  );
}

function AccuracyBar({
  label,
  value,
  colorClass,
}: {
  label: string;
  value: number | null;
  colorClass: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-9 font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
        {label}
      </span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${colorClass}`}
          style={{ width: `${value ?? 0}%` }}
        />
      </div>
      <span className="w-9 text-right font-mono text-[10px] font-bold text-zinc-200 light:text-stone-900">
        {value == null ? "—" : `${value}%`}
      </span>
    </div>
  );
}

export type ReviewableMove = {
  from: string;
  to: string;
  san: string;
  color: "w" | "b";
  promotion?: string;
};

export type ReviewableGame = {
  id: string;
  label: string;
  startFen?: string;
  moves: ReviewableMove[];
};

/**
 * Chess.com-style 2D game review. It owns a separate Chess instance, so
 * stepping through history never mutates the live/finished board.
 */
export default function GameReview({
  games,
  initialGameId,
  onClose,
}: {
  games: ReviewableGame[];
  initialGameId?: string;
  onClose: () => void;
}) {
  const [gameId, setGameId] = useState(
    initialGameId ?? games[0]?.id ?? "current",
  );
  const game =
    games.find((candidate) => candidate.id === gameId) ?? games[0] ?? null;
  const total = game?.moves.length ?? 0;
  const [index, setIndex] = useState(total > 0 ? total - 1 : -1);
  const [playing, setPlaying] = useState(false);
  const [annotations, setAnnotations] = useState<
    Record<number, ReviewAnalysis>
  >({});
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisSource, setAnalysisSource] = useState<
    "stockfish" | "local" | null
  >(null);
  const moveListRef = useRef<HTMLDivElement>(null);

  const chooseGame = useCallback(
    (nextId: string) => {
      const next = games.find((candidate) => candidate.id === nextId);
      setGameId(nextId);
      setPlaying(false);
      setIndex(next && next.moves.length > 0 ? next.moves.length - 1 : -1);
      setAnnotations({});
      setAnalyzing(Boolean(next && next.moves.length > 0));
    },
    [games],
  );

  const goTo = useCallback(
    (next: number) => {
      setPlaying(false);
      setIndex(Math.max(-1, Math.min(total - 1, next)));
    },
    [total],
  );

  const position = useMemo(() => {
    if (!game) {
      return { fen: START_FEN, orientation: "white" as const };
    }
    const start = game.startFen ?? START_FEN;
    const chess = new Chess(start);
    const limit = Math.min(index, game.moves.length - 1);
    for (let i = 0; i <= limit; i += 1) {
      const move = game.moves[i];
      try {
        chess.move({
          from: move.from,
          to: move.to,
          promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
        });
      } catch {
        break;
      }
    }
    return {
      fen: chess.fen(),
      orientation:
        start.split(" ")[1] === "b" ? ("black" as const) : ("white" as const),
    };
  }, [game, index]);

  const boardOptions: ChessboardOptions = useMemo(
    () => ({
      id: "sentio-game-review-board",
      position: position.fen,
      boardOrientation: position.orientation,
      allowDragging: false,
      animationDurationInMs: 160,
      showNotation: true,
      pieces: CHESSCOM_PIECES,
      darkSquareStyle: { backgroundColor: "var(--sentio-board-dark)" },
      lightSquareStyle: { backgroundColor: "var(--sentio-board-light)" },
      boardStyle: { touchAction: "none" },
    }),
    [position],
  );

  const analysisKey = game
    ? `${game.id}|${game.startFen ?? START_FEN}|${game.moves
        .map((move) => `${move.from}${move.to}${move.promotion ?? ""}`)
        .join(",")}`
    : "";

  // Analyze the whole game with server-side Stockfish. If the engine is not
  // available, fall back to the local minimax review one ply at a time.
  useEffect(() => {
    if (!game) return;
    let cancelled = false;
    let timer = 0;
    const startFen = game.startFen ?? START_FEN;
    const standardStart = !game.startFen || game.startFen === START_FEN;
    const bookPlies = new Set<number>();
    const fens: string[] = [];
    const sanHistory: string[] = [];
    const buildPositions = () => {
      const chess = new Chess(startFen);
      fens.push(chess.fen());
      for (let ply = 0; ply < game.moves.length; ply += 1) {
        const move = game.moves[ply];
        if (standardStart && isOpeningMove([...sanHistory, move.san])) {
          bookPlies.add(ply);
        }
        sanHistory.push(move.san);
        try {
          chess.move({
            from: move.from,
            to: move.to,
            promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
          });
        } catch {
          break;
        }
        fens.push(chess.fen());
      }
    };
    buildPositions();

    const runLocalFallback = () => {
      const chess = new Chess(startFen);
      const history: string[] = [];
      let ply = 0;
      const step = () => {
        if (cancelled) return;
        if (ply >= game.moves.length) {
          setAnalyzing(false);
          return;
        }
        const move = game.moves[ply];
        const book = standardStart && isOpeningMove([...history, move.san]);
        const result = analyzeReviewMove(chess, { ...move, book });
        if (!result) {
          setAnalyzing(false);
          return;
        }
        history.push(move.san);
        const currentPly = ply;
        setAnnotations((previous) => ({
          ...previous,
          [currentPly]: result,
        }));
        ply += 1;
        timer = window.setTimeout(step, 0);
      };
      timer = window.setTimeout(step, 0);
    };

    const resetTimer = window.setTimeout(() => {
      if (cancelled) return;
      setAnnotations({});
      setAnalyzing(game.moves.length > 0);
      setAnalysisSource(null);

      void (async () => {
        try {
          // One request keeps a single Stockfish process alive for every
          // position in the game.
          const positions = await requestEngineReview(fens, 12);
          if (cancelled) return;
          setAnnotations(
            analyzeReviewFromEngine({
              startFen,
              moves: game.moves.map((move) => ({
                from: move.from,
                to: move.to,
                promotion: move.promotion,
                san: move.san,
                color: move.color,
              })),
              positions,
              bookPlies,
            }),
          );
          setAnalysisSource("stockfish");
          setAnalyzing(false);
        } catch {
          if (cancelled) return;
          setAnalysisSource("local");
          runLocalFallback();
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(resetTimer);
      window.clearTimeout(timer);
    };
    // The key captures the game identity and move list; `game` itself is a
    // fresh object on parent renders and must not restart analysis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisKey]);

  useEffect(() => {
    if (!playing) return;
    if (index >= total - 1) {
      const id = window.setTimeout(() => setPlaying(false), 0);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(
      () => setIndex((current) => Math.min(total - 1, current + 1)),
      700,
    );
    return () => window.clearTimeout(id);
  }, [playing, index, total]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setPlaying(false);
        setIndex((current) => Math.max(-1, current - 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setPlaying(false);
        setIndex((current) => Math.min(total - 1, current + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, total]);

  // Keep the active move visible without scrolling the whole modal (which
  // would clip the top of the board on single-column/mobile layouts).
  useEffect(() => {
    const container = moveListRef.current;
    const element = document.getElementById(`review-move-${index}`);
    if (!container || !element) return;
    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const delta =
      elementRect.top -
      containerRect.top -
      container.clientHeight / 2 +
      elementRect.height / 2;
    container.scrollTop += delta;
  }, [index, gameId]);

  const currentAnnotation = index >= 0 ? annotations[index] : undefined;
  const currentMeta = currentAnnotation
    ? QUALITY_META[currentAnnotation.quality]
    : null;
  const currentMove = index >= 0 ? game?.moves[index] : undefined;
  const showBestForCurrent = Boolean(
    currentAnnotation &&
      currentAnnotation.bestSan &&
      (currentAnnotation.quality === "excellent" ||
        currentAnnotation.quality === "good" ||
        currentAnnotation.quality === "inaccuracy" ||
        currentAnnotation.quality === "mistake" ||
        currentAnnotation.quality === "blunder"),
  );
  const openingName = useMemo(() => {
    if (!game) return null;
    return (
      lookupOpening(
        game.moves.slice(0, Math.max(0, index + 1)).map((move) => move.san),
      )?.name ?? null
    );
  }, [game, index]);

  const qualityCounts = (Object.keys(QUALITY_META) as ReviewQuality[]).reduce(
    (counts, quality) => {
      counts[quality] = 0;
      return counts;
    },
    {} as Record<ReviewQuality, number>,
  );
  let whiteAccuracySum = 0;
  let whiteMoves = 0;
  let blackAccuracySum = 0;
  let blackMoves = 0;
  for (const [plyKey, annotation] of Object.entries(annotations)) {
    const move = game?.moves[Number(plyKey)];
    if (!move) continue;
    qualityCounts[annotation.quality] += 1;
    // Book moves are sound by definition and count as perfect accuracy.
    const moveAccuracy = reviewMoveAccuracy(annotation.loss);
    if (move.color === "w") {
      whiteAccuracySum += moveAccuracy;
      whiteMoves += 1;
    } else {
      blackAccuracySum += moveAccuracy;
      blackMoves += 1;
    }
  }
  const whiteAccuracy =
    whiteMoves > 0 ? Math.round(whiteAccuracySum / whiteMoves) : null;
  const blackAccuracy =
    blackMoves > 0 ? Math.round(blackAccuracySum / blackMoves) : null;
  const reviewedMoves = Object.keys(annotations).length;
  const boardMark = currentAnnotation
    ? BOARD_MARKS[currentAnnotation.quality]
    : undefined;
  const boardMarkMeta = currentAnnotation
    ? QUALITY_META[currentAnnotation.quality]
    : undefined;
  const destinationSquare = currentMove?.to;
  const boardMarkPosition = (() => {
    if (!boardMark || !destinationSquare) return null;
    const file = destinationSquare.charCodeAt(0) - 97;
    const rank = Number(destinationSquare[1]);
    const whiteBottom = position.orientation === "white";
    const x = whiteBottom ? file : 7 - file;
    const y = whiteBottom ? 8 - rank : rank - 1;
    return {
      // Keep the whole medallion inside the destination square, including the
      // h-file and 8th-rank edges.
      left: `${(x + 1) * 12.5 - 0.5}%`,
      top: `${y * 12.5 + 0.8}%`,
      transform: "translate(-100%, 0)",
    };
  })();

  const rows = useMemo(() => {
    if (!game) return [];
    const output: Array<{
      number: number;
      white?: { move: ReviewableMove; index: number };
      black?: { move: ReviewableMove; index: number };
    }> = [];
    for (let i = 0; i < game.moves.length; i += 2) {
      output.push({
        number: i / 2 + 1,
        white: { move: game.moves[i], index: i },
        black: game.moves[i + 1]
          ? { move: game.moves[i + 1], index: i + 1 }
          : undefined,
      });
    }
    return output;
  }, [game]);

  return (
    <div
      className="game-over-backdrop fixed inset-0 z-[90] grid place-items-center bg-black/70 p-3 backdrop-blur-sm"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-review-title"
        className="game-over-card flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950/95 text-zinc-100 shadow-2xl light:border-stone-300/80 light:bg-[#fffdf8] light:text-stone-900"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-4 py-3 light:border-stone-300/80">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.2em] text-amber-400 light:text-amber-800">
              Game Review
            </p>
            <h2
              id="game-review-title"
              className="truncate font-mono text-lg font-bold"
            >
              {game?.label ?? "No game selected"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {games.length > 1 && (
              <select
                aria-label="Choose game to review"
                value={game?.id ?? ""}
                onChange={(event) => chooseGame(event.target.value)}
                className="h-8 max-w-[190px] rounded-md border border-zinc-800 bg-zinc-900 px-2 text-xs text-zinc-200 light:border-stone-300 light:bg-white light:text-stone-800"
              >
                {games.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.label}
                  </option>
                ))}
              </select>
            )}
            <Badge variant="muted" className="font-mono text-[10px]">
              {index < 0 ? "Start" : `${index + 1} / ${total}`}
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onClose}
              aria-label="Close game review"
            >
              ✕
            </Button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[minmax(0,1fr)_19rem]">
          <div
            className="mx-auto flex w-full max-w-[560px] min-w-0 flex-col gap-3"
            style={{ width: "min(560px, calc(92dvh - 13rem), 100%)" }}
          >
            <div className="relative overflow-hidden rounded-xl border border-zinc-800/80 shadow-xl light:border-stone-300/80">
              <Chessboard options={boardOptions} />
              {boardMark &&
                boardMarkMeta &&
                boardMarkPosition &&
                currentAnnotation && (
                <span
                  className="pointer-events-none absolute z-20"
                  style={{
                    ...boardMarkPosition,
                    width: "clamp(21px, 6%, 32px)",
                  }}
                >
                  <span
                    role="img"
                    aria-label={boardMark.label}
                    title={boardMark.label}
                    className={`board-quality-mark grid aspect-square w-full place-items-center rounded-full font-mono text-[10px] font-black ring-2 sm:text-[12px] ${boardMarkMeta.badgeClass} ${boardMarkMeta.ringClass}`}
                  >
                    <QualityGlyph
                      quality={currentAnnotation.quality}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                    />
                  </span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => goTo(-1)}
                disabled={index < 0}
                aria-label="Go to starting position"
                title="Starting position"
              >
                ⏮
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => goTo(index - 1)}
                disabled={index < 0}
                aria-label="Review previous move"
              >
                ◀ Previous
              </Button>
              <Button
                variant={playing ? "accent" : "outline"}
                size="sm"
                onClick={() => {
                  if (playing) {
                    setPlaying(false);
                    return;
                  }
                  if (index >= total - 1) setIndex(-1);
                  setPlaying(true);
                }}
                disabled={total === 0}
                aria-label={playing ? "Pause review" : "Auto-play review"}
              >
                {playing ? "⏸ Pause" : "▶ Auto-play"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => goTo(index + 1)}
                disabled={index >= total - 1}
                aria-label="Review next move"
              >
                Next ▶
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => goTo(total - 1)}
                disabled={index >= total - 1}
                aria-label="Go to final position"
                title="Final position"
              >
                ⏭
              </Button>
            </div>
            <p className="text-center text-[10px] text-zinc-500 light:text-stone-600">
              Use ← → to step through the game, Escape to close.
            </p>
          </div>

          <aside className="flex min-h-0 flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/50 light:border-stone-300/80 light:bg-stone-100/60">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-2 light:border-stone-300/80">
              <span className="font-mono text-xs font-bold">Moves</span>
              <span
                className={`font-mono text-[10px] ${
                  analyzing
                    ? "animate-pulse text-amber-300 light:text-amber-800"
                    : "text-zinc-500 light:text-stone-600"
                }`}
              >
                {analyzing
                  ? `Analyzing… ${Object.keys(annotations).length}/${total}`
                  : `${total} pl${total === 1 ? "y" : "ies"}`}
              </span>
            </div>
            <div className="border-b border-zinc-800/80 px-3 py-2.5 light:border-stone-300/80">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                  {index < 0
                    ? "Starting position"
                    : currentMove
                      ? `Move ${Math.floor(index / 2) + 1}${
                          currentMove.color === "w" ? "." : "..."
                        } · ${currentMove.color === "w" ? "White" : "Black"}`
                      : "Position"}
                </span>
                {currentMeta && currentAnnotation && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${currentMeta.className}`}
                  >
                    <QualityGlyph
                      quality={currentAnnotation.quality}
                      className="h-3 w-3"
                    />
                    {currentMeta.label}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-lg font-bold">
                  {currentMove?.san ?? "Start"}
                </span>
                {showBestForCurrent && currentAnnotation && (
                  <span className="truncate text-[10px] text-zinc-500 light:text-stone-600">
                    best {currentAnnotation.bestSan} ·{" "}
                    {currentAnnotation.loss} cp
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[10px] text-zinc-500 light:text-stone-600">
                {openingName
                  ? `Opening: ${openingName}`
                  : analyzing
                    ? "Analyzing…"
                    : "Step through the move list."}
              </p>
            </div>
            <div className="border-b border-zinc-800/80 px-3 py-2 light:border-stone-300/80">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                  Estimated accuracy
                </p>
                <span className="font-mono text-[8px] uppercase tracking-wider text-zinc-600 light:text-stone-500">
                  {analysisSource === "stockfish"
                    ? "Stockfish · depth 12"
                    : analysisSource === "local"
                      ? "Local engine"
                      : analyzing
                        ? "Analyzing"
                        : ""}
                </span>
              </div>
              <div className="space-y-1.5">
                <AccuracyBar
                  label="White"
                  value={whiteAccuracy}
                  colorClass="bg-zinc-100"
                />
                <AccuracyBar
                  label="Black"
                  value={blackAccuracy}
                  colorClass="bg-zinc-500"
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {(
                  [
                    "brilliant",
                    "great",
                    "best",
                    "inaccuracy",
                    "mistake",
                    "blunder",
                    "book",
                  ] as ReviewQuality[]
                ).map((quality) => {
                  const count = qualityCounts[quality];
                  if (count === 0) return null;
                  return (
                    <span
                      key={quality}
                      className="inline-flex items-center gap-0.5"
                      title={QUALITY_META[quality].label}
                    >
                      <QualityMark quality={quality} />
                      <span className="font-mono text-[9px] text-zinc-400 light:text-stone-700">
                        {count}
                      </span>
                    </span>
                  );
                })}
                {reviewedMoves === 0 && total > 0 && (
                  <span className="animate-pulse font-mono text-[9px] text-amber-300 light:text-amber-800">
                    collecting moves…
                  </span>
                )}
              </div>
            </div>
            <div
              ref={moveListRef}
              className="max-h-[55dvh] min-h-32 flex-1 overflow-y-auto p-1.5 chat-scroll md:max-h-none"
            >
              {rows.length === 0 ? (
                <p className="p-3 text-xs text-zinc-500 light:text-stone-600">
                  No moves to review yet.
                </p>
              ) : (
                <div className="space-y-0.5">
                  {rows.map((row) => (
                    <div
                      key={row.number}
                      className="cv-list-row grid grid-cols-[2rem_1fr_1fr] items-center gap-1 rounded-md px-1 py-0.5 font-mono text-[11px]"
                    >
                      <span className="text-zinc-600 light:text-stone-500">
                        {row.number}.
                      </span>
                      {[row.white, row.black].map((entry, colorIndex) => {
                        if (!entry) {
                          return <span key={`empty-${colorIndex}`} />;
                        }
                        const annotation = annotations[entry.index];
                        const meta = annotation
                          ? QUALITY_META[annotation.quality]
                          : null;
                        const tooltip = meta
                          ? `${meta.label}${
                              annotation.bestSan &&
                              annotation.quality !== "best"
                                ? ` · engine best: ${annotation.bestSan}`
                                : ""
                            }`
                          : undefined;
                        return (
                          <button
                            key={entry.index}
                            id={`review-move-${entry.index}`}
                            type="button"
                            onClick={() => goTo(entry.index)}
                            aria-current={
                              index === entry.index ? "step" : undefined
                            }
                            aria-label={`${entry.move.san}${
                              meta ? ` — ${meta.label}` : ""
                            }`}
                            title={tooltip}
                            className={`flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 text-left transition-colors ${
                              index === entry.index
                                ? "bg-amber-500/20 font-bold text-amber-300 light:bg-amber-600/15 light:text-amber-800"
                                : "text-zinc-300 hover:bg-zinc-800/70 light:text-stone-700 light:hover:bg-stone-200"
                            }`}
                          >
                            <span className="min-w-0 truncate">
                              {entry.move.san}
                            </span>
                            {annotation && (
                              <QualityMark
                                quality={annotation.quality}
                                title={tooltip}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <details className="border-t border-zinc-800/80 px-2 py-1.5 light:border-stone-300/80">
              <summary className="cursor-pointer select-none font-mono text-[9px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
                Quality guide
              </summary>
              <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[8px] text-zinc-500 light:text-stone-600">
                {(Object.keys(QUALITY_META) as ReviewQuality[]).map(
                  (quality) => {
                    const meta = QUALITY_META[quality];
                    return (
                      <span
                        key={quality}
                        className="inline-flex items-center gap-0.5"
                        title={meta.label}
                      >
                        <span
                          className={`inline-flex h-3.5 min-w-3.5 items-center justify-center rounded px-0.5 font-mono text-[8px] font-bold leading-none ${meta.className}`}
                        >
                          <QualityGlyph quality={quality} className="h-2.5 w-2.5" />
                        </span>
                        {meta.label}
                      </span>
                    );
                  },
                )}
              </div>
              <p className="mt-1 text-[8px] leading-relaxed text-zinc-500 light:text-stone-600">
                Stockfish depth-12 analysis when available, with a local
                fallback. Book moves are labelled from the opening library;
                everything else is measured against the engine&apos;s best
                line.
              </p>
            </details>
          </aside>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-zinc-800/80 px-4 py-3 light:border-stone-300/80">
          <span className="min-w-0 truncate text-[11px] text-zinc-500 light:text-stone-600">
            {index < 0
              ? "Starting position"
              : index >= total - 1
                ? "Final position"
                : `After ${game?.moves[index]?.san ?? ""}`}
            {currentAnnotation && currentMeta && (
              <span
                className={`ml-2 inline-flex items-center gap-1 font-mono font-bold ${currentMeta.className}`}
              >
                <QualityGlyph
                  quality={currentAnnotation.quality}
                  className="h-3 w-3"
                />
                {currentMeta.label}
                {showBestForCurrent
                  ? ` · best ${currentAnnotation.bestSan} · ${currentAnnotation.loss} cp`
                  : ""}
              </span>
            )}
            {analyzing && !currentAnnotation && index >= 0 && (
              <span className="ml-2 animate-pulse text-amber-300 light:text-amber-800">
                Analyzing…
              </span>
            )}
          </span>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close review
          </Button>
        </footer>
      </div>
    </div>
  );
}
