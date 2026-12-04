"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  buildInviteLink,
  extractRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  ROOM_CODE_LENGTH,
  type MultiplayerPhase,
  type PlayerColor,
} from "@/lib/multiplayer";

type MultiplayerLobbyProps = {
  open: boolean;
  initialCode: string | null;
  gameId?: string;
  phase: MultiplayerPhase;
  roomCode: string | null;
  color: PlayerColor | null;
  peerName: string | null;
  error: string | null;
  defaultName: string;
  onCreate: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  onLeave: () => void;
  onClose: () => void;
};

const PHASE_LABEL: Record<MultiplayerPhase, string> = {
  idle: "Ready",
  connecting: "Connecting…",
  waiting: "Waiting for opponent",
  ready: "Connected",
  reconnecting: "Reconnecting…",
  error: "Connection issue",
};

/**
 * Lobby for the two-player 3D arena. The host creates a room and shares the
 * six-character code (or the ?mp= invite link); the guest joins with it. Once
 * both seats are filled the page swaps the live-AI opponent for the remote
 * player and each side controls only their own colour by hand.
 */
export default function MultiplayerLobby({
  open,
  initialCode,
  gameId,
  phase,
  roomCode,
  color,
  peerName,
  error,
  defaultName,
  onCreate,
  onJoin,
  onLeave,
  onClose,
}: MultiplayerLobbyProps) {
  const [name, setName] = useState(defaultName);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [inviteQr, setInviteQr] = useState<string | null>(null);
  const autoJoinedCodeRef = useRef<string | null>(null);

  // Sync the saved name / invite code when the dialog opens, and auto-join
  // immediately when arriving via a room invite link.
  useEffect(() => {
    if (!open) return;
    const normalized = initialCode ? normalizeRoomCode(initialCode) : "";
    const frame = window.requestAnimationFrame(() => {
      if (defaultName) setName(defaultName);
      if (normalized) setCode(normalized);
      setCopied(false);
      if (
        normalized &&
        isValidRoomCode(normalized) &&
        !roomCode &&
        phase === "idle" &&
        autoJoinedCodeRef.current !== normalized
      ) {
        autoJoinedCodeRef.current = normalized;
        onJoin(normalized, (defaultName || "Player").trim() || "Player");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, defaultName, initialCode, roomCode, phase, onJoin]);

  // Generate a scannable invite QR code for the active room so a friend can
  // scan directly from the host's screen and jump straight into this game.
  useEffect(() => {
    if (!open || !roomCode) {
      const frame = window.requestAnimationFrame(() => setInviteQr(null));
      return () => window.cancelAnimationFrame(frame);
    }
    let cancelled = false;
    const url = buildInviteLink(
      window.location.origin,
      window.location.pathname,
      roomCode,
      gameId,
    );
    void import("qrcode")
      .then((mod) =>
        mod.default.toDataURL(url, {
          margin: 1,
          width: 220,
          errorCorrectionLevel: "M",
          color: { dark: "#05070f", light: "#f8fafc" },
        }),
      )
      .then((dataUrl) => {
        if (!cancelled) setInviteQr(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setInviteQr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, roomCode, gameId]);

  if (!open) return null;

  const busy = phase === "connecting" || phase === "reconnecting";
  const canJoin = isValidRoomCode(code) && !busy;
  const hasInvalidChars =
    code.length === ROOM_CODE_LENGTH && !isValidRoomCode(code);
  const racing = gameId === "racing";
  const sideLabel = racing
    ? color === "w"
      ? "You are Player 1"
      : color === "b"
        ? "You are Player 2"
        : null
    : color === "w"
      ? "You are White"
      : color === "b"
        ? "You are Black"
        : null;

  async function copyInvite(): Promise<void> {
    if (!roomCode) return;
    const url = buildInviteLink(
      window.location.origin,
      window.location.pathname,
      roomCode,
      gameId,
    );
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  function submitJoin(): void {
    if (!canJoin) return;
    onJoin(code, name);
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm light:bg-stone-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="multiplayer-lobby-title"
    >
      <Card className="w-full max-w-md border-zinc-700/70 bg-[#0b0d14]/95 text-zinc-100 shadow-2xl light:border-stone-300 light:bg-[#fffdf8] light:text-stone-900">
        <CardContent className="p-5">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2
                id="multiplayer-lobby-title"
                className="text-lg font-semibold tracking-tight"
              >
                {racing ? "Host a 2-player race" : "Play a friend"}
              </h2>
              <p className="mt-1 text-xs text-zinc-400 light:text-stone-600">
                {racing
                  ? "Create a room and share the code. Both drivers scan a phone wheel QR and ready up before the start."
                  : "Human vs human in the 3D hand arena. Each player needs a webcam."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={phase === "error" ? "destructive" : "info"}>
                {PHASE_LABEL[phase]}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close multiplayer lobby"
                onClick={onClose}
                className="h-7 w-7 text-zinc-400 light:text-stone-600"
              >
                ×
              </Button>
            </div>
          </div>

          {roomCode ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4 text-center light:border-teal-300 light:bg-teal-50">
                <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-400 light:text-stone-500">
                  Room code
                </div>
                <div
                  aria-label={`Room code ${roomCode}`}
                  className="mt-1 font-mono text-3xl font-bold tracking-[0.35em] text-cyan-200 light:text-teal-800"
                >
                  {roomCode}
                </div>
                <div className="mt-2 flex items-center justify-center gap-2">
                  {sideLabel && <Badge variant="outline">{sideLabel}</Badge>}
                  <Badge
                    variant={phase === "ready" ? "success" : "warning"}
                  >
                    {phase === "ready"
                      ? peerName
                        ? `Opponent: ${peerName}`
                        : "Opponent connected"
                      : "Waiting for your opponent…"}
                  </Badge>
                </div>
                {inviteQr && phase !== "ready" && (
                  <div className="mt-3 flex flex-col items-center gap-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={inviteQr}
                      alt={`QR code to join room ${roomCode}`}
                      className="h-40 w-40 rounded-xl border border-white/20 bg-white p-1.5 shadow-lg"
                    />
                    <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400 light:text-stone-600">
                      Scan on another device to join
                    </span>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="accent"
                  className="flex-1"
                  onClick={() => void copyInvite()}
                >
                  {copied ? "Invite link copied" : "Copy invite link"}
                </Button>
                <Button type="button" variant="outline" onClick={onLeave}>
                  Leave room
                </Button>
              </div>

              <p className="text-[11px] leading-relaxed text-zinc-500 light:text-stone-600">
                {racing
                  ? "Send the code or link to your rival. When they join, both of you get a personal wheel QR: scan it, enable gyro, calibrate, and tap Ready. The host starts only after both wheels are ready."
                  : "Send the code or link to your friend. When they join, the board switches to two human players: each side controls only its own pieces with its hand, and your camera feeds are shared peer-to-peer with an emotion badge."}
              </p>

              {error && (
                <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 light:border-rose-400 light:bg-rose-50 light:text-rose-700">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">
                  Your name
                </span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={24}
                  placeholder="Player"
                  className="w-full rounded-md border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-cyan-500 light:border-stone-300 light:bg-white light:text-stone-900 light:placeholder:text-stone-400 light:focus:border-teal-500"
                />
              </label>

              <Button
                type="button"
                variant="accent"
                className="w-full"
                disabled={busy}
                onClick={() => onCreate(name)}
              >
                {phase === "connecting"
                  ? "Creating room…"
                  : racing
                    ? "Create a race room"
                    : "Create a room"}
              </Button>

              <div className="flex items-center gap-3 text-[10px] uppercase tracking-wider text-zinc-500 light:text-stone-500">
                <span className="h-px flex-1 bg-zinc-800 light:bg-stone-200" />
                or join a room
                <span className="h-px flex-1 bg-zinc-800 light:bg-stone-200" />
              </div>

              <div className="flex gap-2">
                <input
                  value={code}
                  onChange={(event) => setCode(extractRoomCode(event.target.value))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") submitJoin();
                  }}
                  maxLength={160}
                  placeholder="Room code or invite link"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Room code"
                  className="w-full flex-1 rounded-md border border-zinc-700 bg-zinc-900/80 px-3 py-2 font-mono text-sm uppercase tracking-[0.25em] text-zinc-100 outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-zinc-600 focus:border-cyan-500 light:border-stone-300 light:bg-white light:text-stone-900 light:placeholder:text-stone-400 light:focus:border-teal-500"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canJoin}
                  onClick={submitJoin}
                >
                  Join room
                </Button>
              </div>
              {hasInvalidChars && (
                <p className="text-[11px] text-amber-300 light:text-amber-700">
                  Room codes never use I, O, 0, or 1 — double-check the characters.
                </p>
              )}

              {error && (
                <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 light:border-rose-400 light:bg-rose-50 light:text-rose-700">
                  {error}
                </p>
              )}

              <p className="text-[11px] leading-relaxed text-zinc-500 light:text-stone-600">
                {racing
                  ? "Two-player racing uses a shared room code and a host-owned physics simulation. Your phone wheel connects over the same room relay; nothing else leaves the two devices."
                  : "Hand tracking runs locally in each browser. The opponent's camera is sent directly to you over WebRTC and relaying stays in your own room — the server only validates moves and passes connection details."}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
