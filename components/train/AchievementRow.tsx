"use client";

import type { Achievement } from "@/lib/puzzleProgress";

/** Compact badge row used by the training hub and the full progress view. */
export default function AchievementRow({
  achievement,
}: {
  achievement: Achievement;
}) {
  const percent = Math.round(
    (achievement.progress / Math.max(1, achievement.target)) * 100,
  );

  return (
    <div
      className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
        achievement.unlocked
          ? "border-violet-400/30 bg-violet-500/10 light:border-violet-300/80 light:bg-violet-50/80"
          : "border-zinc-800/70 bg-zinc-900/40 light:border-stone-300/70 light:bg-stone-100/60"
      }`}
      title={achievement.description}
    >
      <span
        aria-hidden="true"
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-lg ${
          achievement.unlocked
            ? "bg-violet-500/20 light:bg-violet-600/10"
            : "bg-zinc-800/80 opacity-60 grayscale light:bg-stone-200"
        }`}
      >
        {achievement.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-xs font-semibold text-zinc-200 light:text-stone-900">
            {achievement.title}
          </span>
          <span
            className={`shrink-0 font-mono text-[9px] uppercase tracking-wider ${
              achievement.unlocked
                ? "text-violet-300 light:text-violet-700"
                : "text-zinc-500 light:text-stone-600"
            }`}
          >
            {achievement.unlocked
              ? "Unlocked"
              : `${achievement.progress}/${achievement.target}`}
          </span>
        </div>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${
              achievement.unlocked
                ? "bg-violet-400 light:bg-violet-600"
                : "bg-zinc-600 light:bg-stone-500"
            }`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
