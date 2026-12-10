"use client";

import { useEffect, useRef, useState } from "react";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import PingPongArena from "@/components/minigames/PingPongArena";
import MinigameConsoleFrame, {
  HowToPlay,
  MinigameModeTile,
} from "@/components/minigames/MinigameConsoleFrame";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import {
  PONG_PADDLE_MAX_X,
  PONG_WIN_SCORE,
  initialPongScores,
  matchWinner,
  parsePongSnapshot,
  type PongColor,
  type PongScores,
  type PongSnapshot,
} from "@/lib/pingPong";
import type { GameResult } from "@/lib/puzzleProgress";

type PingPongPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

type Mode = "menu" | "practice" | "online";

export default function PingPongPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: PingPongPageProps) {
  const [mode, setMode] = useState<Mode>(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [scores, setScores] = useState<PongScores>(initialPongScores);
  const [server, setServer] = useState<PongColor>("w");
  const [winner, setWinner] = useState<PongColor | null>(null);
  const [rallyKey, setRallyKey] = useState(0);
  const [snapshot, setSnapshot] = useState<PongSnapshot | null>(null);
  const [remotePaddle, setRemotePaddle] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState(
    "Practice your returns or invite a friend to a match.",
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
    setScores(initialPongScores());
    setServer("w");
    setWinner(null);
    setRallyKey((value) => value + 1);
    setStatus("Match connected. Move your paddle with your hand.");
  }

  function handleRelay(
    payload: Record<string, unknown>,
    from: "w" | "b",
  ): void {
    if (payload.t === "pong-snapshot" && from === "w") {
      const snapshot = parsePongSnapshot(payload.snapshot);
      if (!snapshot) return;
      setSnapshot(snapshot);
      setScores(snapshot.scores);
      setServer(snapshot.server);
      setWinner(snapshot.winner);
      setRallyKey(snapshot.rallyKey);
      return;
    }
    if (modeRef.current !== "online") return;
    if (payload.t === "pong-paddle" && from === "b" && color === "w") {
      if (typeof payload.x === "number" && Number.isFinite(payload.x)) {
        setRemotePaddle(
          Math.max(-PONG_PADDLE_MAX_X, Math.min(PONG_PADDLE_MAX_X, payload.x)),
        );
      }
      return;
    }
    if (payload.t === "pong-rematch" && from === "b" && color === "w") {
      resetMatch();
    }
  }

  function handlePoint(winnerColor: PongColor): void {
    if (mode !== "practice" && (mode !== "online" || color !== "w")) return;
    if (winner) return;
    const next = {
      ...scores,
      [winnerColor]: scores[winnerColor] + 1,
    };
    setScores(next);
    const match = matchWinner(next);
    if (match) {
      setWinner(match);
      setStatus(`${match === "w" ? "White" : "Black"} wins the match.`);
      return;
    }
    setServer(winnerColor);
    setRallyKey((value) => value + 1);
    setStatus(`${winnerColor === "w" ? "White" : "Black"} serves.`);
  }

  function handleSnapshot(next: PongSnapshot): void {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "pong-snapshot", snapshot: next });
  }

  function handleLocalPaddle(x: number): void {
    if (mode !== "online" || color !== "b") return;
    sendRelay({ t: "pong-paddle", x });
  }

  function resetMatch(): void {
    setScores(initialPongScores());
    setServer("w");
    setWinner(null);
    setSnapshot(null);
    setRallyKey((value) => value + 1);
    setRemotePaddle(0);
    setStatus("New match. First to 7.");
  }

  function startPractice(): void {
    setMode("practice");
    resetMatch();
    setStatus("Practice: the AI paddle returns the ball.");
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
    setStatus("Practice your returns or invite a friend to a match.");
  }

  function handleRematch(): void {
    if (mode === "online" && color === "b") {
      sendRelay({ t: "pong-rematch" });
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
  const myColor: PongColor | null =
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
          : "Move your hand left/right to return the ball.";

  if (showArena && myColor) {
    return (
      <>
        <PingPongArena
          key={`${mode}-${myColor}`}
          role={role}
          playerColor={myColor}
          scores={scores}
          server={server}
          winner={winner}
          rallyKey={rallyKey}
          remotePaddle={remotePaddle}
          snapshot={snapshot}
          onPoint={handlePoint}
          onLocalPaddle={handleLocalPaddle}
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
          gameId="pong"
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
        title="Ping Pong"
        subtitle={`Move your hand left and right to cover the table, push forward for extra speed, and reach ${PONG_WIN_SCORE} points to win.`}
        accent="#22d3ee"
        cover="/minigames/ping-pong.svg"
        brandLabel="Ping Pong Arena"
        statusLabel="3D hand game"
        onBack={onExit}
        backLabel="All games"
      >
        <div className="mx-auto w-full max-w-4xl space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <MinigameModeTile
              meta="Solo · vs AI"
              title="Practice vs AI"
              description="Warm up your returns and learn the spin curve timing."
              accent="#22d3ee"
              primary
              onClick={startPractice}
            />
            <MinigameModeTile
              meta="Room code"
              title="Play online"
              description="Host-authoritative rally: White serves and simulates the ball, Black sends paddle movement."
              accent="#22d3ee"
              onClick={startOnline}
            />
          </div>

          <HowToPlay
            accent="#22d3ee"
            steps={[
              {
                title: "Move to cover the table",
                body: "Slide your hand (or mouse) left and right to get the paddle under the ball.",
              },
              {
                title: "Swipe fast for spin",
                body: "A fast sideways swipe curves the return. Short touches keep it flat and safe.",
              },
              {
                title: "Push forward to smash",
                body: "Push toward the table — or click / press Space — for a Power Smash. First to seven wins.",
              },
            ]}
          />

          <p className="font-mono text-xs text-white/40">{status}</p>
        </div>
      </MinigameConsoleFrame>

      <MultiplayerLobby
        open={lobbyOpen}
        initialCode={pendingInviteCode}
        gameId="pong"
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
