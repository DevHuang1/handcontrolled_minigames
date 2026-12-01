"use client";

import { useEffect, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  EMOTION_DOT_CLASS,
  EMOTION_TEXT_CLASS,
} from "@/lib/emotionPalette";
import { normalizeEmotion } from "@/lib/engineProfiles";
import type { PlayerColor } from "@/lib/multiplayer";
import type { GameResult } from "@/lib/puzzleProgress";

type OpponentCamProps = {
  roomCode: string | null;
  color: PlayerColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  emotion: { emotion: string; scores: Record<string, number> | null } | null;
  mediaState: string;
  gameResult: GameResult | null;
  emote: { emoji: string; label: string; at: number } | null;
  onLeave: () => void;
  onRematch: () => void;
};

const MEDIA_LABEL: Record<string, string> = {
  idle: "Camera off",
  new: "Camera starting",
  connecting: "Camera connecting",
  connected: "Camera live",
  disconnected: "Camera disconnected",
  failed: "Camera unavailable",
  closed: "Camera off",
};

/**
 * Picture-in-picture card for the remote player: live face feed, the emotion
 * badge computed from their webcam, the room code and match controls. The
 * video is never mirrored — the opponent should look the right way round.
 */
export default function OpponentCam({
  roomCode,
  color,
  peerName,
  connected,
  remoteStream,
  emotion,
  mediaState,
  gameResult,
  emote,
  onLeave,
  onRematch,
}: OpponentCamProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!remoteStream) {
      video.srcObject = null;
      return;
    }
    video.srcObject = remoteStream;
    video.play().catch(() => {
      // Autoplay may need a gesture; the stream stays attached regardless.
    });
    return () => {
      if (video.srcObject === remoteStream) video.srcObject = null;
    };
  }, [remoteStream]);

  const emotionLabel = emotion ? normalizeEmotion(emotion.emotion) : null;
  const sideLabel =
    color === "w" ? "You are White" : color === "b" ? "You are Black" : null;
  const mediaLabel = connected
    ? MEDIA_LABEL[mediaState] ?? "Camera"
    : "Waiting for opponent";

  return (
    <div className="fixed right-4 top-52 z-[60] w-64 max-sm:bottom-16 max-sm:left-2 max-sm:right-2 max-sm:top-auto max-sm:w-auto">
      <Card className="overflow-hidden border-cyan-500/30 bg-black/70 text-zinc-100 shadow-2xl backdrop-blur-md light:border-teal-300/70 light:bg-[#fffdf8]/95 light:text-stone-900">
        <CardContent className="p-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">
                {peerName ?? "Opponent"}
              </div>
              <div className="font-mono text-[10px] text-zinc-500 light:text-stone-500">
                {sideLabel}
                {roomCode ? ` · ${roomCode}` : ""}
              </div>
            </div>
            <Badge variant={connected ? "success" : "muted"}>
              {connected ? "Live" : "Away"}
            </Badge>
          </div>

          <div className="relative aspect-video overflow-hidden rounded-md border border-zinc-800 bg-zinc-950 light:border-stone-200">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${
                remoteStream ? "opacity-100" : "opacity-0"
              }`}
            />
            {!remoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center">
                <span className="text-[11px] font-medium text-zinc-400 light:text-stone-500">
                  {connected ? "Waiting for their camera" : "Opponent left"}
                </span>
                <span className="text-[10px] text-zinc-600 light:text-stone-400">
                  Face sharing starts automatically
                </span>
              </div>
            )}
            {emotionLabel && (
              <div className="absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-full border border-white/10 bg-black/65 px-2 py-0.5 backdrop-blur-sm">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${EMOTION_DOT_CLASS[emotionLabel]}`}
                />
                <span
                  className={`text-[10px] font-medium capitalize ${EMOTION_TEXT_CLASS[emotionLabel]}`}
                >
                  {emotionLabel}
                </span>
              </div>
            )}
            {emote && (
              <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-center gap-1.5 rounded-md border border-violet-400/40 bg-black/80 px-2 py-1 text-[11px] font-medium text-violet-100 shadow-lg backdrop-blur-sm">
                <span aria-hidden="true">{emote.emoji}</span>
                <span>{emote.label}</span>
              </div>
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] text-zinc-500 light:text-stone-500">
              {mediaLabel}
            </span>
            <div className="flex items-center gap-1">
              {gameResult && connected && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  onClick={onRematch}
                >
                  Rematch
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10px] text-zinc-300 hover:bg-white/10 light:text-stone-700 light:hover:bg-stone-200/70"
                onClick={onLeave}
              >
                Leave
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
