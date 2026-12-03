"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  playGameDrawSound,
  playGameLoseSound,
  playGameWinSound,
} from "@/lib/audio";

export interface GameOverOverlayProps {
  resultText: string;
  xpGained?: number | null;
  onPlayAgain: () => void;
  onDismiss?: () => void;
  onReview?: () => void;
  onTrain?: () => void;
}

export default function GameOverOverlay({
  resultText,
  xpGained,
  onPlayAgain,
  onDismiss,
  onReview,
  onTrain,
}: GameOverOverlayProps) {
  const isWin = resultText === "You Win!";
  const isDraw = /draw|stalemate/i.test(resultText);
  const isResign = /resign/i.test(resultText);
  const isLoss = /lose/i.test(resultText);

  const tone = isWin
    ? {
        icon: "🏆",
        shell:
          "border-amber-400/40 bg-gradient-to-b from-amber-950/95 to-zinc-950/95 light:border-amber-300/80 light:from-amber-50 light:to-[#fffdf8]",
        title: "text-amber-300 light:text-amber-800",
        copy: "You beat Sentio. Want to run it back?",
      }
    : isDraw
      ? {
          icon: "🤝",
          shell:
            "border-violet-400/40 bg-gradient-to-b from-violet-950/95 to-zinc-950/95 light:border-violet-300/80 light:from-violet-50 light:to-[#fffdf8]",
          title: "text-violet-200 light:text-violet-800",
          copy: "A fair split. Want another game?",
        }
      : isResign || isLoss
        ? {
            icon: isResign ? "🏳️" : "♟️",
            shell:
              "border-rose-400/40 bg-gradient-to-b from-rose-950/95 to-zinc-950/95 light:border-rose-300/80 light:from-rose-50 light:to-[#fffdf8]",
            title: "text-rose-200 light:text-rose-800",
            copy: isResign
              ? "You resigned. Start fresh with Sentio?"
              : "Sentio took this one. Run it back?",
          }
        : {
            icon: "♟️",
            shell:
              "border-zinc-700/50 bg-gradient-to-b from-zinc-900/95 to-zinc-950/95 light:border-stone-300/80 light:from-white light:to-[#fffdf8]",
            title: "text-zinc-200 light:text-stone-800",
            copy: "Game over. Want to play another?",
          };

  useEffect(() => {
    if (isWin) playGameWinSound();
    else if (isDraw) playGameDrawSound();
    else if (isLoss || isResign) playGameLoseSound();
  }, [isWin, isDraw, isLoss, isResign]);

  useEffect(() => {
    if (!onDismiss) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onDismiss]);

  return (
    <div
      className="game-over-backdrop fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-result-title"
        aria-describedby="game-result-copy"
        className={`game-over-card w-full max-w-md rounded-3xl border p-6 shadow-2xl ${tone.shell}`}
      >
        <div className="text-center">
          <div className="text-6xl" aria-hidden="true">
            {tone.icon}
          </div>
          <p
            id="game-result-title"
            className={`mt-3 font-mono text-2xl font-extrabold ${tone.title}`}
          >
            {resultText}
          </p>
          <p
            id="game-result-copy"
            className="mt-1 text-sm text-zinc-400 light:text-stone-600"
          >
            {tone.copy}
          </p>

          {xpGained != null && xpGained > 0 && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 font-mono text-sm font-bold text-emerald-300 light:bg-emerald-600/10 light:text-emerald-800">
              +{xpGained} XP
            </div>
          )}
        </div>

        <div className="mt-6 space-y-2">
          <Button
            variant="default"
            className="w-full"
            onClick={onPlayAgain}
            autoFocus
          >
            ♟ Play Again with Sentio
          </Button>
          {onReview && (
            <Button variant="outline" className="w-full" onClick={onReview}>
              🔍 Review Game
            </Button>
          )}
          {onTrain && (
            <Button variant="outline" className="w-full" onClick={onTrain}>
              🧩 Train Instead
            </Button>
          )}
          {onDismiss && (
            <Button variant="ghost" className="w-full" onClick={onDismiss}>
              Not now
            </Button>
          )}
        </div>

        <p className="mt-4 text-center text-[10px] text-zinc-500 light:text-stone-600">
          Play Again starts a fresh game at the current difficulty.
        </p>
      </div>
    </div>
  );
}
