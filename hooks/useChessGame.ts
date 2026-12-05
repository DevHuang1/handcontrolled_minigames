"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, Square } from "chess.js";
import {
  playMoveSound,
  playCaptureSound,
  playCheckSound,
  playCastleSound,
  playPromotionSound,
} from "@/lib/audio";
import { buildMinimaxTrace, evaluateMaterial } from "@/lib/minimax";
import { buildMctsTrace } from "@/lib/mcts";
import { FUSION_WEIGHTS, type GameSignals } from "@/lib/emotionFusion";
import { EMOTION_PROFILES, type EmotionLabel } from "@/lib/engineProfiles";
import { lookupOpening } from "@/lib/openings";
import { queueUnanalyzedGame } from "@/lib/gameAnalysis";
import { judgeMoveReward, type MoveReward } from "@/lib/moveRewards";
import { COACH_AUTO_ENCOURAGEMENT, generateRemark } from "@/lib/remarks";
import type {
  ChatMessage,
  EngineDiagnostics,
  EngineProfile,
  GameOutcome,
  LiveAiMode,
} from "@/lib/gameTypes";
import type { ReplayGame, ReplayMove } from "@/components/Simulation3D";
import type { MoveAlgorithm, MoveProvenance, ProvenancedMove } from "@/lib/provenance";
import { playerMoveProvenance, unknownMoveProvenance } from "@/lib/provenance";

const BOT_MOVE_API_URL = "/api/bot-move";
const GAME_STATE_STORAGE_KEY = "sentio-game-state-v1";

type SavedGameState = {
  version: 1;
  startFen: string;
  fen: string;
  moves: ProvenancedMove[];
  outcome: GameOutcome;
  statusMessage: string;
  botRemark: string;
  lastBotMove: { uci: string; san: string; fen: string } | null;
  savedAt: number;
};

/** Load and validate a persisted board session. Corrupt data is ignored. */
function loadSavedGameState(): SavedGameState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(GAME_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedGameState>;
    if (
      parsed.version !== 1 ||
      typeof parsed.fen !== "string" ||
      !Array.isArray(parsed.moves)
    ) {
      return null;
    }
    new Chess(parsed.fen); // throws on invalid FEN
    return {
      version: 1,
      startFen:
        typeof parsed.startFen === "string"
          ? parsed.startFen
          : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      fen: parsed.fen,
      moves: parsed.moves as ProvenancedMove[],
      outcome: (parsed.outcome as GameOutcome) ?? "active",
      statusMessage:
        typeof parsed.statusMessage === "string"
          ? parsed.statusMessage
          : "Game restored.",
      botRemark:
        typeof parsed.botRemark === "string" ? parsed.botRemark : "",
      lastBotMove: parsed.lastBotMove ?? null,
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function serializeReplayMoves(moves: ProvenancedMove[]): ReplayMove[] {
  return moves.map((move) => ({
    from: move.from,
    to: move.to,
    san: move.san,
    color: move.color,
    flags: move.flags,
    promotion: move.promotion,
    provenance: move.provenance,
  }));
}

/** Build a ProvenancedMove from an applied chess.js Move, tagging it with provenance. */
function toProvenancedMove(
  move: { from: string; to: string; san: string; color: "w" | "b"; flags: string; promotion?: string; captured?: string },
  fen: string,
  provenance: MoveProvenance,
): ProvenancedMove {
  return {
    from: move.from,
    to: move.to,
    san: move.san,
    uci: `${move.from}${move.to}${move.promotion ?? ""}`,
    color: move.color,
    flags: move.flags,
    promotion: move.promotion,
    captured: move.captured,
    moveNumber: 0,
    fen,
    provenance,
  };
}

/** Recompute each move's display move number from its position in history. */
function computeMoveNumbers(history: ProvenancedMove[]): ProvenancedMove[] {
  let count = 0;
  return history.map((move) => {
    count += 1;
    return {
      ...move,
      moveNumber: move.color === "w" ? Math.floor((count + 1) / 2) : Math.floor(count / 2),
    };
  });
}

/** Same board position, side to move, castling rights, and en-passant target. */
function sameBoardPosition(a: string, b: string): boolean {
  return a.split(" ").slice(0, 4).join(" ") === b.split(" ").slice(0, 4).join(" ");
}

export function useChessGame(
  emotion: EmotionLabel,
  emotionMode: "auto" | "manual",
  workspaceTab: "games" | "learning",
  activeTab: string,
  setWorkspaceTab: (tab: "games" | "learning") => void,
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>,
  getGameSignals: () => Partial<GameSignals>,
  clearExternalTelemetry: () => void,
  onMoveReward?: (reward: MoveReward) => void,
) {
  const chessRef = useRef(new Chess());
  const lastMoveTimestampRef = useRef<number>(0);
  const lastCoachAutoMessageRef = useRef(0);
  const gameIdRef = useRef(0);
  const gameStartFenRef = useRef(new Chess().fen());
  const botRequestControllerRef = useRef<AbortController | null>(null);

  const [gamePosition, setGamePosition] = useState(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  );
  const [moveHistory, setMoveHistory] = useState<ProvenancedMove[]>([]);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legalMoveTargets, setLegalMoveTargets] = useState<
    { square: string; isCapture: boolean }[]
  >([]);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [backendEngineProfile, setBackendEngineProfile] =
    useState<EngineProfile | null>(null);
  const [gameOutcome, setGameOutcome] = useState<GameOutcome>("active");
  const [statusMessage, setStatusMessage] = useState("Sentio online.");
  const [hintMove, setHintMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [isHintLoading, setIsHintLoading] = useState(false);
  const [evaluation, setEvaluation] = useState<number | null>(null);
  const lastHintAtRef = useRef(0);
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [lastBotMove, setLastBotMove] = useState<{
    uci: string;
    san: string;
    fen: string;
  } | null>(null);
  const [liveAiMode, setLiveAiMode] = useState<LiveAiMode>("off");
  const [liveAiDepth, setLiveAiDepth] = useState(3);
  const [liveAiAnimating, setLiveAiAnimating] = useState(false);
  const liveAiTurnInFlightRef = useRef(false);
  const [botRemark, setBotRemark] = useState("");
  const [gameHydrated, setGameHydrated] = useState(false);
  const [restoredGameOutcome, setRestoredGameOutcome] =
    useState<GameOutcome | null>(null);
  const restoredBotTurnRef = useRef(false);
  const replayLiveSnapshotRef = useRef<{
    startFen: string;
    fen: string;
    moves: ProvenancedMove[];
    outcome: GameOutcome;
    statusMessage: string;
    botRemark: string;
    lastBotMove: { uci: string; san: string; fen: string } | null;
  } | null>(null);
  const replayWasActiveRef = useRef(false);

  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const aiHandRef = useRef<HTMLDivElement | null>(null);
  const aiHandRafRef = useRef<number | null>(null);

  const botMoveAtRef = useRef(0);
  const playerSetbacksRef = useRef<number[]>([]);
  const lastEvalLossRef = useRef<{ loss: number; at: number } | null>(null);
  const lastPlayerEvalRef = useRef<number | null>(null);
  const SETBACK_WINDOW_MS = 90_000;
  const EVAL_LOSS_FRESH_MS = 30_000;

  const engineProfile = backendEngineProfile ?? {
    emotion,
    ...EMOTION_PROFILES[emotion],
  };

  // Restore the last board session after mount. Replaying the move list (not
  // just loading the FEN) keeps undo, PGN export, and opening detection intact.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const saved = loadSavedGameState();
      if (saved) {
        let restored: Chess | null = null;
        let replayed = true;
        try {
          restored = new Chess(saved.startFen);
          for (const move of saved.moves) {
            restored.move({
              from: move.from as Square,
              to: move.to as Square,
              promotion: move.promotion as
                | "q"
                | "r"
                | "b"
                | "n"
                | undefined,
            });
          }
          if (!sameBoardPosition(restored.fen(), saved.fen)) replayed = false;
        } catch {
          replayed = false;
        }
        if (!replayed) {
          try {
            restored = new Chess(saved.fen);
          } catch {
            restored = null;
          }
        }
        if (restored) {
          chessRef.current = restored;
          // If the saved move list does not reproduce the saved FEN, the old
          // baseline is unusable. Rebase future history on the restored board
          // instead of re-saving a permanently mismatched start position.
          gameStartFenRef.current = replayed ? saved.startFen : restored.fen();
          setGamePosition(restored.fen());
          setMoveHistory(replayed ? computeMoveNumbers(saved.moves) : []);
          if (
            replayed &&
            saved.moves.length === 0 &&
            saved.fen !== saved.startFen
          ) {
            // Older 3D/voice sessions advanced the board without recording
            // moves. Rebuild the sidebar from the chess history after mount.
            window.setTimeout(() => syncHistoryFromChess(), 0);
          }
          setGameOutcome(saved.outcome);
          setStatusMessage(saved.statusMessage);
          setBotRemark(saved.botRemark);
          setLastBotMove(saved.lastBotMove);
          setSelectedSquare(null);
          setLegalMoveTargets([]);
          setPendingPromotion(null);
          setHintMove(null);
          setEvaluation(null);
          setRestoredGameOutcome(saved.outcome);
          const resumeFen = restored.fen();
          if (
            saved.outcome === "active" &&
            restored.turn() === "b" &&
            !restoredBotTurnRef.current
          ) {
            restoredBotTurnRef.current = true;
            window.setTimeout(() => void triggerBotTurn(resumeFen), 0);
          }
        }
      }
      setGameHydrated(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  /* eslint-enable react-hooks/exhaustive-deps */

  // Persist the live board session after hydration. Debounced because status
  // text and engine remarks can change several times within one move.
  useEffect(() => {
    if (!gameHydrated || activeTab === "replay") return;
    const timer = window.setTimeout(() => {
      try {
        const snapshot: SavedGameState = {
          version: 1,
          startFen: gameStartFenRef.current,
          fen: gamePosition,
          moves: moveHistory,
          outcome: gameOutcome,
          statusMessage,
          botRemark,
          lastBotMove,
          savedAt: Date.now(),
        };
        window.localStorage.setItem(
          GAME_STATE_STORAGE_KEY,
          JSON.stringify(snapshot),
        );
      } catch {
        // Storage unavailable — the session still works in memory.
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    gameHydrated,
    activeTab,
    gamePosition,
    moveHistory,
    gameOutcome,
    statusMessage,
    botRemark,
    lastBotMove,
  ]);

  // Replay temporarily swaps the shared Chess instance for a historical board.
  // Keep the live session safe so leaving replay (or refreshing out of it) never
  // replaces the real game with a replay position.
  useEffect(() => {
    if (activeTab === "replay" && !replayWasActiveRef.current) {
      replayLiveSnapshotRef.current = {
        startFen: gameStartFenRef.current,
        fen: gamePosition,
        moves: moveHistory,
        outcome: gameOutcome,
        statusMessage,
        botRemark,
        lastBotMove,
      };
    } else if (activeTab !== "replay" && replayWasActiveRef.current) {
      const snapshot = replayLiveSnapshotRef.current;
      replayLiveSnapshotRef.current = null;
      if (snapshot) {
        try {
          chessRef.current = new Chess(snapshot.fen);
          gameStartFenRef.current = snapshot.startFen;
          setGamePosition(snapshot.fen);
          setMoveHistory(computeMoveNumbers(snapshot.moves));
          setGameOutcome(snapshot.outcome);
          setStatusMessage(snapshot.statusMessage);
          setBotRemark(snapshot.botRemark);
          setLastBotMove(snapshot.lastBotMove);
          setSelectedSquare(null);
          setLegalMoveTargets([]);
          setPendingPromotion(null);
          setHintMove(null);
        } catch {
          // Corrupt snapshot — leave the current board untouched.
        }
      }
    }
    replayWasActiveRef.current = activeTab === "replay";
  }, [
    activeTab,
    gamePosition,
    moveHistory,
    gameOutcome,
    statusMessage,
    botRemark,
    lastBotMove,
  ]);

  /** Append a played move to reactive history, tagging it with provenance. */
  function appendHistoryMove(
    appliedMove: {
      from: string;
      to: string;
      san: string;
      color: "w" | "b";
      flags: string;
      promotion?: string;
      captured?: string;
    },
    fen: string,
    provenance: MoveProvenance,
  ) {
    setMoveHistory((previous) =>
      computeMoveNumbers([
        ...previous,
        toProvenancedMove(appliedMove, fen, provenance),
      ]),
    );
  }

  /** Truncate history to `length` moves (used by undo). */
  function truncateHistory(length: number) {
    setMoveHistory((previous) =>
      computeMoveNumbers(previous.slice(0, length)),
    );
  }

  /**
   * The 3D Arena commits player moves directly to the shared Chess instance.
   * Mirror that transaction into React state so persistence, replay, and the
   * move list never drift from the board.
   */
  function recordExternalPlayerMove(now: number = Date.now()): string | null {
    if (activeTab === "replay") return null;
    const chess = chessRef.current;
    const history = chess.history({ verbose: true });
    const last = history[history.length - 1];
    if (!last) return null;
    const nextFen = chess.fen();
    const uci = `${last.from}${last.to}${last.promotion ?? ""}`;
    setGamePosition(nextFen);
    setMoveHistory((previous) => {
      const prior = previous[previous.length - 1];
      if (prior && prior.uci === uci && prior.fen === nextFen) return previous;
      return computeMoveNumbers([
        ...previous,
        toProvenancedMove(last, nextFen, playerMoveProvenance(now)),
      ]);
    });
    setSelectedSquare(null);
    setLegalMoveTargets([]);
    setPendingPromotion(null);
    setHintMove(null);
    return nextFen;
  }

  /** Replace the whole history (training start, reset, replay). */
  function replaceHistory(moves: ProvenancedMove[]) {
    setMoveHistory(computeMoveNumbers(moves));
  }

  /** Park a finished game's move list for optional analysis in Progress. */
  function queueFinishedGame(chess: Chess, outcome: string) {
    if (chess.history().length === 0) return;
    queueUnanalyzedGame({
      id: `game-${gameIdRef.current}-${Date.now()}`,
      finishedAt: Date.now(),
      outcome,
      playerColor: "w",
      movesSan: chess.history(),
    });
  }

  /** Stop any in-flight engine work when a game is resigned or drawn. */
  function stopBotForGameEnd() {
    gameIdRef.current += 1;
    botRequestControllerRef.current?.abort(new Error("Game ended"));
    botRequestControllerRef.current = null;
    liveAiTurnInFlightRef.current = false;
    setLiveAiAnimating(false);
    setIsBotThinking(false);
  }

  function updateGameOutcome(chess: Chess) {
    if (!chess.isGameOver()) {
      setGameOutcome("active");
      return false;
    }
    queueFinishedGame(
      chess,
      chess.isCheckmate()
        ? chess.turn() === "w"
          ? "black wins"
          : "white wins"
        : chess.isStalemate()
          ? "stalemate"
          : "draw",
    );
    if (chess.isCheckmate()) {
      setGameOutcome("checkmate");
      setStatusMessage("Checkmate. Game over.");
      return true;
    }
    if (chess.isStalemate()) {
      setGameOutcome("stalemate");
      setStatusMessage("Stalemate. Game over.");
      return true;
    }
    if (chess.isDraw()) {
      setGameOutcome("draw");
      setStatusMessage("Draw. Game over.");
      return true;
    }
    setGameOutcome("gameover");
    setStatusMessage("Game over.");
    return true;
  }

  /** Concede the current game. Keeps the move list for review/replay. */
  function resignGame() {
    if (gameOutcome !== "active") return;
    const chess = chessRef.current;
    stopBotForGameEnd();
    queueFinishedGame(chess, "black wins");
    setGameOutcome("resigned");
    setStatusMessage("You resigned. Sentio wins this one.");
    setBotRemark(
      "Respect for calling it early. Review the game and come back stronger.",
    );
  }

  /**
   * Offer a draw. Sentio accepts when it is not clearly winning (or when the
   * player has earned a level position); a dominant engine plays on.
   */
  function offerDraw() {
    if (gameOutcome !== "active" || isBotThinking) return;
    const chess = chessRef.current;
    if (chess.isGameOver() || chess.turn() !== "w") return;

    if (chess.history().length < 8) {
      setStatusMessage("Sentio: let's play a few more moves first.");
      setBotRemark("A draw this early? Give me a game first.");
      return;
    }

    const botEval = evaluateMaterial(chess, "b");
    if (botEval > 120) {
      setStatusMessage("Sentio declined the draw. It likes its position.");
      setBotRemark("I decline. The position is too promising.");
      return;
    }

    stopBotForGameEnd();
    queueFinishedGame(chess, "draw");
    setGameOutcome("draw");
    setStatusMessage("Draw agreed. A fair split.");
    setBotRemark("A fair result. Well played.");
  }

  function runLiveAiMove() {
    if (liveAiMode === "off" || chessRef.current.isGameOver()) return false;
    const chess = chessRef.current;
    const currentFen = chess.fen();
    setIsBotThinking(true);
    setStatusMessage(
      `${liveAiMode === "mcts" ? "MCTS" : "Minimax"} is searching at depth ${liveAiDepth}...`,
    );
    const trace =
      liveAiMode === "mcts"
        ? buildMctsTrace(currentFen, {
            iterations: Math.min(180, Math.max(24, liveAiDepth * 24)),
            branchLimit: 5,
            rolloutDepth: liveAiDepth,
            aiColor: chess.turn(),
          })
        : buildMinimaxTrace(currentFen, {
            depth: liveAiDepth,
            branchLimit: 5,
            aiColor: chess.turn(),
          });
    const selected = trace.selectedMove;
    if (!selected) {
      setIsBotThinking(false);
      setStatusMessage("No legal move available for the live AI.");
      return false;
    }
    const target = chess.get(selected.uci.slice(2, 4) as Square);
    const isCapture = Boolean(target);
    const applied = chess.move({
      from: selected.uci.slice(0, 2) as Square,
      to: selected.uci.slice(2, 4) as Square,
      promotion:
        selected.uci.length === 5
          ? (selected.uci[4] as "q" | "r" | "b" | "n")
          : undefined,
    });
    if (!applied) {
      setIsBotThinking(false);
      setStatusMessage("Live AI returned an unusable move.");
      return false;
    }
    const nextFen = chess.fen();
    setLastBotMove({
      uci: `${applied.from}${applied.to}${applied.promotion ?? ""}`,
      san: applied.san,
      fen: nextFen,
    });
    setGamePosition(nextFen);
    const liveProvenance: MoveProvenance = {
      actor: "sentio",
      engineName: "Sentio",
      algorithm: liveAiMode === "mcts" ? "mcts" : "minimax",
      profile: backendEngineProfile?.emotion ?? emotion,
      searchDepth: liveAiDepth,
      nodesVisited: trace.nodes?.length,
      playedAt: Date.now(),
    };
    appendHistoryMove(
      {
        from: applied.from,
        to: applied.to,
        san: applied.san,
        color: applied.color,
        flags: applied.flags,
        promotion: applied.promotion,
        captured: applied.captured,
      },
      nextFen,
      liveProvenance,
    );
    if (applied.promotion) playPromotionSound();
    else if (applied.flags.includes("k") || applied.flags.includes("q")) playCastleSound();
    else if (isCapture) playCaptureSound();
    else if (chess.inCheck()) playCheckSound();
    else playMoveSound();
    updateGameOutcome(chess);
    setBotRemark(
      `${liveAiMode === "mcts" ? "MCTS" : "Minimax"} selected ${applied.san} · depth ${liveAiDepth}`,
    );
    setStatusMessage(
      `${liveAiMode === "mcts" ? "MCTS" : "Minimax"} plays ${applied.san}`,
    );
    setIsBotThinking(false);
    return true;
  }

  // Live AI scheduler
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (
      activeTab !== "3d" ||
      liveAiMode === "off" ||
      gameOutcome !== "active" ||
      liveAiAnimating ||
      liveAiTurnInFlightRef.current
    )
      return;
    const timer = window.setTimeout(() => {
      liveAiTurnInFlightRef.current = true;
      const moved = runLiveAiMove();
      if (!moved) liveAiTurnInFlightRef.current = false;
    }, 480);
    return () => window.clearTimeout(timer);
  }, [
    activeTab,
    gamePosition,
    liveAiMode,
    liveAiDepth,
    liveAiAnimating,
    gameOutcome,
  ]);
  /* eslint-enable react-hooks/exhaustive-deps */

  async function triggerBotTurn(currentFen: string) {
    const requestGameId = gameIdRef.current;
    setIsBotThinking(true);
    setStatusMessage("Sentio engine is calculating...");

    const localBotMove = (
      chess: Chess,
    ): { from: Square; to: Square } | null => {
      const moves = chess.moves({ verbose: true });
      if (moves.length === 0) return null;
      try {
        const trace = buildMinimaxTrace(chess.fen(), {
          depth: 2,
          branchLimit: 5,
          aiColor: chess.turn(),
        });
        const selected = trace.selectedMove;
        if (selected) {
          const from = selected.uci.slice(0, 2);
          const to = selected.uci.slice(2, 4);
          if (moves.some((m) => m.from === from && m.to === to)) {
            return { from: from as Square, to: to as Square };
          }
        }
      } catch {
        // Fall through to a random move.
      }
      const m = moves[Math.floor(Math.random() * moves.length)];
      return { from: m.from, to: m.to };
    };

    let uciMove: string | null = null;
    let fallbackUsed = false;
    let fallbackReason = "";
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const requestStart = performance.now();
    let searchStartedAt = 0;
    let searchTimeMs: number | undefined;
    let engineId: string | undefined;
    let engineName: string | undefined;
    let engineVersion: string | undefined;
    let algorithm: MoveAlgorithm | undefined;
    let requestedDepth: number | undefined;
    let completedDepth: number | undefined;
    let nodesVisited: number | undefined;
    let cacheHit = false;
    let timeout = false;
    const controller = new AbortController();
    botRequestControllerRef.current = controller;
    // Client-side budget bounds how long we wait before producing a legal
    // move. Kept well below the server-side deadline so pooled Stockfish
    // saturation surfaces as a fast fallback instead of a long freeze.
    const botTimeBudgetMs = 8000;
    const timer = setTimeout(
      () => {
        timeout = true;
        controller.abort(new Error("Engine request timed out"));
      },
      botTimeBudgetMs,
    );
    try {
      searchStartedAt = performance.now();
      const response = await fetch(BOT_MOVE_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fen: currentFen,
          emotion,
          requestId,
        }),
        signal: controller.signal,
      });
      searchTimeMs = performance.now() - searchStartedAt;

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          detail?: string;
        } | null;
        throw new Error(data?.detail ?? "Backend response error");
      }

      const data = (await response.json()) as {
        botMove?: string | null;
        engineProfile?: EngineProfile;
        status?: string;
        diagnostics?: EngineDiagnostics;
      };

      if (data.engineProfile) {
        setBackendEngineProfile(data.engineProfile);
      }

      const diag = data.diagnostics;
      engineId = diag?.engineId;
      engineName = diag?.engineName;
      engineVersion = diag?.engineVersion;
      algorithm = diag?.algorithm as MoveAlgorithm | undefined;
      requestedDepth = diag?.requestedDepth;
      completedDepth = diag?.completedDepth;
      nodesVisited = diag?.nodesVisited;
      cacheHit = diag?.cacheHit ?? false;
      if (diag?.fallbackUsed) {
        fallbackUsed = true;
        fallbackReason = fallbackReason || "Using the local JS engine fallback.";
      }
      if (diag?.searchTimeMs != null) searchTimeMs = diag.searchTimeMs;

      uciMove = data.botMove ?? null;
      if (!uciMove) {
        fallbackUsed = true;
        fallbackReason = data.status ?? "No move available from engine.";
      }
    } catch (error) {
      if (controller.signal.aborted && gameIdRef.current !== requestGameId) {
        setIsBotThinking(false);
        return;
      }
      const wasAbort =
        error instanceof Error && (error.name === "AbortError" || timeout);
      fallbackUsed = true;
      fallbackReason = wasAbort
        ? "Engine took too long to respond."
        : error instanceof Error
          ? error.message
          : "Engine communication failure.";
      engineId = "sentio-js";
      engineName = "Sentio (local fallback)";
      algorithm = "minimax";
      const m = localBotMove(chessRef.current);
      if (m) uciMove = m.from + m.to;
      if (!wasAbort) {
        console.error("Communication failure with Stockfish engine:", error);
      }
    } finally {
      clearTimeout(timer);
      if (botRequestControllerRef.current === controller) {
        botRequestControllerRef.current = null;
      }
    }

    if (gameIdRef.current !== requestGameId) {
      setIsBotThinking(false);
      return;
    }

    const totalLatencyMs = performance.now() - requestStart;

    if (uciMove) {
      const chess = chessRef.current;
      const lower = uciMove.toLowerCase();

      let isCapture = false;
      let appliedBotSan = "";
      let appliedBotUci = lower.substring(0, 4);
      let appliedMoveMeta:
        | {
            from: string;
            to: string;
            san: string;
            color: "w" | "b";
            flags: string;
            promotion?: string;
            captured?: string;
          }
        | undefined;
      try {
        const from = lower.substring(0, 2);
        const to = lower.substring(2, 4);
        const target = chess.get(to as Square);
        isCapture = !!target && target.color === "w";
        const appliedMove = chess.move({
          from: from as Square,
          to: to as Square,
          promotion:
            lower.length === 5
              ? (lower[4] as "q" | "r" | "b" | "n")
              : undefined,
        });
        if (appliedMove) {
          appliedBotSan = appliedMove.san;
          appliedBotUci = `${appliedMove.from}${appliedMove.to}${appliedMove.promotion ?? ""}`;
          appliedMoveMeta = {
            from: appliedMove.from,
            to: appliedMove.to,
            san: appliedMove.san,
            color: appliedMove.color,
            flags: appliedMove.flags,
            promotion: appliedMove.promotion,
            captured: appliedMove.captured,
          };
        }
      } catch {
        fallbackUsed = true;
        fallbackReason = "Engine returned an illegal move.";
        engineId = "sentio-js";
        engineName = "Sentio (local fallback)";
        algorithm = "minimax";
        const m = localBotMove(chess);
        if (m) {
          const fallbackMove = chess.move({ from: m.from, to: m.to });
          if (fallbackMove) {
            appliedBotSan = fallbackMove.san;
            appliedBotUci = `${fallbackMove.from}${fallbackMove.to}${fallbackMove.promotion ?? ""}`;
            appliedMoveMeta = {
              from: fallbackMove.from,
              to: fallbackMove.to,
              san: fallbackMove.san,
              color: fallbackMove.color,
              flags: fallbackMove.flags,
              promotion: fallbackMove.promotion,
              captured: fallbackMove.captured,
            };
          }
        }
      }

      const nextFen = chess.fen();
      setLastBotMove(
        appliedBotSan
          ? { uci: appliedBotUci, san: appliedBotSan, fen: nextFen }
          : null,
      );
      botMoveAtRef.current = Date.now();

      const provenance: MoveProvenance = {
        actor: "sentio",
        engineId,
        engineName: engineName ?? (fallbackUsed ? undefined : "Sentio"),
        engineVersion,
        algorithm: algorithm ?? (fallbackUsed ? "minimax" : undefined),
        profile: backendEngineProfile?.emotion ?? emotion,
        elo: backendEngineProfile?.elo,
        skillLevel: backendEngineProfile?.skillLevel,
        searchDepth: requestedDepth,
        completedDepth,
        searchTimeMs,
        totalLatencyMs,
        nodesVisited,
        fallbackUsed,
        requestId,
        playedAt: Date.now(),
      };
      if (appliedMoveMeta) {
        setGamePosition(nextFen);
        appendHistoryMove(appliedMoveMeta, nextFen, provenance);
      }
      if (appliedMoveMeta?.promotion) {
        playPromotionSound();
      } else if (appliedMoveMeta?.flags.includes("k") || appliedMoveMeta?.flags.includes("q")) {
        playCastleSound();
      } else if (isCapture) {
        playCaptureSound();
      } else if (chess.inCheck()) {
        playCheckSound();
      } else {
        playMoveSound();
      }

      if (!updateGameOutcome(chess)) {
        setStatusMessage(
          fallbackUsed
            ? `${fallbackReason} Used a local fallback move.`
            : cacheHit
              ? "Engine move (cached)."
              : "Engine move completed.",
        );
        const isCheck = chess.inCheck();
        setBotRemark(generateRemark(emotion, isCheck, isCapture));
      } else {
        setBotRemark(
          chess.isCheckmate()
            ? "Checkmate. Better luck next time."
            : "Game over. I won.",
        );
      }
    } else {
      setStatusMessage(fallbackUsed ? fallbackReason : "No move available.");
    }

    setIsBotThinking(false);
  }

  function commitPlayerMove(
    from: string,
    to: string,
    promotion: "q" | "r" | "b" | "n",
    now: number,
  ) {
    if (gameOutcome !== "active") return false;
    const chess = chessRef.current;
    try {
      if (chess.turn() !== "w") return false;

      const playerEvalBefore = evaluateMaterial(chess, "w");
      const move = chess.move({
        from: from as Square,
        to: to as Square,
        promotion,
      });

      if (!move) return false;

      const evalAfter = evaluateMaterial(chess, "w");
      lastPlayerEvalRef.current = evalAfter;
      const evalLoss = Math.max(0, playerEvalBefore - evalAfter);
      lastEvalLossRef.current = { loss: evalLoss, at: Date.now() };
      if (evalLoss >= FUSION_WEIGHTS.setbackCp) {
        playerSetbacksRef.current.push(Date.now());
      }

      if (move.promotion) {
        playPromotionSound();
      } else if (move.flags.includes("k") || move.flags.includes("q")) {
        playCastleSound();
      } else if (move.captured) {
        playCaptureSound();
      } else if (chess.inCheck()) {
        playCheckSound();
      } else {
        playMoveSound();
      }

      const nextFen = chess.fen();
      lastMoveTimestampRef.current = now;
      setSelectedSquare(null);
      setLegalMoveTargets([]);
      setHintMove(null);
      setGamePosition(nextFen);
      setStatusMessage(`You played ${from}-${to}.`);
      appendHistoryMove(move, nextFen, playerMoveProvenance(now));

      const reward = judgeMoveReward(move, chess);
      if (reward) {
        // Keep the tactical cause visible in the board status as well as the
        // transient XP toast, so a player can understand why the move mattered
        // even if the toast has already left the screen.
        setStatusMessage(`${reward.label} ${reward.san} — ${reward.detail}`);
        onMoveReward?.(reward);
      }

      if (updateGameOutcome(chess)) {
        return true;
      }

      void triggerBotTurn(nextFen);
      return true;
    } catch {
      return false;
    }
  }

  function applyMove(from: string, to: string, now: number) {
    if (gameOutcome !== "active") return false;
    const chess = chessRef.current;
    if (chess.turn() !== "w") return false;

    const piece = chess.get(from as Square);
    if (piece?.type === "p" && to[1] === "8") {
      setPendingPromotion({ from, to });
      return true;
    }

    return commitPlayerMove(from, to, "q", now);
  }

  function choosePromotion(piece: "q" | "r" | "b" | "n") {
    const pending = pendingPromotion;
    setPendingPromotion(null);
    if (!pending) return;

    commitPlayerMove(pending.from, pending.to, piece, Date.now());
  }

  function undoMovePair() {
    if (gameOutcome !== "active") return;
    const chess = chessRef.current;
    const historyLength = chess.history().length;
    if (historyLength === 0) return;

    gameIdRef.current += 1;
    botRequestControllerRef.current?.abort(new Error("Superseded by undo"));
    botRequestControllerRef.current = null;
    setIsBotThinking(false);
    setPendingPromotion(null);
    setHintMove(null);

    const undos = chess.turn() === "w" ? Math.min(2, historyLength) : 1;
    for (let i = 0; i < undos; i++) {
      if (!chess.undo()) break;
    }

    setSelectedSquare(null);
    setLegalMoveTargets([]);
    setGamePosition(chess.fen());
    truncateHistory(chess.history().length);
    updateGameOutcome(chess);
    clearExternalTelemetry();
    setStatusMessage("Took back your last move.");
  }

  async function requestHint() {
    const chess = chessRef.current;
    if (
      gameOutcome !== "active" ||
      chess.turn() !== "w" ||
      isBotThinking ||
      isHintLoading
    ) {
      return;
    }

    const now = Date.now();
    if (now - lastHintAtRef.current < 5000) return;
    lastHintAtRef.current = now;

    setIsHintLoading(true);
    try {
      const response = await fetch(BOT_MOVE_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fen: chess.fen(),
          emotion: "neutral",
          purpose: "hint",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error("Hint service unavailable.");
      const data = (await response.json()) as { botMove?: string | null };
      if (!data.botMove)
        throw new Error("No hint available for this position.");
      const uci = data.botMove.toLowerCase();
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const isLegal = chess
        .moves({ verbose: true })
        .some((m) => m.from === from && m.to === to);
      if (!isLegal) throw new Error("Hint returned an unusable move.");
      setHintMove({ from, to });
      setStatusMessage(`Hint: consider ${from}-${to}.`);
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not fetch a hint.",
      );
    } finally {
      setIsHintLoading(false);
    }
  }

  // Ctrl/Cmd+Z takes back the last move pair (ignored while typing).
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        undoMovePair();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gameOutcome]);
  /* eslint-enable react-hooks/exhaustive-deps */

  function handleSquareClick(square: string, now: number) {
    const chess = chessRef.current;
    if (gameOutcome !== "active") return;
    const pieceOnSquare = chess.get(square as Square);
    const activeColor = chess.turn();

    if (!selectedSquare) {
      if (pieceOnSquare && pieceOnSquare.color === activeColor) {
        setSelectedSquare(square);
        const moves = chess.moves({ square: square as Square, verbose: true });
        setLegalMoveTargets(
          moves.map((m) => ({
            square: m.to,
            isCapture: Boolean(chess.get(m.to as Square)),
          })),
        );
      }
      return;
    }

    if (selectedSquare === square) {
      setSelectedSquare(null);
      setLegalMoveTargets([]);
      return;
    }

    const moved = applyMove(selectedSquare, square, now);
    if (!moved) {
      if (pieceOnSquare && pieceOnSquare.color === activeColor) {
        setSelectedSquare(square);
        const moves = chess.moves({ square: square as Square, verbose: true });
        setLegalMoveTargets(
          moves.map((m) => ({
            square: m.to,
            isCapture: Boolean(chess.get(m.to as Square)),
          })),
        );
      } else {
        setSelectedSquare(null);
        setLegalMoveTargets([]);
      }
    }
  }

  function executeCoachMove(uci: string, now: number) {
    if (gameOutcome !== "active") return;
    const chess = chessRef.current;
    if (chess.turn() !== "w") return;
    try {
      const move = chess.move({
        from: uci.substring(0, 2) as Square,
        to: uci.substring(2, 4) as Square,
        promotion:
          uci.length === 5 ? (uci[4] as "q" | "r" | "b" | "n") : undefined,
      });
      if (!move) return;
      if (move.promotion) {
        playPromotionSound();
      } else if (move.flags.includes("k") || move.flags.includes("q")) {
        playCastleSound();
      } else if (move.captured) {
        playCaptureSound();
      } else if (chess.inCheck()) {
        playCheckSound();
      } else {
        playMoveSound();
      }
      const nextFen = chess.fen();
      lastMoveTimestampRef.current = now;
      setSelectedSquare(null);
      setLegalMoveTargets([]);
      setHintMove(null);
      setGamePosition(nextFen);
      setStatusMessage(`Coach played ${move.from}-${move.to}.`);
      appendHistoryMove(
        {
          from: move.from,
          to: move.to,
          san: move.san,
          color: move.color,
          flags: move.flags,
          promotion: move.promotion,
          captured: move.captured,
        },
        nextFen,
        {
          actor: "sentio",
          engineName: "Sentio",
          algorithm: "stockfish",
          profile: backendEngineProfile?.emotion ?? emotion,
          playedAt: now,
        },
      );
      if (updateGameOutcome(chess)) return;
      void triggerBotTurn(nextFen);
    } catch {
      // invalid move
    }
  }

  function playCoachMoveWithHand(uci: string) {
    const chess = chessRef.current;
    if (chess.turn() !== "w" || chess.isGameOver()) return;
    const from = uci.substring(0, 2);
    const to = uci.substring(2, 4);
    try {
      const test = new Chess(chess.fen());
      const legal = test.move({
        from: from as Square,
        to: to as Square,
        promotion:
          uci.length === 5 ? (uci[4] as "q" | "r" | "b" | "n") : undefined,
      });
      if (!legal) return;
    } catch {
      return;
    }

    const wrap = boardWrapRef.current;
    const handEl = aiHandRef.current;
    if (!wrap || !handEl) {
      executeCoachMove(uci, Date.now());
      return;
    }

    const squareCenter = (sq: string): { x: number; y: number } | null => {
      const board = wrap.querySelector("#sentio-engine-board-board");
      if (!board) return null;
      for (const squareEl of Array.from(
        board.querySelectorAll("[data-square]"),
      )) {
        if (squareEl.getAttribute("data-square") === sq) {
          const wrapRect = wrap.getBoundingClientRect();
          const rect = squareEl.getBoundingClientRect();
          return {
            x: rect.x - wrapRect.x + rect.width / 2,
            y: rect.y - wrapRect.y + rect.height / 2,
          };
        }
      }
      return null;
    };

    const startPoint = squareCenter(from);
    const endPoint = squareCenter(to);
    if (!startPoint || !endPoint) {
      executeCoachMove(uci, Date.now());
      return;
    }

    if (aiHandRafRef.current) cancelAnimationFrame(aiHandRafRef.current);

    const startTime = performance.now();
    const duration = 1500;
    handEl.style.opacity = "1";
    handEl.style.transform = `translate(${startPoint.x}px, ${startPoint.y}px) translate(-50%, -50%)`;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const x = startPoint.x + (endPoint.x - startPoint.x) * eased;
      const y = startPoint.y + (endPoint.y - startPoint.y) * eased;
      handEl.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      if (t < 1) {
        aiHandRafRef.current = requestAnimationFrame(step);
      } else {
        handEl.style.opacity = "0";
        executeCoachMove(uci, Date.now());
      }
    };
    aiHandRafRef.current = requestAnimationFrame(step);
  }

  function resetGame() {
    const completedMoves = serializeReplayMoves(moveHistory);
    if (completedMoves.length > 0) {
      const id = `game-${replayCounterRef.current++}`;
      setSavedReplayGames((previous) =>
        [
          {
            id,
            label: `Game ${replayCounterRef.current - 1} · ${completedMoves.length} plies`,
            startFen: gameStartFenRef.current,
            moves: completedMoves,
          },
          ...previous,
        ].slice(0, 8),
      );
    }
    gameIdRef.current += 1;
    botRequestControllerRef.current?.abort(new Error("Superseded by reset"));
    botRequestControllerRef.current = null;
    liveAiTurnInFlightRef.current = false;
    setLiveAiAnimating(false);
    setPendingPromotion(null);
    setHintMove(null);
    const newChess = new Chess();
    chessRef.current = newChess;
    gameStartFenRef.current = newChess.fen();
    setGamePosition(newChess.fen());
    setGameOutcome("active");
    setRestoredGameOutcome(null);
    setLastBotMove(null);
    setSelectedSquare(null);
    setLegalMoveTargets([]);
    replaceHistory([]);
    clearExternalTelemetry();
    setStatusMessage("New game started.");
  }

  const openingName = useMemo(
    () => lookupOpening(moveHistory.map((move) => move.san))?.name ?? null,
    [moveHistory],
  );

  const canUndo = moveHistory.length > 0;

  // Non-reactive mirror so external sync effects can read the latest history
  // without re-triggering the set-state-in-effect lint rule.
  const moveHistoryRef = useRef<ProvenancedMove[]>(moveHistory);
  useEffect(() => {
    moveHistoryRef.current = moveHistory;
  }, [moveHistory]);

  /**
   * Rebuild the reactive move list after a component mutates `chessRef`
   * directly (3D Arena, voice moves, live AI). Those paths bypass
   * `appendHistoryMove`, so the board advances while the sidebar stays empty.
   * Existing rows keep their original provenance; newly discovered moves are
   * tagged as player moves (white) or unknown engine moves (black).
   */
  function syncHistoryFromChess(): void {
    const verbose = chessRef.current.history({ verbose: true });
    const replay = new Chess(gameStartFenRef.current);
    const rebuilt: ProvenancedMove[] = [];

    for (const move of verbose) {
      try {
        replay.move({
          from: move.from,
          to: move.to,
          promotion: move.promotion,
        });
      } catch {
        break;
      }

      const existing = moveHistoryRef.current[rebuilt.length];
      const unchanged =
        existing &&
        existing.from === move.from &&
        existing.to === move.to &&
        existing.san === move.san;

      rebuilt.push(
        unchanged
          ? existing
          : toProvenancedMove(
              move,
              replay.fen(),
              move.color === "w"
                ? playerMoveProvenance()
                : unknownMoveProvenance(),
            ),
      );
    }

    setMoveHistory(computeMoveNumbers(rebuilt));
  }

  function startTrainingGame(fen: string): void {
    if (!fen) return;
    let chess: Chess;
    try {
      chess = new Chess(fen);
    } catch {
      return;
    }
    gameIdRef.current += 1;
    botRequestControllerRef.current?.abort(
      new Error("Training game started"),
    );
    botRequestControllerRef.current = null;
    chessRef.current = chess;
    gameStartFenRef.current = chess.fen();
    clearExternalTelemetry();
    botMoveAtRef.current = 0;
    replaceHistory([]);
    setPendingPromotion(null);
    setHintMove(null);
    setSelectedSquare(null);
    setLegalMoveTargets([]);
    setLastBotMove(null);
    setBackendEngineProfile(null);
    setWorkspaceTab("games");
    setGamePosition(chess.fen());
    setRestoredGameOutcome(null);
    updateGameOutcome(chess);
    setStatusMessage("Training position loaded. You're up!");
  }

  // Debounced evaluation fetch for the eval bar.
  useEffect(() => {
    if (
      workspaceTab !== "games" ||
      activeTab === "3d" ||
      activeTab === "replay" ||
      gameOutcome !== "active"
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(
            `/api/bot-move?fen=${encodeURIComponent(gamePosition)}&depth=2`,
            { cache: "no-store", signal: AbortSignal.timeout(8000) },
          );
          if (!response.ok) return;
          const data = (await response.json()) as { evaluation?: number };
          if (typeof data.evaluation === "number") {
            setEvaluation(data.evaluation);
          }
        } catch {
          // Keep the last evaluation on transient failures.
        }
      })();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [gamePosition, gameOutcome, workspaceTab, activeTab]);

  // Replay games for reset serialization
  const [savedReplayGames, setSavedReplayGames] = useState<ReplayGame[]>([]);
  const replayCounterRef = useRef(1);

  // Auto-encouragement from coach when in auto emotion mode
  const postCoachEncouragement = useMemo(
    () => (em: EmotionLabel) => {
      const now = Date.now();
      if (now - lastCoachAutoMessageRef.current < 25000) return;
      lastCoachAutoMessageRef.current = now;
      const pool =
        COACH_AUTO_ENCOURAGEMENT[em] ?? COACH_AUTO_ENCOURAGEMENT.neutral;
      const text = pool[Math.floor(Math.random() * pool.length)];
      setChatMessages((prev) => [
        ...prev,
        {
          id: `coach-auto-${now}`,
          role: "assistant",
          content: text,
        },
      ]);
    },
    [setChatMessages],
  );

  // Auto-encouragement effect
  useEffect(() => {
    if (emotionMode === "auto") {
      postCoachEncouragement(emotion);
    }
  }, [emotion, emotionMode, postCoachEncouragement]);

  return {
    gamePosition,
    selectedSquare,
    legalMoveTargets,
    pendingPromotion,
    gameOutcome,
    gameHydrated,
    gameStartFen: gameStartFenRef.current,
    restoredGameOutcome,
    statusMessage,
    hintMove,
    isHintLoading,
    evaluation,
    isBotThinking,
    lastBotMove,
    liveAiMode,
    liveAiDepth,
    liveAiAnimating,
    botRemark,
    engineProfile,
    openingName,
    canUndo,
    moveHistory,
    moveHistoryRef,
    replaceHistory,
    syncHistoryFromChess,
    recordExternalPlayerMove,
    chessRef,
    lastMoveTimestampRef,
    boardWrapRef,
    aiHandRef,
    liveAiTurnInFlightRef,
    setSelectedSquare,
    setLegalMoveTargets,
    setHintMove,
    setPendingPromotion,
    setGamePosition,
    setGameOutcome,
    setStatusMessage,
    setLiveAiMode,
    setLiveAiDepth,
    setLiveAiAnimating,
    setSavedReplayGames,
    updateGameOutcome,
    runLiveAiMove,
    triggerBotTurn,
    commitPlayerMove,
    applyMove,
    choosePromotion,
    undoMovePair,
    requestHint,
    handleSquareClick,
    executeCoachMove,
    playCoachMoveWithHand,
    resignGame,
    offerDraw,
    resetGame,
    startTrainingGame,
    savedReplayGames,
    replayGames: savedReplayGames,
  } as const;
}
