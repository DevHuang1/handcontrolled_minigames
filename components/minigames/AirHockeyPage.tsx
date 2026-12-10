"use client";

import { useEffect, useRef, useState } from "react";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import AirHockeyArena from "@/components/minigames/AirHockeyArena";
import MinigameConsoleFrame, {
  HowToPlay,
  MinigameModeTile,
} from "@/components/minigames/MinigameConsoleFrame";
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
    <>
      <MinigameConsoleFrame
        eyebrow="Arcade sports · 1–2 players"
        title="Air Hockey"
        subtitle={`Move your hand left and right, push forward toward the camera to strike, and defend your goal. First to ${AIR_WIN_SCORE} wins.`}
        accent="#f472b6"
        cover="/minigames/air-hockey.svg"
        brandLabel="Air Hockey Arena"
        statusLabel="3D hand game"
        onBack={onExit}
        backLabel="All games"
      >
        <div className="mx-auto w-full max-w-4xl space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <MinigameModeTile
              meta="Solo · vs AI"
              title="Practice vs AI"
              description="Find your angles and learn when to commit to a strike."
              accent="#f472b6"
              primary
              onClick={startPractice}
            />
            <MinigameModeTile
              meta="Room code"
              title="Play online"
              description="Host-authoritative table: White simulates the puck, Black sends mallet position."
              accent="#f472b6"
              onClick={startOnline}
            />
          </div>

          <HowToPlay
            accent="#f472b6"
            steps={[
              {
                title: "Guard your half",
                body: "Keep the mallet between the puck and your goal. Mouse movement works too.",
              },
              {
                title: "Strike through the puck",
                body: "Move into the puck instead of tapping at it — your mallet speed becomes shot speed.",
              },
              {
                title: "Aim for the corners",
                body: "Bank shots off the rails, then finish with a straight strike. First to seven wins.",
              },
            ]}
          />

          <p className="font-mono text-xs text-white/40">{status}</p>
        </div>
      </MinigameConsoleFrame>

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
