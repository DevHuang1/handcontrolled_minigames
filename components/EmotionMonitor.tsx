"use client";

import { EMOTION_LABELS, type EmotionLabel } from "@/lib/engineProfiles";
import type { EmotionScores } from "@/lib/emotionClassifier";
import type { EmotionTimelineEntry } from "@/hooks/useEmotionDetection";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export type { EmotionTimelineEntry };

const EMOTION_COLORS: Record<EmotionLabel, string> = {
  calm: "bg-sky-400 light:bg-sky-600",
  focused: "bg-cyan-400 light:bg-teal-600",
  neutral: "bg-zinc-400 light:bg-stone-500",
  frustrated: "bg-orange-400 light:bg-orange-600",
  stressed: "bg-red-400 light:bg-red-600",
  confident: "bg-emerald-400 light:bg-emerald-600",
};

/** Static class names so Tailwind can see every label colour at build time. */
const EMOTION_TEXT_COLORS: Record<EmotionLabel, string> = {
  calm: "text-sky-300 light:text-sky-700",
  focused: "text-cyan-300 light:text-teal-700",
  neutral: "text-zinc-300 light:text-stone-700",
  frustrated: "text-orange-300 light:text-orange-700",
  stressed: "text-red-300 light:text-red-700",
  confident: "text-emerald-300 light:text-emerald-700",
};

/** How many timeline segments to keep visible (oldest dropped first). */
const TIMELINE_LIMIT = 120;

export default function EmotionMonitor({
  scores,
  activeEmotion,
  timeline,
  manual,
}: {
  scores: EmotionScores | null;
  activeEmotion: EmotionLabel;
  timeline: EmotionTimelineEntry[];
  manual: boolean;
}) {
  const maxScore = scores
    ? Math.max(...EMOTION_LABELS.map((label) => scores[label]), 0.0001)
    : 1;
  const recent = timeline.slice(-TIMELINE_LIMIT);

  return (
    <Card className="w-full border-zinc-800/80 bg-zinc-950/60 light:border-stone-300/80 light:bg-[#fffdf8]/75">
      <CardContent className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 light:text-teal-800/80">
            Emotion telemetry
          </span>
          <Badge variant={manual ? "warning" : "muted"} className="text-[10px]">
            {manual ? "manual override" : "live"}
          </Badge>
        </div>

        {/* Score bars: current evidence per game emotion. */}
        <div className="flex flex-col gap-1">
          {EMOTION_LABELS.map((label) => {
            const value = scores?.[label] ?? 0;
            const width = Math.min(100, (value / maxScore) * 100);
            const isActive = label === activeEmotion;
            return (
              <div key={label} className="flex items-center gap-2">
                <span
                  className={`w-16 shrink-0 text-right font-mono text-[10px] capitalize ${
                    isActive
                      ? EMOTION_TEXT_COLORS[label]
                      : "text-zinc-500 light:text-stone-600"
                  }`}
                >
                  {label}
                </span>
                <div
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-900 light:bg-stone-200/80"
                  role="img"
                  aria-label={`${label}: ${value.toFixed(2)}`}
                  title={value.toFixed(3)}
                >
                  <div
                    className={`h-full rounded-full ${EMOTION_COLORS[label]} ${
                      isActive ? "" : "opacity-40"
                    } transition-all duration-500`}
                    style={{ width: `${width}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Timeline strip: the emotional arc of the game so far. */}
        {recent.length > 0 && (
          <div className="mt-2 border-t border-zinc-800/70 pt-2 light:border-stone-300/80">
            <div className="flex h-2 items-stretch gap-px overflow-hidden rounded-sm">
              {recent.map((entry, index) => (
                <div
                  key={`${entry.at}-${index}`}
                  className={`h-full flex-1 ${EMOTION_COLORS[entry.emotion]}`}
                  title={`${entry.emotion} @ ${new Date(entry.at).toLocaleTimeString()}`}
                />
              ))}
            </div>
            <div className="mt-1 text-right font-mono text-[9px] text-zinc-500 light:text-stone-600">
              {recent.length} sample{recent.length === 1 ? "" : "s"}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
