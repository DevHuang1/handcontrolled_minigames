"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import AirHockeyArena from "@/components/minigames/AirHockeyArena";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import {
  AIR_MALLET_MAX_X,
  AIR_MALLET_MAX_Z,
  AIR_MALLET_MIN_Z,
  AIR_WIN_SCORE,
  airMatchWinner,
  airOpponent,
  initialAirScores,
  parseAirSnapshot,
  type AirColor,
  type AirMallet,
  type AirScores,
  type AirSnapshot,
} from "@/lib/airHockey";
import type { GameResult } from "@/lib/puzzleProgress";

type AirHockeyPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

type Mode = "menu" | "practice" | "online";

export default function AirHockeyPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: AirHockeyPageProps) {
  const [mode, setMode] = useState<Mode>(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [scores, setScores] = useState<AirScores>(initialAirScores);
  const [server, setServer] = useState<AirColor>("w");
  const [winner, setWinner] = useState<AirColor | null>(null);
  const [rallyKey, setRallyKey] = useState(0);
  const [snapshot, setSnapshot] = useState<AirSnapshot | null>(null);
  const [remoteMallet, setRemoteMallet] = useState<AirMallet>({ x: 0, z: -1.4 });
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState(
    "Practice your angles or invite a friend to a match.",
  );
  const modeRef = useRef(mode);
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
    setSnapshot(null);
    setScores(initialAirScores());
    setServer("w");
    setWinner(null);
    setRallyKey((value) => value + 1);
    setStatus("Match connected. Move your mallet with your hand.");
  }

  function handleRelay(
    payload: Record<string, unknown>,
    from: "w" | "b",
  ): void {
    if (payload.t === "air-state" && from === "w") {
      const snapshot = parseAirSnapshot(payload.snapshot);
      if (!snapshot) return;
      setSnapshot(snapshot);
      setScores(snapshot.scores);
      setServer(snapshot.server);
      setWinner(snapshot.winner);
      setRallyKey(snapshot.rallyKey);
      return;
    }
    if (modeRef.current !== "online") return;
    if (payload.t === "air-mallet" && from === "b" && color === "w") {
      const x = payload.x;
      const z = payload.z;
      if (
        typeof x === "number" &&
        Number.isFinite(x) &&
        typeof z === "number" &&
        Number.isFinite(z)
      ) {
        setRemoteMallet({
          x: Math.max(-AIR_MALLET_MAX_X, Math.min(AIR_MALLET_MAX_X, x)),
          z: Math.max(-AIR_MALLET_MAX_Z, Math.min(-AIR_MALLET_MIN_Z, z)),
        });
      }
      return;
    }
    if (payload.t === "air-rematch" && from === "b" && color === "w") {
      resetMatch();
    }
  }

  function handlePoint(winnerColor: AirColor): void {
    if (mode !== "practice" && (mode !== "online" || color !== "w")) return;
    if (winner) return;
    const next = {
      ...scores,
      [winnerColor]: scores[winnerColor] + 1,
    };
    setScores(next);
    const match = airMatchWinner(next);
    if (match) {
      setWinner(match);
      setStatus(`${match === "w" ? "White" : "Black"} wins the match.`);
      return;
    }
    const conceder = airOpponent(winnerColor);
    setServer(conceder);
    setRallyKey((value) => value + 1);
    setStatus(`${conceder === "w" ? "White" : "Black"} serves.`);
  }

  function handleSnapshot(next: AirSnapshot): void {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "air-state", snapshot: next });
  }

  function handleLocalMallet(mallet: AirMallet): void {
    if (mode !== "online" || color !== "b") return;
    sendRelay({ t: "air-mallet", x: mallet.x, z: mallet.z });
  }

  function resetMatch(): void {
    setScores(initialAirScores());
    setServer("w");
    setWinner(null);
    setSnapshot(null);
    setRallyKey((value) => value + 1);
    setRemoteMallet({ x: 0, z: -1.4 });
    setStatus("New match. First to 7.");
  }

  function startPractice(): void {
    setMode("practice");
    resetMatch();
    setStatus("Practice: the AI defends the far goal.");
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
    resetMatch();
    setStatus("Practice your angles or invite a friend to a match.");
  }

  function handleRematch(): void {
    if (mode === "online" && color === "b") {
      sendRelay({ t: "air-rematch" });
      setStatus("Rematch requested.");
      return;
    }
    resetMatch();
  }

  function handleExit(): void {
    leaveRoom();
    setMode("menu");
    setLobbyOpen(false);
    setLocalStream(null);
    resetMatch();
    onExit();
  }

  const online = mode === "online";
  const myColor: AirColor | null =
    mode === "practice" ? "w" : online ? color : null;
  const showArena =
    mode === "practice" || (online && Boolean(color) && phase !== "idle");
  const role: "host" | "guest" | "practice" =
    mode === "practice" ? "practice" : online && color === "b" ? "guest" : "host";
  const gameResult: GameResult | null = winner
    ? winner === myColor
      ? "win"
      : "loss"
    : null;
  const statusMessage =
    mode === "practice"
      ? "Practice match — first to 7."
      : online && !peerConnected
        ? "Waiting for your opponent…"
        : winner
          ? `${winner === myColor ? "You" : "Opponent"} won the match.`
          : "Move your hand across your half to strike the puck.";

  if (showArena && myColor) {
    return (
      <>
        <AirHockeyArena
          key={`${mode}-${myColor}`}
          role={role}
          playerColor={myColor}
          scores={scores}
          server={server}
          winner={winner}
          rallyKey={rallyKey}
          remoteMallet={remoteMallet}
          snapshot={snapshot}
          onPoint={handlePoint}
          onLocalMallet={handleLocalMallet}
          onSnapshot={handleSnapshot}
          onExit={handleExit}
          onRematch={handleRematch}
          statusMessage={statusMessage}
          opponentName={mode === "practice" ? "AI" : peerName ?? "Opponent"}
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
          gameId="airHockey"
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
                  🥅 Air Hockey
                </h1>
                <p className="mt-1 text-sm text-zinc-300 light:text-stone-700">
                  Move your hand left/right and push forward toward the camera
                  to strike the puck into the far goal. First to {AIR_WIN_SCORE}{" "}
                  wins.
                </p>
              </div>
              <Badge variant="accent" className="font-mono text-[10px]">
                3D hand game
              </Badge>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <Button variant="accent" onClick={startPractice}>
                Practice vs AI
              </Button>
              <Button variant="outline" onClick={startOnline}>
                Play online
              </Button>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-zinc-400 light:text-stone-600">
              Online matches are host-authoritative: White simulates the puck
              and goals; Black sends mallet position and renders interpolated
              snapshots. Rooms, reconnect and face cameras are shared with the
              other arenas.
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
        gameId="airHockey"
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
