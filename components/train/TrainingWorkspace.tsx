"use client";

/**
 * TrainingWorkspace — the Train tab's entry hub and screen switcher.
 *
 * Owns lazy puzzle loading and routes the hub into rush, quizzes, the position
 * library, mistake review, sparring games, and progress. The hub is also the
 * home of the reward economy: level ring, quest stats, and the badge cabinet.
 * Progress state itself lives in page.tsx so the header badge stays live.
 */

import { useEffect, useState } from "react";
import type { Puzzle } from "@/lib/puzzles";
import {
  achievementsFor,
  levelFromXp,
  maxRatingForLevel,
  progressLevel,
  puzzleSolveCount,
  recordAnalyzedGame,
  recordLessonAttempt,
  tierForLevel,
  xpForLevel,
  type PuzzleProgress,
} from "@/lib/puzzleProgress";
import { EMOTION_EMOJI } from "@/lib/emotionClassifier";
import type { EmotionLabel } from "@/lib/engineProfiles";
import PuzzleRush from "./PuzzleRush";
import PositionTraining from "./PositionTraining";
import ProgressView from "./ProgressView";
import AchievementRow from "./AchievementRow";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type View = "hub" | "rush" | "learn" | "quiz" | "review" | "progress";

const TRAINING_VIEW_KEY = "sentio-training-view-v1";
const TRAINING_VIEWS: readonly View[] = [
  "hub",
  "rush",
  "learn",
  "quiz",
  "review",
  "progress",
];

const START_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export default function TrainingWorkspace({
  progress,
  emotion,
  onProgressUpdate,
  onPlayFromPosition,
}: {
  progress: PuzzleProgress;
  emotion: EmotionLabel;
  onProgressUpdate: (next: PuzzleProgress) => void;
  onPlayFromPosition: (fen: string) => void;
}) {
  const [view, setView] = useState<View>("hub");
  const [viewReady, setViewReady] = useState(false);
  const [puzzles, setPuzzles] = useState<Puzzle[] | null>(null);
  const [puzzleLoadError, setPuzzleLoadError] = useState<string | null>(null);

  // Reopen the same training room after a refresh.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(TRAINING_VIEW_KEY) as View | null;
        if (saved && TRAINING_VIEWS.includes(saved)) setView(saved);
      } catch {
        // Keep the hub default.
      }
      setViewReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!viewReady) return;
    try {
      window.localStorage.setItem(TRAINING_VIEW_KEY, view);
    } catch {
      // View persistence is optional.
    }
  }, [view, viewReady]);

  // Load the puzzle set lazily — only when Rush is first opened.
  useEffect(() => {
    if (view === "rush" && !puzzles) {
      import("@/lib/puzzles")
        .then((mod) => mod.loadPuzzles())
        .then((loaded) => {
          setPuzzleLoadError(null);
          setPuzzles(loaded);
        })
        .catch((error: unknown) =>
          setPuzzleLoadError(
            error instanceof Error ? error.message : "Unable to load puzzles.",
          ),
        );
    }
  }, [view, puzzles]);

  const curveLevel = levelFromXp(progress.xp);
  const level = progressLevel(progress);
  const tier = tierForLevel(level);
  const xpIntoLevel = progress.xp - xpForLevel(curveLevel);
  const xpForNext = Math.max(
    1,
    xpForLevel(curveLevel + 1) - xpForLevel(curveLevel),
  );

  if (view === "rush") {
    return puzzleLoadError ? (
      <CenteredMessage>
        <div className="text-center">
          <p className="text-red-300 light:text-red-700">Puzzle set could not be loaded.</p>
          <p className="mt-1 max-w-sm text-xs">{puzzleLoadError}</p>
          <Button variant="outline" className="mt-3" onClick={() => setView("hub")}>
            Back to training
          </Button>
        </div>
      </CenteredMessage>
    ) : puzzles ? (
      <PuzzleRush
        puzzles={puzzles}
        progress={progress}
        emotion={emotion}
        onProgressUpdate={onProgressUpdate}
        onExit={() => setView("hub")}
      />
    ) : (
      <CenteredMessage>Loading puzzle set…</CenteredMessage>
    );
  }

  if (view === "learn" || view === "quiz" || view === "review") {
    return (
      <PositionTraining
        progress={progress}
        initialMode={view === "learn" ? "study" : "practice"}
        reviewOnly={view === "review"}
        onPracticeResult={(result) =>
          onProgressUpdate(recordLessonAttempt(progress, result).progress)
        }
        onPlayFromPosition={onPlayFromPosition}
        onExit={() => setView("hub")}
      />
    );
  }

  if (view === "progress") {
    return (
      <ProgressView
        progress={progress}
        onAnalyzed={() =>
          onProgressUpdate(recordAnalyzedGame(progress).progress)
        }
        onExit={() => setView("hub")}
      />
    );
  }

  // Hub
  const ringCircumference = 2 * Math.PI * 45;
  const ringProgress = Math.min(1, xpIntoLevel / xpForNext);
  const xpPercent = Math.round(ringProgress * 100);
  const solvedPuzzles = puzzleSolveCount(progress);
  const achievements = achievementsFor(progress);
  const unlockedCount = achievements.filter((item) => item.unlocked).length;
  const showcase = achievements
    .slice()
    .sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? 1 : -1;
      return b.progress / b.target - a.progress / a.target;
    })
    .slice(0, 4);
  const recordLabel =
    progress.gamesPlayed > 0
      ? `${progress.gamesWon}W · ${progress.gamesDrawn}D · ${progress.gamesLost}L`
      : "No games yet";
  const reviewCount = progress.reviewLessonIds.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-5 sm:p-6">
      <div className="w-full max-w-4xl space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-violet-300 light:text-violet-700">
              Sentio Training Arena
            </p>
            <h2 className="mt-1 font-mono text-xl font-bold train-accent-text">
              🧩 Play. Solve. Get rewarded.
            </h2>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            🏅 {unlockedCount}/{achievements.length} badges
          </Badge>
        </div>

        {/* Profile hero: level ring, XP progress, and reward stats. */}
        <Card className="relative overflow-hidden border-violet-400/25">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl" />
          <CardContent className="relative flex flex-wrap items-center gap-5 p-5 sm:flex-nowrap">
            <svg
              width="104"
              height="104"
              viewBox="0 0 104 104"
              className="h-24 w-24 shrink-0 drop-shadow-[0_0_18px_rgba(167,139,250,0.18)]"
              aria-label={`Level ${level}, ${xpPercent}% to the next level`}
            >
              <circle
                cx="52"
                cy="52"
                r="45"
                fill="none"
                stroke="var(--panel-border)"
                strokeWidth="9"
              />
              <circle
                cx="52"
                cy="52"
                r="45"
                fill="none"
                stroke={tier.color}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={`${ringProgress * ringCircumference} ${ringCircumference}`}
                transform="rotate(-90 52 52)"
              />
              <text
                x="52"
                y="61"
                textAnchor="middle"
                className="font-mono"
                fontSize="24"
                fontWeight="bold"
                fill="currentColor"
              >
                {level}
              </text>
            </svg>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono text-lg font-bold"
                  style={{ color: tier.color }}
                >
                  {tier.name} · Level {level}
                </span>
                <Badge variant="muted">{xpPercent}% to next</Badge>
              </div>

              <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-400 transition-[width] duration-500 light:from-violet-600 light:to-fuchsia-600"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-zinc-500 light:text-stone-600">
                <span>
                  {xpIntoLevel} / {xpForNext} XP
                </span>
                <span>Next: Level {level + 1}</span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <StatPill icon="🔥" label="Best streak" value={String(progress.bestStreak)} />
                <StatPill icon="⚡" label="Great moves" value={String(progress.greatMoves)} />
                <StatPill icon="💎" label="Brilliant" value={String(progress.brilliantMoves)} />
                <StatPill icon="🏆" label="Record" value={recordLabel} />
                <StatPill icon="🧩" label="Puzzles" value={String(solvedPuzzles)} />
                <StatPill
                  icon="📈"
                  label="Ceiling"
                  value={String(maxRatingForLevel(level))}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* One-tap workout plus the new sparring route. */}
        <Card className="border-violet-400/25 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/5 to-transparent">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-300 light:text-violet-700">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-400" />
                Today&apos;s gauntlet
              </div>
              <div className="mt-1 font-mono text-base font-bold">
                Three short bursts. One sharper you.
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge variant="outline">◇ Quiz warm-up</Badge>
                <Badge variant="outline">⚡ Puzzle rush</Badge>
                <Badge variant="outline">⚔️ Spar Sentio</Badge>
                {reviewCount > 0 && (
                  <Badge variant="warning">
                    {reviewCount} review{reviewCount === 1 ? "" : "s"} waiting
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="default"
                onClick={() => setView(reviewCount > 0 ? "review" : "quiz")}
              >
                Start workout →
              </Button>
              <Button
                variant="outline"
                onClick={() => onPlayFromPosition(START_FEN)}
              >
                ⚔️ Spar Sentio
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
          <HubCard
            emoji="◇"
            title="Quiz Arena"
            description="Play the moves yourself with progressive hints and instant feedback."
            stat={`${progress.quizTotals.solved}/${progress.quizTotals.attempted} solved`}
            accent="bg-violet-500/15 text-violet-300 light:bg-violet-600/10 light:text-violet-700"
            onClick={() => setView("quiz")}
          />
          <HubCard
            emoji="□"
            title="Position Library"
            description="Openings, endgames, attacks, and mating nets — study then practice."
            stat={`${progress.lessonsCompleted.length} mastered`}
            accent="bg-sky-500/15 text-sky-300 light:bg-sky-600/10 light:text-sky-700"
            onClick={() => setView("learn")}
          />
          <HubCard
            emoji="↻"
            title="Mistake Review"
            description="Missed or hinted positions return here until you own them."
            stat={`${reviewCount} queued`}
            accent="bg-amber-500/15 text-amber-300 light:bg-amber-600/10 light:text-amber-800"
            onClick={() => setView("review")}
          />
          <HubCard
            emoji="⚡"
            title="Puzzle Rush"
            description="Timed and survival runs with streak-scaled XP and personal bests."
            stat={`Best ${progress.bestScores.rush}`}
            accent="bg-fuchsia-500/15 text-fuchsia-300 light:bg-fuchsia-600/10 light:text-fuchsia-700"
            onClick={() => {
              setPuzzleLoadError(null);
              setView("rush");
            }}
          />
          <HubCard
            emoji="⚔️"
            title="Sparring Match"
            description="Full game vs Sentio. Resign or offer a draw from the Game tab; great moves earn bonus XP."
            stat={recordLabel}
            accent="bg-emerald-500/15 text-emerald-300 light:bg-emerald-600/10 light:text-emerald-700"
            onClick={() => onPlayFromPosition(START_FEN)}
          />
          <HubCard
            emoji="↗"
            title="Progress & Analysis"
            description={`Track accuracy, tactical themes, and every earned badge. ${historyCountLabel(progress)}`}
            stat={`${progress.gamesAnalyzed} analyzed`}
            accent="bg-cyan-500/15 text-cyan-300 light:bg-cyan-600/10 light:text-cyan-700"
            onClick={() => setView("progress")}
          />
        </div>

        {/* Badge cabinet: the closest unlocks first, then recent trophies. */}
        <Card>
          <CardContent className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-mono text-sm font-bold">🏅 Badge cabinet</h3>
                <p className="mt-0.5 text-[10px] text-zinc-500 light:text-stone-600">
                  Earned from puzzles, quizzes, brave moves, and games.
                </p>
              </div>
              <Badge variant="muted" className="font-mono text-[10px]">
                {unlockedCount}/{achievements.length} unlocked
              </Badge>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {showcase.map((achievement) => (
                <AchievementRow key={achievement.id} achievement={achievement} />
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 w-full text-[11px]"
              onClick={() => setView("progress")}
            >
              See every badge →
            </Button>
          </CardContent>
        </Card>

        {/* Mood strip — Sentio twist */}
        <Card className="border-zinc-800/70">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex items-center gap-2.5 text-xs text-zinc-400 light:text-stone-700">
              <span className="text-xl">{EMOTION_EMOJI[emotion]}</span>
              <span>
                Sentio reads you as{" "}
                <strong className="capitalize text-zinc-200 light:text-stone-900">
                  {emotion}
                </strong>
                .
              </span>
            </div>
            <span className="text-[10px] text-zinc-500 light:text-stone-600">
              {emotion === "stressed" || emotion === "frustrated"
                ? "Puzzle difficulty eases while you regroup."
                : "Difficulty and engine strength adapt to your focus."}
            </span>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function historyCountLabel(progress: PuzzleProgress): string {
  return progress.gamesAnalyzed > 0
    ? `${progress.gamesAnalyzed} games analyzed.`
    : "No analyses yet.";
}

function StatPill({
  icon,
  label,
  value,
}: {
  icon: string;
  label: string;
  value: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1 text-[10px] text-zinc-400 light:border-stone-300/80 light:bg-stone-100/70 light:text-stone-700"
      title={`${label}: ${value}`}
    >
      <span aria-hidden="true">{icon}</span>
      <span className="uppercase tracking-wider">{label}</span>
      <span className="font-mono font-bold text-zinc-200 light:text-stone-900">
        {value}
      </span>
    </span>
  );
}

function HubCard({
  emoji,
  title,
  description,
  stat,
  accent,
  onClick,
}: {
  emoji: string;
  title: string;
  description: string;
  stat?: string;
  accent: string;
  onClick: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="group cursor-pointer rounded-xl transition-transform hover:-translate-y-0.5"
    >
      <Card className="h-full transition-colors group-hover:border-violet-400/40 light:group-hover:border-violet-300">
        <CardContent className="flex h-full flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <span
              aria-hidden="true"
              className={`grid h-10 w-10 place-items-center rounded-xl text-lg ${accent}`}
            >
              {emoji}
            </span>
            {stat ? (
              <span className="max-w-[55%] truncate rounded-full border border-zinc-800/80 bg-zinc-950/50 px-2 py-1 font-mono text-[9px] text-zinc-500 light:border-stone-300/80 light:bg-stone-100/70 light:text-stone-600">
                {stat}
              </span>
            ) : null}
          </div>
          <div className="mt-3 font-mono text-sm font-bold">{title}</div>
          <p className="mt-1 flex-1 text-xs leading-relaxed text-zinc-400 light:text-stone-700">
            {description}
          </p>
          <div className="mt-3 flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 light:text-stone-600">
            <span>Open</span>
            <span className="transition-transform group-hover:translate-x-0.5">
              →
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function CenteredMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-sm text-zinc-400 light:text-stone-600">
      {children}
    </div>
  );
}
