"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import WandArena from "@/components/minigames/WandArena";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import {
  SPELL_COOLDOWNS_MS,
  applySpell,
  chooseWandAiSpell,
  initialWandState,
  isSpell,
  parseWandEvent,
  parseWandState,
  type Spell,
  type WandColor,
  type WandEvent,
  type WandState,
} from "@/lib/wandDuel";
import type { GameResult } from "@/lib/puzzleProgress";

type WandPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

type CooldownMap = Record<WandColor, Record<Spell, number>>;

function emptyCooldowns(): CooldownMap {
  return {
    w: { shield: 0, bolt: 0, frost: 0, lightning: 0, heal: 0, meteor: 0 },
    b: { shield: 0, bolt: 0, frost: 0, lightning: 0, heal: 0, meteor: 0 },
  };
}

export default function WandPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: WandPageProps) {
  const [mode, setMode] = useState<"menu" | "practice" | "dummy" | "online">(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [practiceMatchId, setPracticeMatchId] = useState(0);
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [duel, setDuel] = useState<WandState>(initialWandState);
  const [event, setEvent] = useState<WandEvent | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState(
    "Practice your glyphs or invite a friend to a duel.",
  );
  const stateRef = useRef(duel);
  const modeRef = useRef(mode);
  const eventIdRef = useRef(0);
  const lastCastRef = useRef<CooldownMap>(emptyCooldowns());
  useEffect(() => {
    stateRef.current = duel;
  }, [duel]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const multiplayer = useMultiplayer({
    localStream,
    onReady: handleOnlineReady,
    onRelay: handleRelay,
  });
  const {
    phase,
    roomCode,
    color,
    peerName,
    peerConnected,
    remoteStream,
    error: multiplayerError,
    createRoom,
    joinRoom,
    leaveRoom,
    sendRelay,
  } = multiplayer;

  function applyNext(next: WandState, nextEvent: WandEvent | null): void {
    stateRef.current = next;
    setDuel(next);
    if (nextEvent) setEvent(nextEvent);
  }

  function hostBroadcast(next: WandState, nextEvent: WandEvent | null): void {
    if (mode !== "online" || color !== "w") return;
    sendRelay({ t: "wand-state", state: next });
    if (nextEvent) sendRelay({ t: "wand-event", event: nextEvent });
  }

  function hostSpell(by: WandColor, spell: Spell): boolean {
    const now = Date.now();
    if (stateRef.current.winner) return false;
    const cooldown = SPELL_COOLDOWNS_MS[spell];
    if (now < lastCastRef.current[by][spell] + cooldown) {
      hostBroadcast(stateRef.current, null);
      return false;
    }
    lastCastRef.current[by][spell] = now;
    const result = applySpell(
      stateRef.current,
      by,
      spell,
      now,
      ++eventIdRef.current,
    );
    if (result.event) {
      applyNext(result.state, result.event);
      hostBroadcast(result.state, result.event);
      return true;
    }
    hostBroadcast(stateRef.current, null);
    return false;
  }

  useEffect(() => {
    if (!initialInviteCode) return;
    const frame = window.requestAnimationFrame(() => {
      setPendingInviteCode(initialInviteCode);
      setMode("online");
      setLobbyOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialInviteCode]);

  function handleOnlineReady(): void {
    setLobbyOpen(false);
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setMode("online");
    setStatus("Duel connected. Draw a glyph to cast.");
  }

  function handleRelay(
    payload: Record<string, unknown>,
    from: "w" | "b",
  ): void {
    if (payload.t === "wand-state" && from === "w") {
      const next = parseWandState(payload.state);
      if (next) applyNext(next, null);
      return;
    }
    if (payload.t === "wand-event" && from === "w") {
      const nextEvent = parseWandEvent(payload.event);
      if (nextEvent) setEvent(nextEvent);
      return;
    }
    if (modeRef.current !== "online") return;
    if (payload.t === "wand-cast" && from === "b" && color === "w") {
      if (isSpell(payload.spell)) {
        hostSpell("b", payload.spell);
      }
      return;
    }
    if (payload.t === "wand-rematch" && from === "b" && color === "w") {
      lastCastRef.current = emptyCooldowns();
      setEvent(null);
      const next = initialWandState();
      applyNext(next, null);
      hostBroadcast(next, null);
    }
  }

  // White republishes the canonical state on every change and after a
  // reconnect; the guest only renders what the host sends.
  useEffect(() => {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "wand-state", state: duel });
  }, [mode, color, peerConnected, duel, sendRelay]);

  // Practice vs AI: tactical AI duelist casts spells back while respecting
  // cooldowns, anticipating the player's burst, and varying its cadence.
  useEffect(() => {
    if (mode !== "practice") return;
    let lastAiCastAt = Date.now() - 800;
    const timer = window.setInterval(() => {
      const current = stateRef.current;
      if (current.winner) return;
      const now = Date.now();
      const castGap = 1050 + Math.random() * 450;
      if (now - lastAiCastAt < castGap) return;
      const spell = chooseWandAiSpell(
        current,
        "b",
        lastCastRef.current.b,
        now,
        { playerLastCastAt: lastCastRef.current.w },
      );
      if (!spell) return;
      lastAiCastAt = now;
      lastCastRef.current.b[spell] = now;
      const result = applySpell(
        current,
        "b",
        spell,
        now,
        ++eventIdRef.current,
      );
      if (result.event) {
        stateRef.current = result.state;
        setDuel(result.state);
        setEvent(result.event);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [mode, practiceMatchId]);

  function startPractice(): void {
    lastCastRef.current = emptyCooldowns();
    setEvent(null);
    setDuel(initialWandState());
    setPracticeMatchId((id) => id + 1);
    setMode("practice");
    setStatus("Practice vs AI — draw glyphs to defeat the AI duelist.");
  }

  function startDummy(): void {
    lastCastRef.current = emptyCooldowns();
    setEvent(null);
    setDuel(initialWandState());
    setMode("dummy");
    setStatus("Training dummy — practice your glyph shapes freely.");
  }

  function startOnline(): void {
    setLobbyOpen(true);
    setMode("online");
    setStatus("Create or join a room.");
  }

  function closeLobby(): void {
    leaveRoom();
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setLobbyOpen(false);
    setMode("menu");
    setEvent(null);
    setDuel(initialWandState());
    setStatus("Practice your glyphs or invite a friend to a duel.");
  }

  function handleCast(spell: Spell): void {
    if (mode === "practice" || mode === "dummy") {
      hostSpell("w", spell);
      return;
    }
    if (mode !== "online" || !color || duel.winner) return;
    if (color === "w") {
      hostSpell("w", spell);
    } else {
      sendRelay({ t: "wand-cast", spell });
      setStatus("Spell sent to the host…");
    }
  }

  function handleRematch(): void {
    lastCastRef.current = emptyCooldowns();
    setEvent(null);
    if (mode === "practice" || mode === "dummy") {
      setDuel(initialWandState());
      if (mode === "practice") setPracticeMatchId((id) => id + 1);
      setStatus(mode === "practice" ? "New duel vs AI." : "Practice reset.");
      return;
    }
    if (mode !== "online" || !color) return;
    if (color === "w") {
      const next = initialWandState();
      applyNext(next, null);
      hostBroadcast(next, null);
    } else {
      sendRelay({ t: "wand-rematch" });
      setStatus("Rematch requested.");
    }
  }

  function handleExit(): void {
    leaveRoom();
    setMode("menu");
    setLobbyOpen(false);
    setLocalStream(null);
    setEvent(null);
    setDuel(initialWandState());
    onExit();
  }

  const online = mode === "online";
  const solo = mode === "practice" || mode === "dummy";
  const myColor: WandColor | null = online ? color : solo ? "w" : null;
  const showArena =
    solo || (online && Boolean(color) && phase !== "idle");
  const gameResult: GameResult | null = duel.winner
    ? duel.winner === myColor
      ? "win"
      : "loss"
    : null;
  const canCast =
    !duel.winner &&
    (solo || (online && peerConnected && Boolean(color)));
  const statusMessage =
    mode === "dummy"
      ? "Training dummy — draw with your index finger or mouse."
      : mode === "practice"
        ? duel.winner
          ? duel.winner === myColor
            ? "You win the duel."
            : "AI wins the duel."
          : "Duel vs AI — draw glyphs to outcast your opponent."
        : online && !peerConnected
          ? "Waiting for your opponent…"
          : duel.winner
            ? duel.winner === myColor
              ? "You win the duel."
              : "You lost the duel."
            : "Draw a glyph to cast.";

  if (showArena && myColor) {
    return (
      <>
        <WandArena
          key={`${mode}-${myColor}`}
          state={duel}
          playerColor={myColor}
          canCast={canCast}
          event={event}
          onCast={handleCast}
          onExit={handleExit}
          onRematch={handleRematch}
          statusMessage={statusMessage}
          opponentName={
            mode === "practice"
              ? "AI"
              : mode === "dummy"
                ? "Training dummy"
                : peerName ?? "Opponent"
          }
          online={
            online
              ? {
                  roomCode,
                  color: myColor,
                  peerName,
                  connected: peerConnected,
                  remoteStream,
                  gameResult,
                  onLeave: handleExit,
                  onRematch: handleRematch,
                  onStream: setLocalStream,
                }
              : undefined
          }
        />
        <MultiplayerLobby
          open={lobbyOpen}
          initialCode={pendingInviteCode}
          gameId="wand"
          phase={phase}
          roomCode={roomCode}
          color={color}
          peerName={peerName}
          error={multiplayerError}
          defaultName={defaultName}
          onCreate={createRoom}
          onJoin={joinRoom}
          onLeave={closeLobby}
          onClose={closeLobby}
        />
      </>
    );
  }

  return (
    <div className="min-h-full sentio-bg px-4 py-8 text-zinc-100 sm:px-8 light:text-foreground">
      <div className="mx-auto max-w-2xl">
        <Button variant="outline" size="sm" onClick={onExit}>
          ← All Games
        </Button>
        <Card className="sentio-card mt-4 rounded-2xl border-zinc-700/50 light:border-stone-300">
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="font-mono text-2xl font-bold text-amber-400 light:text-amber-800">
                  🪄 Wand Duel
                </h1>
                <p className="mt-1 text-sm text-zinc-300 light:text-stone-700">
                  Draw 6 arcane glyphs in the air with your index finger:
                  Circle (Shield), Triangle (Fire Bolt), Square (Frost Nova),
                  Zigzag (Lightning), Figure-8 (Arcane Heal), or Spiral
                  (Meteor). Mouse drawing works too.
                </p>
              </div>
              <Badge variant="accent" className="font-mono text-[10px]">
                3D hand duel
              </Badge>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <Button variant="accent" onClick={startPractice}>
                Practice vs AI
              </Button>
              <Button variant="outline" onClick={startDummy}>
                Training dummy
              </Button>
              <Button variant="outline" onClick={startOnline}>
                Play online
              </Button>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-zinc-400 light:text-stone-600">
              Online duels are host-authoritative: White owns health, shields
              and cooldowns; Black sends recognized spells for confirmation.
              The same room codes, reconnect, face cameras and emotes are used
              as the chess arena.
            </p>
          </CardContent>
        </Card>
        <p className="mt-3 font-mono text-xs text-zinc-400 light:text-stone-600">
          {status}
        </p>
      </div>

      <MultiplayerLobby
        open={lobbyOpen}
        initialCode={pendingInviteCode}
        gameId="wand"
        phase={phase}
        roomCode={roomCode}
        color={color}
        peerName={peerName}
        error={multiplayerError}
        defaultName={defaultName}
        onCreate={createRoom}
        onJoin={joinRoom}
        onLeave={closeLobby}
        onClose={closeLobby}
      />
    </div>
  );
}
