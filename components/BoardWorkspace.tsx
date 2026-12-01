"use client";

import { useState, type RefObject } from "react";
import dynamic from "next/dynamic";
import EvalBar from "@/components/EvalBar";
import EmotionMonitor from "@/components/EmotionMonitor";
import EmotionWhyCard from "@/components/EmotionWhyCard";
import FaceOverlayCanvas from "@/components/FaceOverlayCanvas";
import PromotionPicker from "@/components/PromotionPicker";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EMOTION_EMOJI, type EmotionScores } from "@/lib/emotionClassifier";
import type { EmotionLabel } from "@/lib/engineProfiles";
import type { EmotionTimelineEntry } from "@/hooks/useEmotionDetection";
import type { FaceFrame } from "@/lib/faceExplain";
import type { ProvenanceColor } from "@/lib/provenanceColors";
import type { ChessboardOptions } from "react-chessboard";

const Chessboard = dynamic(
  () => import("react-chessboard").then((mod) => mod.Chessboard),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center font-mono text-text-muted">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-500/30 border-t-amber-400" />
          Loading Sentio...
        </div>
      </div>
    ),
  },
);

interface BoardWorkspaceProps {
  evaluation: number | null;
  chessboardOptions: ChessboardOptions;
  boardWrapRef: RefObject<HTMLDivElement | null>;
  aiHandRef: RefObject<HTMLDivElement | null>;
  pendingPromotion: { from: string; to: string } | null;
  choosePromotion: (piece: "q" | "r" | "b" | "n") => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  emotion: EmotionLabel;
  emotionScores: EmotionScores | null;
  emotionTimeline: EmotionTimelineEntry[];
  emotionMode: "auto" | "manual";
  botRemark: string | null;
  handleBoardTouchEndCapture: (event: React.TouchEvent<HTMLDivElement>) => void;
  latestFrame: FaceFrame | null;
  latestFrameRef: RefObject<FaceFrame | null>;
  faceCount: number;
  cameraNotice: string | null;
  showAnnotations: boolean;
  setShowAnnotations: (v: boolean | ((prev: boolean) => boolean)) => void;
  lastMoveColor: ProvenanceColor | null;
  lastMoveLabel: string | null;
}

export default function BoardWorkspace({
  evaluation,
  chessboardOptions,
  boardWrapRef,
  aiHandRef,
  pendingPromotion,
  choosePromotion,
  videoRef,
  emotion,
  emotionScores,
  emotionTimeline,
  emotionMode,
  botRemark,
  handleBoardTouchEndCapture,
  latestFrame,
  latestFrameRef,
  faceCount,
  cameraNotice,
  showAnnotations,
  setShowAnnotations,
  lastMoveColor,
  lastMoveLabel,
}: BoardWorkspaceProps) {
  // Face-marker overlay + "why this emotion" explanation toggles, rendered
  // beside the camera feed.
  const [showMarkers, setShowMarkers] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-center xl:gap-6 xl:overflow-hidden xl:p-6">
      {/* Board column: evaluation bar, square board, annotation tools. */}
      <div className="flex w-full min-w-0 flex-col items-center gap-3 xl:min-h-0 xl:flex-1">
        <div className="flex w-full items-stretch justify-center gap-2">
          <div className="hidden shrink-0 self-stretch sm:flex">
            <EvalBar evaluation={evaluation} />
          </div>
          <div
            ref={boardWrapRef}
            className="relative aspect-square w-full min-w-0 max-w-[min(660px,100%)] touch-none overflow-hidden rounded-2xl border border-zinc-700/40 sentio-board-frame p-2 shadow-2xl sm:p-2.5 lg:max-w-[min(660px,calc(100dvh_-_13rem))] lg:p-3.5 light:border-stone-300"
            onTouchEndCapture={handleBoardTouchEndCapture}
          >
            <Chessboard options={chessboardOptions} />
            <div
              ref={aiHandRef}
              className="absolute left-0 top-0 z-30 pointer-events-none opacity-0"
              style={{
                transition: "opacity 120ms ease-out",
                filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.5))",
              }}
              title="Coach move"
            >
              <svg width="56" height="56" viewBox="0 0 24 24" fill="none">
                <path
                  d="M19.15 4.12c-.13-.14-.3-.2-.46-.2l-.02 0c-.16 0-.31.06-.42.17L14 8.28V4.5c0-.38-.31-.66-.69-.66-.38 0-.69.28-.69.66v5.23c0 .15-.11.27-.26.27-.15 0-.26-.12-.26-.27V2.69c0-.38-.31-.69-.69-.69-.38 0-.69.31-.69.69v6.86c0 .15-.11.27-.26.27-.15 0-.26-.12-.26-.27V4.46c0-.38-.31-.69-.69-.69-.38 0-.69.28-.69.69v6.5c0 .15-.11.27-.26.27-.15 0-.26-.12-.26-.27v-2.5c0-.38-.31-.69-.69-.69-.38 0-.69.28-.69.69v7.86c0 .34.13.66.36.9l3.08 3.24c.22.24.53.36.85.36h.03c.58 0 1.15-.22 1.58-.61l4.43-4.19c.47-.45.74-1.07.74-1.72v-9.09c0-.69-1-.77-1.6-1.29zM14.02 14.71h-3.31V13h3.31v1.71z"
                  fill="#f59e0b"
                  stroke="#18181b"
                  strokeWidth="1"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            {pendingPromotion ? (
              <PromotionPicker onChoose={choosePromotion} />
            ) : null}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center justify-center gap-2">
          <Button
            variant={showAnnotations ? "accent" : "outline"}
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs"
            title={showAnnotations ? "Hide move annotations" : "Show move annotations (provenance colors)"}
            aria-pressed={showAnnotations}
            onClick={() => setShowAnnotations((prev) => !prev)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <path d="m18 15-6-6-6 6" />
            </svg>
            Annotations
          </Button>
          {showAnnotations && lastMoveColor && (
            <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1 font-mono text-[10px] text-zinc-400 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90 light:text-stone-600">
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: lastMoveColor.hex }}
              />
              <span className="truncate max-w-[260px]" title={lastMoveLabel ?? lastMoveColor.label}>
                {lastMoveLabel ?? lastMoveColor.label}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Camera + emotion telemetry column. */}
      <div className="flex w-full max-w-[340px] shrink-0 flex-col items-stretch gap-3 self-center xl:w-[250px] 2xl:w-[280px]">
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950 shadow-xl light:border-stone-400/70 light:bg-[#d9d2c2]">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full scale-x-[-1] object-cover"
          />
          <FaceOverlayCanvas
            frameRef={latestFrameRef}
            emotion={emotion}
            active={showMarkers}
          />
          <div className="absolute inset-0 rounded-xl border border-amber-500/10 pointer-events-none" />
          <div className="absolute left-2 right-2 top-2 z-10 flex items-start justify-between gap-2">
            <div className="flex flex-col items-start gap-1.5">
              <Badge
                variant="muted"
                className="gap-1.5 bg-zinc-950/70 font-mono text-[10px] uppercase tracking-wider backdrop-blur-md light:bg-[#fffdf8]/85"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    cameraNotice
                      ? "bg-amber-400 light:bg-amber-600"
                      : "animate-pulse bg-emerald-400 light:bg-emerald-600"
                  }`}
                />
                {emotionMode === "manual" ? "Manual" : "Camera"}
              </Badge>
              {faceCount > 1 && (
                <Badge
                  variant="warning"
                  className="font-mono text-[10px] uppercase tracking-wider backdrop-blur-md"
                  title={`${faceCount} faces detected — only the primary player drives the emotion reading.`}
                >
                  Multiple faces ({faceCount})
                </Badge>
              )}
            </div>

            {/* Big, colour-coded emotion readout: the emoji is the first thing
                people look for when checking how the webcam is reading them. */}
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              title={`Detected emotion: ${emotion}`}
              className="flex items-center gap-2 rounded-2xl border bg-zinc-950/80 px-2.5 py-1.5 shadow-xl backdrop-blur-md light:bg-[#fffdf8]/92"
              style={{
                borderColor: `color-mix(in srgb, var(--emotion-${emotion}) 45%, transparent)`,
                boxShadow: `0 10px 28px -16px color-mix(in srgb, var(--emotion-${emotion}) 80%, transparent)`,
              }}
            >
              <span
                key={emotion}
                aria-hidden="true"
                className="emotion-emoji-pop text-2xl leading-none"
              >
                {EMOTION_EMOJI[emotion]}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-zinc-400 light:text-stone-600">
                  You feel
                </span>
                <span
                  className="truncate text-xs font-bold capitalize"
                  style={{ color: `var(--emotion-${emotion})` }}
                >
                  {emotion}
                </span>
              </span>
            </div>
          </div>
          {cameraNotice ? (
            <div
              role="status"
              className="absolute inset-x-2 bottom-2 z-10 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-zinc-950/90 px-2.5 py-2 text-[10px] leading-relaxed text-amber-200 backdrop-blur-md light:border-amber-300/80 light:bg-[#fffdf8]/95 light:text-amber-900"
            >
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 light:bg-amber-600" />
              <span>
                {cameraNotice} Switch <strong>Emotion</strong> to manual to keep playing.
              </span>
            </div>
          ) : showMarkers && !latestFrame ? (
            <div className="pointer-events-none absolute bottom-2 left-2 right-2 rounded-md bg-zinc-950/80 px-2 py-1 text-center font-mono text-[9px] text-zinc-400 backdrop-blur-sm light:bg-[#fffdf8]/90 light:text-stone-600">
              searching for a face…
            </div>
          ) : null}
        </div>

        {/* Overlay toggles: compact, labelled, and out of the feed itself. */}
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500 light:text-stone-600">
            Overlays
          </span>
          <div className="flex items-center gap-1.5" role="group" aria-label="Camera overlay options">
            <Button
              variant={showMarkers ? "accent" : "outline"}
              size="sm"
              className="h-7 gap-1 px-2 text-[10px]"
              title={showMarkers ? "Hide face markers" : "Show face markers (eyes, brows, lips)"}
              aria-pressed={showMarkers}
              onClick={() => setShowMarkers((prev) => !prev)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              Face
            </Button>
            <Button
              variant={showWhy ? "accent" : "outline"}
              size="sm"
              className="h-7 gap-1 px-2 text-[10px]"
              title={showWhy ? "Hide emotion explanation" : "Why this emotion?"}
              aria-pressed={showWhy}
              onClick={() => setShowWhy((prev) => !prev)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M9 18h6" />
                <path d="M10 22h4" />
                <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.4 1 2.3h6c0-.9.4-1.8 1-2.3A7 7 0 0 0 12 2Z" />
              </svg>
              Why
            </Button>
          </div>
        </div>

        {showWhy && <EmotionWhyCard frame={latestFrame} emotion={emotion} />}

        <EmotionMonitor
          scores={emotionScores}
          activeEmotion={emotion}
          timeline={emotionTimeline}
          manual={emotionMode === "manual"}
        />

        {botRemark && (
          <div className="w-full rounded-xl border border-amber-500/20 bg-amber-950/20 p-3 text-xs text-zinc-300 backdrop-blur-md light:border-amber-300/80 light:bg-amber-50/80 light:text-stone-800">
            <span className="mb-0.5 block font-bold text-amber-400 light:text-amber-800">
              Sentio Engine:
            </span>
            <span className="italic">{botRemark}</span>
          </div>
        )}
      </div>
    </div>
  );
}
