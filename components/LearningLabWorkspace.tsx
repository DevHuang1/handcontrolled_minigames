"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { EmotionLabel } from "@/lib/engineProfiles";
import type { PuzzleProgress } from "@/lib/puzzleProgress";

const AILabWorkspace = dynamic(() => import("@/components/AILabWorkspace"), {
  ssr: false,
  loading: () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-zinc-400">
      Loading AI Lab…
    </div>
  ),
});

const LogicianPanel = dynamic(() => import("@/components/LogicianPanel"), {
  ssr: false,
  loading: () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-zinc-400">
      Loading Prolog Knowledge Base…
    </div>
  ),
});

const TrainingWorkspace = dynamic(
  () => import("@/components/train/TrainingWorkspace"),
  {
    ssr: false,
    loading: () => (
      <div className="grid flex-1 place-items-center p-6 text-sm text-zinc-400">
        Loading training arena…
      </div>
    ),
  },
);

export type LearningSubTab = "prolog" | "aiLab" | "train";

type LearningLabWorkspaceProps = {
  initialSubTab?: LearningSubTab;
  gamePosition: string;
  isBotThinking: boolean;
  lastBotMove: { uci: string; san: string; fen: string } | null;
  emotion: EmotionLabel;
  theme: "dark" | "light";
  trainProgress: PuzzleProgress;
  onProgressUpdate: (next: PuzzleProgress) => void;
  onPlayFromPosition: (fen: string) => void;
  onPlayPrologMove: (uci: string) => void;
  canPlayPrologMove: boolean;
};

export default function LearningLabWorkspace({
  initialSubTab = "prolog",
  gamePosition,
  isBotThinking,
  lastBotMove,
  emotion,
  theme,
  trainProgress,
  onProgressUpdate,
  onPlayFromPosition,
  onPlayPrologMove,
  canPlayPrologMove,
}: LearningLabWorkspaceProps) {
  const [subTab, setSubTab] = useState<LearningSubTab>(initialSubTab);

  return (
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      aria-label="Learning and AI Lab"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950/70 px-4 py-2.5 backdrop-blur-md light:border-stone-200 light:bg-[#fffcf5]/88">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant={subTab === "prolog" ? "accent" : "ghost"}
            size="sm"
            onClick={() => setSubTab("prolog")}
          >
            🧠 Prolog Rules
          </Button>
          <Button
            variant={subTab === "aiLab" ? "accent" : "ghost"}
            size="sm"
            onClick={() => setSubTab("aiLab")}
          >
            🔬 AI Lab
          </Button>
          <Button
            variant={subTab === "train" ? "accent" : "ghost"}
            size="sm"
            onClick={() => setSubTab("train")}
          >
            🧩 Train &amp; Puzzles
          </Button>
        </div>
        <Badge variant="outline" className="font-mono text-[10px]">
          Non-game learning, Prolog logic &amp; AI analysis
        </Badge>
      </div>

      {subTab === "prolog" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="sentio-card mx-auto max-w-4xl rounded-2xl p-4 sm:p-6">
            <LogicianPanel
              fen={gamePosition}
              active
              onPlayMove={onPlayPrologMove}
              canPlayMove={canPlayPrologMove}
            />
          </div>
        </div>
      ) : subTab === "aiLab" ? (
        <AILabWorkspace
          gamePosition={gamePosition}
          isBotThinking={isBotThinking}
          lastBotMove={lastBotMove}
          emotion={emotion}
          theme={theme}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <TrainingWorkspace
            progress={trainProgress}
            emotion={emotion}
            onProgressUpdate={onProgressUpdate}
            onPlayFromPosition={onPlayFromPosition}
          />
        </div>
      )}
    </section>
  );
}
