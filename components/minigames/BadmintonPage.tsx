"use client";

import { useEffect, useRef, useState } from "react";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import BadmintonArena from "@/components/minigames/BadmintonArena";
import MinigameConsoleFrame, {
  HowToPlay,
  MinigameModeTile,
} from "@/components/minigames/MinigameConsoleFrame";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import {
  BAD_RACKET_MAX_X,
  BAD_RACKET_MAX_Y,
  BAD_RACKET_MIN_Y,
  BAD_WIN_SCORE,
  badMatchWinner,
  badOpponent,
  initialBadScores,
  parseBadSnapshot,
  type BadColor,
  type BadRacket,
  type BadScores,
  type BadSnapshot,
} from "@/lib/badminton";
import type { GameResult } from "@/lib/puzzleProgress";

type BadmintonPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

type Mode = "menu" | "practice" | "online";

export default function BadmintonPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: BadmintonPageProps) {
  const [mode, setMode] = useState<Mode>(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [scores, setScores] = useState<BadScores>(initialBadScores);
  const [server, setServer] = useState<BadColor>("w");
  const [winner, setWinner] = useState<BadColor | null>(null);
  const [rallyKey, setRallyKey] = useState(0);
  const [snapshot, setSnapshot] = useState<BadSnapshot | null>(null);
  const [remoteRacket, setRemoteRacket] = useState<BadRacket>({ x: 0, y: 1.5 });
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState(
    "Practice your lift or invite a friend to a match.",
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
    setScores(initialBadScores());
    setServer("w");
    setWinner(null);
    setRallyKey((value) => value + 1);
    setStatus("Match connected. Move your racket with your hand.");
  }

  function handleRelay(
    payload: Record<string, unknown>,
    from: "w" | "b",
  ): void {
    if (payload.t === "bd-state" && from === "w") {
      const snapshot = parseBadSnapshot(payload.snapshot);
      if (!snapshot) return;
      setSnapshot(snapshot);
      setScores(snapshot.scores);
      setServer(snapshot.server);
      setWinner(snapshot.winner);
      setRallyKey(snapshot.rallyKey);
      return;
    }
    if (modeRef.current !== "online") return;
    if (payload.t === "bd-racket" && from === "b" && color === "w") {
      const x = payload.x;
      const y = payload.y;
      if (
        typeof x === "number" &&
        Number.isFinite(x) &&
        typeof y === "number" &&
        Number.isFinite(y)
      ) {
        setRemoteRacket({
          x: Math.max(-BAD_RACKET_MAX_X, Math.min(BAD_RACKET_MAX_X, x)),
          y: Math.max(BAD_RACKET_MIN_Y, Math.min(BAD_RACKET_MAX_Y, y)),
        });
      }
      return;
    }
    if (payload.t === "bd-rematch" && from === "b" && color === "w") {
      resetMatch();
    }
  }

  function handlePoint(winnerColor: BadColor): void {
    if (mode !== "practice" && (mode !== "online" || color !== "w")) return;
    if (winner) return;
    const next = {
      ...scores,
      [winnerColor]: scores[winnerColor] + 1,
    };
    setScores(next);
    const match = badMatchWinner(next);
    if (match) {
      setWinner(match);
      setStatus(`${match === "w" ? "White" : "Black"} wins the match.`);
      return;
    }
    const conceder = badOpponent(winnerColor);
    setServer(conceder);
    setRallyKey((value) => value + 1);
    setStatus(`${conceder === "w" ? "White" : "Black"} serves.`);
  }

  function handleSnapshot(next: BadSnapshot): void {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "bd-state", snapshot: next });
  }

  function handleLocalRacket(racket: BadRacket): void {
    if (mode !== "online" || color !== "b") return;
    sendRelay({ t: "bd-racket", x: racket.x, y: racket.y });
  }

  function resetMatch(): void {
    setScores(initialBadScores());
    setServer("w");
    setWinner(null);
    setSnapshot(null);
    setRallyKey((value) => value + 1);
    setRemoteRacket({ x: 0, y: 1.5 });
    setStatus("New match. First to 7.");
  }

  function startPractice(): void {
    setMode("practice");
    resetMatch();
    setStatus("Practice: the AI covers the far court.");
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
    setStatus("Practice your lift or invite a friend to a match.");
  }

  function handleRematch(): void {
    if (mode === "online" && color === "b") {
      sendRelay({ t: "bd-rematch" });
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
  const myColor: BadColor | null =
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
          : "Meet the shuttle with your racket and send it over the net.";

  if (showArena && myColor) {
    return (
      <>
        <BadmintonArena
          key={`${mode}-${myColor}`}
          role={role}
          playerColor={myColor}
          scores={scores}
          server={server}
          winner={winner}
          rallyKey={rallyKey}
          remoteRacket={remoteRacket}
          snapshot={snapshot}
          onPoint={handlePoint}
          onLocalRacket={handleLocalRacket}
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
          gameId="badminton"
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
        title="Badminton"
        subtitle={`Move your hand in X and height to meet the shuttle, push forward to smash, and clear the net. First to ${BAD_WIN_SCORE} wins.`}
        accent="#5eead4"
        cover="/minigames/badminton.svg"
        brandLabel="Badminton Arena"
        statusLabel="3D hand game"
        onBack={onExit}
        backLabel="All games"
      >
        <div className="mx-auto w-full max-w-4xl space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <MinigameModeTile
              meta="Solo · vs AI"
              title="Practice vs AI"
              description="Learn the lift-and-clear rhythm against the practice opponent."
              accent="#5eead4"
              primary
              onClick={startPractice}
            />
            <MinigameModeTile
              meta="Room code"
              title="Play online"
              description="Host-authoritative rally: White simulates the shuttle, Black sends racket X/Y."
              accent="#5eead4"
              onClick={startOnline}
            />
          </div>

          <HowToPlay
            accent="#5eead4"
            steps={[
              {
                title: "Meet the shuttle early",
                body: "Move in X and height to get under the shuttle before it drops.",
              },
              {
                title: "Push forward to smash",
                body: "Push toward the net — or click / press Space — for a smash. Right-click / Shift plays a drop shot.",
              },
              {
                title: "Clear the net, land it in",
                body: "Gravity and drag make every lift matter. Land it in the far court to score. First to seven wins.",
              },
            ]}
          />

          <p className="font-mono text-xs text-white/40">{status}</p>
        </div>
      </MinigameConsoleFrame>

      <MultiplayerLobby
        open={lobbyOpen}
        initialCode={pendingInviteCode}
        gameId="badminton"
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
