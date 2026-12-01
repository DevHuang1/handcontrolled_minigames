"use client";

import type { MoveReward } from "@/lib/moveRewards";

const TIER_STYLE = {
  great: {
    icon: "⚡",
    label: "text-amber-300 light:text-amber-800",
    ring: "border-amber-400/40 bg-amber-950/85 light:border-amber-300/80 light:bg-amber-50/95",
    glow: "shadow-[0_18px_50px_-24px_rgba(245,158,11,0.8)]",
  },
  brilliant: {
    icon: "💎",
    label: "text-cyan-200 light:text-teal-800",
    ring: "border-cyan-300/40 bg-cyan-950/85 light:border-teal-300/80 light:bg-teal-50/95",
    glow: "shadow-[0_18px_50px_-24px_rgba(34,211,238,0.8)]",
  },
} as const;

/**
 * Small, non-blocking celebration for a well-played move. It floats above the
 * board for a few seconds and never steals focus from the game.
 */
export default function MoveRewardToast({ reward }: { reward: MoveReward }) {
  const style = TIER_STYLE[reward.tier];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`move-reward-toast pointer-events-none fixed left-1/2 top-16 z-50 w-[min(92vw,26rem)] -translate-x-1/2 rounded-2xl border px-4 py-3 backdrop-blur-md ${style.ring} ${style.glow}`}
    >
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-2xl light:bg-black/5">
          {style.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className={`font-mono text-sm font-bold ${style.label}`}>
            {reward.label}
          </div>
          <div className="truncate text-[11px] text-zinc-300 light:text-stone-700">
            <span className="font-mono font-semibold text-zinc-100 light:text-stone-900">
              {reward.san}
            </span>
            <span className="mx-1.5 text-zinc-500">·</span>
            {reward.detail}
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-bold text-emerald-300 light:bg-emerald-600/10 light:text-emerald-800">
          +{reward.xp} XP
        </span>
      </div>
    </div>
  );
}
