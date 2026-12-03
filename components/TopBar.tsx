"use client";

import { Button } from "@/components/ui/button";
import { playUiClick } from "@/lib/audio";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import type { EngineProfile } from "@/lib/gameTypes";
import type { EmotionLabel } from "@/lib/engineProfiles";
import { EMOTION_EMOJI } from "@/lib/emotionClassifier";
import type { PuzzleProgress } from "@/lib/puzzleProgress";
import { progressLevel, tierForLevel } from "@/lib/puzzleProgress";

export interface TopBarProps {
  workspaceTab: "games" | "learning";
  setWorkspaceTab: (tab: "games" | "learning") => void;
  activeGameLabel?: string | null;
  onSwitchGame?: () => void;
  showChessControls?: boolean;
  emotionMode: "auto" | "manual";
  setEmotionMode: (mode: "auto" | "manual") => void;
  emotion: EmotionLabel;
  setEmotion: (e: EmotionLabel) => void;
  engineProfile: EngineProfile;
  soundMuted: boolean;
  setSoundMuted: (muted: boolean) => void;
  theme: "dark" | "light";
  setTheme: (t: "dark" | "light") => void;
  isBotThinking: boolean;
  trainProgress: PuzzleProgress;
  progressLoaded: boolean;
}

export default function TopBar({
  workspaceTab,
  setWorkspaceTab,
  activeGameLabel = null,
  onSwitchGame,
  showChessControls = true,
  emotionMode,
  setEmotionMode,
  emotion,
  setEmotion,
  engineProfile,
  soundMuted,
  setSoundMuted,
  theme,
  setTheme,
  isBotThinking,
  trainProgress,
  progressLoaded,
}: TopBarProps) {
  const selectTriggerClass =
    "h-8 rounded-md border-zinc-800 bg-zinc-900/80 px-2.5 text-xs text-zinc-200 shadow-none focus:ring-1 focus:ring-amber-500/40 light:border-stone-300/90 light:bg-[#fffdf8]/90 light:text-stone-800";

  return (
    <header className="border-b border-zinc-800/80 bg-zinc-950/80 px-3 py-2 shadow-sm backdrop-blur-md light:border-stone-200 light:bg-[#fffcf5]/88 light:shadow-[0_1px_0_rgba(255,255,255,0.6),0_10px_30px_-24px_rgba(72,56,32,0.35)]">
      <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap xl:gap-3">
        <div className="flex shrink-0 items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.6)] animate-pulse light:bg-amber-600 light:shadow-[0_0_10px_rgba(180,83,9,0.35)]" />
          <span className="font-mono text-sm font-bold tracking-tight text-amber-500 sm:text-base light:text-amber-800">
            Sentio
          </span>
        </div>

        <nav
          className="workspace-nav z-50 flex shrink-0 items-center gap-0.5 rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-0.5 light:border-stone-300/80 light:bg-stone-100/90"
          aria-label="Workspace navigation"
        >
          <Button
            variant={workspaceTab === "games" ? "accent" : "ghost"}
            size="sm"
            aria-current={workspaceTab === "games" ? "page" : undefined}
            onClick={() => setWorkspaceTab("games")}
          >
            🎮 Games
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-current={workspaceTab === "learning" ? "page" : undefined}
            onClick={() => setWorkspaceTab("learning")}
            className={
              workspaceTab === "learning"
                ? "bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/30 hover:bg-cyan-500/25 light:bg-teal-600/10 light:text-teal-800 light:ring-teal-600/30 light:hover:bg-teal-600/15"
                : ""
            }
          >
            🧪 Learning &amp; AI Lab
          </Button>
        </nav>

        {workspaceTab === "games" && activeGameLabel && onSwitchGame && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 border-amber-500/35 text-xs text-amber-300 hover:bg-amber-500/10 light:border-amber-700/35 light:text-amber-900 light:hover:bg-amber-600/10"
              onClick={onSwitchGame}
            >
              ← Switch game
            </Button>
            <Badge variant="accent" className="hidden font-mono text-[10px] sm:inline-flex">
              {activeGameLabel}
            </Badge>
          </div>
        )}

        {/* Settings clusters: full-width second row on phones, inline from xl up. */}
        <div className="order-3 flex w-full flex-wrap items-center gap-2 xl:order-none xl:w-auto xl:flex-1">
          {showChessControls && (
            <>
              <div className="flex items-center gap-1.5">
                <Select
                  value={emotionMode}
                  onValueChange={(v) => setEmotionMode(v as "auto" | "manual")}
                >
                  <SelectTrigger
                    aria-label="Emotion source"
                    className={`${selectTriggerClass} w-[132px] sm:w-[140px]`}
                  />
                  <SelectContent>
                    <SelectItem value="auto">Auto (Webcam)</SelectItem>
                    <SelectItem value="manual">Manual</SelectItem>
                  </SelectContent>
                </Select>
                {emotionMode === "manual" && (
                  <Select
                    value={emotion}
                    onValueChange={(v) => setEmotion(v as EmotionLabel)}
                  >
                    <SelectTrigger
                      aria-label="Manual emotion"
                      className={`${selectTriggerClass} w-[112px] sm:w-[120px]`}
                    />
                    <SelectContent>
                      <SelectItem value="calm">Calm</SelectItem>
                      <SelectItem value="focused">Focused</SelectItem>
                      <SelectItem value="neutral">Neutral</SelectItem>
                      <SelectItem value="frustrated">Frustrated</SelectItem>
                      <SelectItem value="stressed">Stressed</SelectItem>
                      <SelectItem value="confident">Confident</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <Badge
                  variant={emotion}
                  className="capitalize"
                  title={`Live detected emotion: ${emotion}. Engine strength updates when Sentio moves.`}
                >
                  {EMOTION_EMOJI[emotion]} {emotion}
                </Badge>
                {progressLoaded && (
                  <Badge
                    variant="outline"
                    className="hidden font-mono text-[10px] sm:inline-flex xl:hidden 2xl:inline-flex"
                    style={{
                      color: tierForLevel(progressLevel(trainProgress)).color,
                    }}
                    title={`Training level ${progressLevel(trainProgress)} · ${trainProgress.xp} XP`}
                  >
                    🏅 Lv {progressLevel(trainProgress)}
                  </Badge>
                )}
                <Badge variant="muted" className="font-mono font-semibold">
                  {engineProfile.elo} ELO
                </Badge>
                <span className="hidden text-zinc-500 2xl:inline light:text-stone-600">
                  d:{engineProfile.depth}
                </span>
                {isBotThinking && (
                  <span className="animate-pulse font-medium text-amber-500 light:text-amber-800">
                    Thinking...
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        <div className="order-2 ml-auto flex shrink-0 items-center gap-1 xl:order-none xl:ml-0">
          <Button
            variant="ghost"
            size="icon"
            silent
            className="h-9 w-9"
            onClick={() => {
              const nextMuted = !soundMuted;
              setSoundMuted(nextMuted);
              if (!nextMuted) playUiClick();
            }}
            title={
              soundMuted
                ? "Sound muted — click to enable"
                : "Sound on — click to mute"
            }
            aria-label={soundMuted ? "Enable sound" : "Mute sound"}
            aria-pressed={!soundMuted}
          >
            <span
              className={`text-base leading-none ${soundMuted ? "text-rose-400 light:text-rose-600" : "text-emerald-400 light:text-emerald-700"}`}
            >
              {soundMuted ? "🔇" : "🔊"}
            </span>
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title={
              theme === "dark"
                ? "Switch to light mode"
                : "Switch to dark mode"
            }
            aria-label="Toggle light / dark mode"
          >
            <span className="text-base leading-none">
              {theme === "dark" ? "☀️" : "🌙"}
            </span>
          </Button>
        </div>
      </div>
    </header>
  );
}
