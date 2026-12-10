"use client";

import { useEffect, useRef, useState } from "react";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import CheckersArena from "@/components/minigames/CheckersArena";
import MinigameConsoleFrame, {
  HowToPlay,
  MinigameModeTile,
} from "@/components/minigames/MinigameConsoleFrame";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import {
  applyMove,
  chooseCheckersAiMove,
  getLegalMoves,
  initialCheckersState,
  parseCheckersState,
  serializeCheckersState,
  type CheckersColor,
  type CheckersMove,
  type CheckersState,
  type CheckersSquare,
} from "@/lib/checkers";
import type { GameResult } from "@/lib/puzzleProgress";

type CheckersPageProps = {
  onExit: () => void;
  initialInviteCode?: string | null;
  onInviteCodeConsumed?: () => void;
};

function squareFrom(raw: unknown): CheckersSquare | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.r !== "number" ||
    typeof value.c !== "number" ||
    !Number.isInteger(value.r) ||
    !Number.isInteger(value.c)
  ) {
    return null;
  }
  if (value.r < 0 || value.r > 7 || value.c < 0 || value.c > 7) return null;
  return { r: value.r, c: value.c };
}

function findGuestMove(
  state: CheckersState,
  raw: unknown,
): CheckersMove | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const from = squareFrom(value.from);
  const to = squareFrom(value.to);
  if (!from || !to) return null;
  const path = Array.isArray(value.path)
    ? value.path.map(squareFrom).filter((square): square is CheckersSquare => Boolean(square))
    : null;
  const candidates = getLegalMoves(state).filter(
    (move) =>
      move.from.r === from.r &&
      move.from.c === from.c &&
      move.to.r === to.r &&
      move.to.c === to.c,
  );
  if (candidates.length === 0) return null;
  if (path && path.length > 0) {
    const pathKey = path.map((square) => `${square.r},${square.c}`).join("|");
    const match = candidates.find(
      (move) =>
        move.path.map((square) => `${square.r},${square.c}`).join("|") ===
        pathKey,
    );
    if (match) return match;
  }
  return candidates.reduce((best, move) =>
    move.captures.length > best.captures.length ? move : best,
  );
}

export default function CheckersPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: CheckersPageProps) {
  const [mode, setMode] = useState<"menu" | "practice" | "local" | "online">(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [lobbyOpen, setLobbyOpen] = useState(Boolean(initialInviteCode));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    initialInviteCode,
  );
  const [defaultName] = useState(() => storedMultiplayerName());
  const [checkers, setCheckers] = useState<CheckersState>(
    initialCheckersState,
  );
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(
    "Challenge the AI, play pass-and-play locally, or invite a friend online.",
  );

  const modeRef = useRef(mode);
  const checkersRef = useRef(checkers);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    checkersRef.current = checkers;
  }, [checkers]);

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
    setPending(color === "b");
    setStatus("Room connected. White owns the board state.");
  }

  function handleRelay(
    payload: Record<string, unknown>,
    from: "w" | "b",
  ): void {
    // Accept the canonical state even if the React mode/effect has not
    // caught up with the socket handshake yet; dropping it would leave the
    // guest on the default board until the next host move.
    if (payload.t === "state" && from === "w") {
      const next = parseCheckersState(payload.state);
      if (next) {
        setCheckers(next);
        setPending(false);
      }
      return;
    }

    if (modeRef.current !== "online") return;

    if (payload.t === "move" && from === "b" && color === "w") {
      const move = findGuestMove(checkersRef.current, payload.move);
      if (move) {
        setCheckers(applyMove(checkersRef.current, move));
      } else {
        sendRelay({
          t: "state",
          state: serializeCheckersState(checkersRef.current),
        });
      }
      return;
    }

    if (payload.t === "rematch" && from === "b" && color === "w") {
      setCheckers(initialCheckersState());
      setPending(false);
    }
  }

  // White is the host: broadcast the canonical board on every change and when
  // a peer connects or reconnects.
  useEffect(() => {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({
      t: "state",
      state: serializeCheckersState(checkers),
    });
  }, [mode, color, peerConnected, checkers, sendRelay]);

  // Practice vs AI: Black responds automatically using alpha-beta search.
  useEffect(() => {
    if (mode !== "practice" || checkers.winner || checkers.turn !== "b") return;
    const timer = window.setTimeout(() => {
      const move = chooseCheckersAiMove(checkersRef.current, 6);
      if (move) {
        setCheckers((previous) => applyMove(previous, move));
      }
    }, 380);
    return () => window.clearTimeout(timer);
  }, [mode, checkers]);

  function startPractice(): void {
    setCheckers(initialCheckersState());
    setPending(false);
    setStatus("Practice vs AI. You play White.");
    setMode("practice");
  }

  function startLocal(): void {
    setCheckers(initialCheckersState());
    setPending(false);
    setStatus("Local pass-and-play. Turn the screen between players.");
    setMode("local");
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
    setStatus("Challenge the AI, play pass-and-play locally, or invite a friend online.");
  }

  function handleMove(move: CheckersMove): void {
    if (mode === "practice") {
      if (checkers.winner || checkers.turn !== "w") return;
      setCheckers((previous) => applyMove(previous, move));
      return;
    }
    if (mode === "local") {
      setCheckers((previous) => applyMove(previous, move));
      return;
    }
    if (mode !== "online" || !color || checkers.winner) return;
    if (color === "w") {
      setCheckers((previous) => applyMove(previous, move));
    } else {
      setPending(true);
      setStatus("Move sent to White. Waiting for confirmation…");
      sendRelay({
        t: "move",
        move: { from: move.from, to: move.to, path: move.path },
      });
    }
  }

  function handleRematch(): void {
    setPending(false);
    if (mode === "local" || mode === "practice") {
      setCheckers(initialCheckersState());
      setStatus(mode === "practice" ? "New game vs AI." : "New local game.");
      return;
    }
    if (mode !== "online" || !color) return;
    if (color === "w") {
      setCheckers(initialCheckersState());
      setStatus("Rematch started.");
    } else {
      sendRelay({ t: "rematch" });
      setStatus("Rematch requested.");
    }
  }

  function handleExit(): void {
    leaveRoom();
    setMode("menu");
    setLobbyOpen(false);
    setPending(false);
    setLocalStream(null);
    setCheckers(initialCheckersState());
    onExit();
  }

  const online = mode === "online";
  const myColor: CheckersColor | null =
    mode === "practice" ? "w" : online ? color : null;
  const showArena =
    mode === "local" ||
    mode === "practice" ||
    (online && Boolean(color) && phase !== "idle");
  const canMove =
    !checkers.winner &&
    (mode === "local" ||
      (mode === "practice" && checkers.turn === "w") ||
      (online &&
        Boolean(myColor) &&
        peerConnected &&
        !pending &&
        checkers.turn === myColor));

  const gameResult: GameResult | null = checkers.winner
    ? checkers.winner === "draw"
      ? "draw"
      : checkers.winner === myColor
        ? "win"
        : "loss"
    : null;

  const turnLabel = checkers.winner
    ? checkers.winner === "draw"
      ? "Draw"
      : `${checkers.winner === "w" ? "White" : "Black"} wins`
    : checkers.turn === "w"
      ? "White to move"
      : "Black to move";

  const liveStatus =
    online && !peerConnected
      ? "Waiting for your opponent…"
      : online && pending
        ? "Waiting for White to confirm…"
        : checkers.winner
          ? turnLabel
          : mode === "local"
            ? turnLabel
            : mode === "practice"
              ? checkers.turn === "w"
                ? "Your move."
                : "AI is thinking…"
              : checkers.turn === myColor
                ? "Your move."
                : "Opponent's move.";

  if (showArena) {
    return (
      <>
        <CheckersArena
          key={`${mode}-${myColor ?? "both"}`}
          state={checkers}
          playerColor={mode === "local" ? "both" : myColor ?? "w"}
          canMove={canMove}
          onMove={handleMove}
          onExit={handleExit}
          onRematch={handleRematch}
          statusMessage={liveStatus}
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
          gameId="checkers"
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
        eyebrow="Classic strategy · 2 players"
        title="Checkers"
        subtitle="Grab with a fist, drop with an open palm. Captures are mandatory, chains are forced, and kings can move backwards."
        accent="#34d399"
        cover="/minigames/checkers.svg"
        brandLabel="Checkers Arena"
        statusLabel="3D hand game"
        onBack={onExit}
        backLabel="All games"
      >
        <div className="mx-auto w-full max-w-4xl space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <MinigameModeTile
              meta="Solo · vs AI"
              title="Practice vs AI"
              description="Play the alpha-beta Checkers AI and learn the capture chains."
              accent="#34d399"
              primary
              onClick={startPractice}
            />
            <MinigameModeTile
              meta="Pass & play"
              title="Play local"
              description="Two players, one screen. Take turns on the same 3D board."
              accent="#34d399"
              onClick={startLocal}
            />
            <MinigameModeTile
              meta="Room code"
              title="Play online"
              description="White hosts the authoritative board; Black sends moves for confirmation."
              accent="#34d399"
              onClick={startOnline}
            />
          </div>

          <HowToPlay
            accent="#34d399"
            steps={[
              {
                title: "Aim with an open palm",
                body: "Hover your hand over a piece to highlight it. Clicking works too.",
              },
              {
                title: "Close a fist to grab",
                body: "Fist to pick the piece up, then move over a highlighted square.",
              },
              {
                title: "Open palm to drop",
                body: "Release to make the move. Mandatory captures and multi-jumps are enforced.",
              },
            ]}
          />

          <p className="font-mono text-xs text-white/40">{status}</p>
        </div>
      </MinigameConsoleFrame>

      <MultiplayerLobby
        open={lobbyOpen}
        initialCode={pendingInviteCode}
        gameId="checkers"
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
