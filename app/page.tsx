"use client";

/**
 * Sentio is an emotion-adaptive chess AI. Instead of asking you to pick a
 * difficulty level, it watches your face through the webcam and adjusts
 * Stockfish's strength in real time based on how you're feeling.
 *
 * The system runs four subsystems in parallel. The first is emotion detection:
 * every 2.2 seconds, face-api.js (TinyFaceDetector + FaceExpressionNet)
 * classifies your facial expression into one of seven categories, maps it to
 * a game emotion (stressed, frustrated, calm, neutral, focused, confident),
 * and smooths the result across the last three frames to avoid jitter.
 *
 * The second subsystem is the adaptive engine. When you make a move, the
 * frontend sends your FEN and detected emotion to a Python FastAPI backend.
 * The backend maps your emotion to a Stockfish profile — stressed gets you
 * an engine that searches only one ply deep at ELO 1320; confident gets you
 * a depth-10 search at ELO 3190. It acquires a Stockfish instance from a
 * small persistent pool, reconfigures it with the profile, and returns the
 * best move.
 * This keeps you in flow: easier when you're struggling, harder when you're
 * cruising.
 *
 * The third subsystem is the LLM coach. A Next.js API route accepts your
 * questions about the position alongside your emotion history. It always has
 * a fallback mode that uses chess.js to analyze the board and fetches
 * Stockfish's best move to offer concrete advice. When enabled and reachable,
 * it augments this with a local LLM (LM Studio) that acts as an empathetic
 * chess tutor — or as a general assistant if your query isn't chess-related.
 *
 * The fourth subsystem is the bot's personality. Canned taunts and
 * encouragement are served from pools keyed to your emotion, with separate
 * pools for checks and captures. When you're frustrated or stressed, the
 * coach also chimes in with unsolicited encouragement (capped at one message
 * per 25 seconds).
 *
 * Together, these subsystems create a chess opponent that watches you as
 * closely as you watch the board.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { dynamicWithRetry } from "@/lib/dynamicWithRetry";
import type { ReplayGame } from "@/components/Simulation3D";
import GameOverOverlay from "@/components/GameOverOverlay";
import GameReview, { type ReviewableGame } from "@/components/GameReview";
import MoveRewardToast from "@/components/MoveRewardToast";
import ControllerPanel from "@/components/ControllerPanel";
import { CHESSCOM_PIECES } from "@/components/pieces";
import type { ChessboardOptions } from "react-chessboard";
import { setSoundMuted } from "@/lib/audio";
import { type SidebarTab } from "@/hooks/useSidebarPreferences";
import { SIDEBAR_TABS } from "@/lib/sidebarTabs";
import { useEmotionDetection } from "@/hooks/useEmotionDetection";
import { useCoachAudio } from "@/hooks/useCoachAudio";
import { useChessGame } from "@/hooks/useChessGame";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import OpponentCam from "@/components/OpponentCam";
import AvatarStudio from "@/components/AvatarStudio";
import {
  AVATAR_STORAGE_KEY,
  DEFAULT_AVATAR_STYLES,
  parseAvatarStyles,
  type AvatarStyles,
} from "@/lib/avatarStyles";
import {
  humanEmoteMeta,
  type HumanEmoteKind,
} from "@/lib/humanEmotes";
import {
  gameFromSearch,
  moveToUci,
  roomCodeFromSearch,
  type PlayerColor,
} from "@/lib/multiplayer";
import { isValidRaceRoomCode } from "@/lib/raceRooms";
import type { ProvenancedMove } from "@/lib/provenance";
import { provenanceSummary } from "@/lib/provenance";
import { colorForProvenance } from "@/lib/provenanceColors";
import {
  emptyProgress,
  levelFromXp,
  loadProgress,
  recordGameResult,
  recordGreatMove,
  saveProgress,
  type GameResult,
  type PuzzleProgress,
} from "@/lib/puzzleProgress";
import type { MoveReward } from "@/lib/moveRewards";
import type { ChatMessage } from "@/lib/gameTypes";
import type { GameSignals } from "@/lib/emotionFusion";
import { Chess, type Square } from "chess.js";
import TopBar from "@/components/TopBar";
import BoardWorkspace from "@/components/BoardWorkspace";
import GameHub, { type PlayableGameId } from "@/components/GameHub";

const GAME_LABELS: Record<PlayableGameId, string> = {
  chess3d: "3D Hand Chess",
  chess2d: "2D Chess",
  checkers: "Checkers",
  oddParts: "Odd Parts",
  wand: "Wand Duel",
  pong: "Ping Pong",
  airHockey: "Air Hockey",
  badminton: "Badminton",
  racing: "Neon GP",
};

// Three.js, MediaPipe GestureRecognizer, and the arena scene are heavy; keep
// them out of the initial board bundle and load them only when the 3D/replay
// overlay is opened.
const Simulation3D = dynamicWithRetry(
  () => import("@/components/Simulation3D"),
  () => (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background text-sm text-text-muted">
      Loading 3D arena…
    </div>
  ),
);

// Non-game learning workspace (Prolog Rules, AI Lab, Train & Puzzles).
const LearningLabWorkspace = dynamicWithRetry(
  () => import("@/components/LearningLabWorkspace"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Learning & AI Lab…
    </div>
  ),
);

// Hand-controlled minigame arenas loaded on demand when chosen from GameHub.
const CheckersPage = dynamicWithRetry(
  () => import("@/components/minigames/CheckersPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Checkers…
    </div>
  ),
);
const OddPartsPage = dynamicWithRetry(
  () => import("@/components/minigames/OddPartsPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Odd Parts…
    </div>
  ),
);
const WandPage = dynamicWithRetry(
  () => import("@/components/minigames/WandPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Wand Duel…
    </div>
  ),
);
const PingPongPage = dynamicWithRetry(
  () => import("@/components/minigames/PingPongPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Ping Pong…
    </div>
  ),
);
const AirHockeyPage = dynamicWithRetry(
  () => import("@/components/minigames/AirHockeyPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Air Hockey…
    </div>
  ),
);
const BadmintonPage = dynamicWithRetry(
  () => import("@/components/minigames/BadmintonPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Badminton…
    </div>
  ),
);
const RacingPage = dynamicWithRetry(
  () => import("@/components/minigames/RacingPage"),
  () => (
    <div className="grid flex-1 place-items-center p-6 text-sm text-text-muted">
      Loading Neon GP…
    </div>
  ),
);

const COACH_API_URL = "/api/coach";
const ACTIVE_SIDEBAR_TAB_KEY = "sentio-active-sidebar-tab-v1";
const UI_PREFERENCES_KEY = "sentio-ui-preferences-v1";
const CHAT_STORAGE_KEY = "sentio-coach-chat-v1";
const COACH_DRAFT_KEY = "sentio-coach-draft-v1";
const REPLAY_STATE_KEY = "sentio-replay-state-v1";
const REPLAY_GAMES_KEY = "sentio-replay-games-v1";
const SETBACK_WINDOW_MS = 90_000;
const EVAL_LOSS_FRESH_MS = 30_000;

function questionWantsMove(question: string): boolean {
  const s = question.toLowerCase().trim();
  if (!s) return false;
  if (/[a-h][1-8]/.test(s)) return true;
  return (
    /\b(move|play|recommend|suggest|best)\b/.test(s) ||
    /what should i/.test(s) ||
    /next move|make a move|your move|for me/.test(s)
  );
}

function serializeReplayMoves(
  moves: ProvenancedMove[],
): import("@/components/Simulation3D").ReplayMove[] {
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

export default function ChessPage() {
  const [emotionMode, setEmotionMode] = useState<"auto" | "manual">("auto");
  const [workspaceTab, setWorkspaceTab] = useState<"games" | "learning">("games");
  const [activeGame, setActiveGame] = useState<PlayableGameId | null>(null);
  const [activeTab, setActiveTab] = useState<SidebarTab>("coach");
  const [activeTabReady, setActiveTabReady] = useState(false);

  // --- 3D multiplayer (human vs human hand arena) ---
  const [multiplayerActive, setMultiplayerActive] = useState(false);
  const [multiplayerLobbyOpen, setMultiplayerLobbyOpen] = useState(false);
  const [multiplayerInviteCode, setMultiplayerInviteCode] = useState<
    string | null
  >(null);
  const [sixInviteCode, setSixInviteCode] = useState<string | null>(null);
  const [arenaStream, setArenaStream] = useState<MediaStream | null>(null);
  const [multiplayerName, setMultiplayerName] = useState("");
  const [multiplayerResignedBy, setMultiplayerResignedBy] =
    useState<PlayerColor | null>(null);
  const [avatarStyles, setAvatarStyles] = useState<AvatarStyles>(
    DEFAULT_AVATAR_STYLES,
  );
  const [avatarStudioOpen, setAvatarStudioOpen] = useState(false);
  const avatarStylesRestoredRef = useRef(false);
  const [remoteEmote, setRemoteEmote] = useState<{
    kind: HumanEmoteKind;
    emoji: string;
    label: string;
    at: number;
  } | null>(null);

  // --- UI state ---
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  // Reopen the last in-panel sidebar section after a refresh. Full-screen
  // sections (Replay / 3D Arena) are intentionally not persisted so a reload
  // never drops the player straight into a heavy overlay.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(ACTIVE_SIDEBAR_TAB_KEY);
        if (
          saved &&
          saved !== "3d" &&
          saved !== "replay" &&
          SIDEBAR_TABS.some((tab) => tab.id === saved)
        ) {
          setActiveTab(saved as SidebarTab);
        }
      } catch {
        // Storage unavailable — keep the default Coach section.
      }
      // Only start writing after the stored value has been read, otherwise the
      // initial "coach" render overwrites the saved section before restore.
      setActiveTabReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!activeTabReady) return;
    if (activeTab === "3d" || activeTab === "replay") return;
    try {
      window.localStorage.setItem(ACTIVE_SIDEBAR_TAB_KEY, activeTab);
    } catch {
      // Preferences are optional.
    }
  }, [activeTab, activeTabReady]);

  // Keep the theme class on <html> (not just <main>) so portalled menus,
  // native controls, scrollbars, and the page backdrop all share the palette.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("light", theme === "light");
    root.style.setProperty("color-scheme", theme === "light" ? "light" : "dark");
    return () => {
      root.classList.remove("light");
      root.style.removeProperty("color-scheme");
    };
  }, [theme]);
  const [soundMutedState, setSoundMutedState] = useState<boolean>(false);
  const [showAnnotations, setShowAnnotations] = useState(false);
  const [gameXpGained, setGameXpGained] = useState<number | null>(null);
  const gameXpAwardedRef = useRef(false);
  const restoredResultHandledRef = useRef(false);
  const [gameOverDismissed, setGameOverDismissed] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [moveRewardToast, setMoveRewardToast] = useState<{
    id: number;
    reward: MoveReward;
  } | null>(null);
  const moveRewardTimerRef = useRef<number | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [uiPrefsReady, setUiPrefsReady] = useState(false);

  // Persist the visual/workspace preferences alongside the board session.
  // Restore first, then start writing, so the initial defaults never clobber
  // the saved values during a refresh.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(UI_PREFERENCES_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<{
            workspaceTab: "games" | "learning" | "board" | "aiLab" | "train";
            theme: "dark" | "light";
            soundMuted: boolean;
            showAnnotations: boolean;
            emotionMode: "auto" | "manual";
            gameOverDismissed: boolean;
            gameXpGained: number | null;
          }>;
          if (saved.workspaceTab === "games" || saved.workspaceTab === "board") {
            setWorkspaceTab("games");
          } else if (
            saved.workspaceTab === "learning" ||
            saved.workspaceTab === "aiLab" ||
            saved.workspaceTab === "train"
          ) {
            setWorkspaceTab("learning");
          }
          if (saved.theme === "dark" || saved.theme === "light") {
            setTheme(saved.theme);
          }
          if (typeof saved.soundMuted === "boolean") {
            setSoundMutedState(saved.soundMuted);
            setSoundMuted(saved.soundMuted);
          }
          if (typeof saved.showAnnotations === "boolean") {
            setShowAnnotations(saved.showAnnotations);
          }
          if (
            saved.emotionMode === "auto" ||
            saved.emotionMode === "manual"
          ) {
            setEmotionMode(saved.emotionMode);
          }
          if (typeof saved.gameOverDismissed === "boolean") {
            setGameOverDismissed(saved.gameOverDismissed);
          }
          if (
            typeof saved.gameXpGained === "number" ||
            saved.gameXpGained === null
          ) {
            setGameXpGained(saved.gameXpGained ?? null);
          }
        }
      } catch {
        // Storage unavailable — defaults remain in effect.
      }
      setUiPrefsReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!uiPrefsReady) return;
    try {
      window.localStorage.setItem(
        UI_PREFERENCES_KEY,
        JSON.stringify({
          workspaceTab,
          theme,
          soundMuted: soundMutedState,
          showAnnotations,
          emotionMode,
          gameOverDismissed,
          gameXpGained,
        }),
      );
    } catch {
      // Preferences are optional.
    }
  }, [
    uiPrefsReady,
    workspaceTab,
    theme,
    soundMutedState,
    showAnnotations,
    emotionMode,
    gameOverDismissed,
    gameXpGained,
  ]);

  const [chatInput, setChatInput] = useState("");
  const [chatDraftReady, setChatDraftReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(COACH_DRAFT_KEY);
        if (typeof saved === "string") setChatInput(saved);
      } catch {
        // Draft persistence is optional.
      }
      setChatDraftReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!chatDraftReady) return;
    try {
      window.localStorage.setItem(COACH_DRAFT_KEY, chatInput);
    } catch {
      // Draft persistence is optional.
    }
  }, [chatInput, chatDraftReady]);
  const [isCoachThinking, setIsCoachThinking] = useState(false);
  const [coachMode, setCoachMode] = useState<"groq" | "llm">("groq");
  const [coachReplyLang, setCoachReplyLang] = useState<"en" | "my">("en");
  const [coachLlmConnection, setCoachLlmConnection] =
    useState<"checking" | "connected" | "disconnected" | "disabled">("checking");
  const [coachLlmDetail, setCoachLlmDetail] = useState("Checking LLM health...");
  const [groqAvailable, setGroqAvailable] = useState(false);
  const [groqDetail, setGroqDetail] = useState("Checking Groq...");

  // Training profile (XP/level)
  const [trainProgress, setTrainProgress] = useState<PuzzleProgress>(emptyProgress);
  const [progressLoaded, setProgressLoaded] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setTrainProgress(loadProgress());
      setProgressLoaded(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!progressLoaded) return;
    saveProgress(trainProgress);
  }, [progressLoaded, trainProgress]);

  // Celebrate rewarding moves immediately; the XP is banked in the same tick.
  const handleMoveReward = useCallback((reward: MoveReward) => {
    setTrainProgress((previous) =>
      recordGreatMove(previous, reward.tier, reward.xp).progress,
    );
    setMoveRewardToast({ id: Date.now(), reward });
    if (moveRewardTimerRef.current) {
      window.clearTimeout(moveRewardTimerRef.current);
    }
    moveRewardTimerRef.current = window.setTimeout(
      () => setMoveRewardToast(null),
      3200,
    );
  }, []);
  useEffect(() => {
    return () => {
      if (moveRewardTimerRef.current) {
        window.clearTimeout(moveRewardTimerRef.current);
      }
    };
  }, []);

  // Replay state
  const [replayGameId, setReplayGameId] = useState("current");
  const [replayMoveIndex, setReplayMoveIndex] = useState(-1);
  const [replayStateReady, setReplayStateReady] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);
  const [replayAnimate, setReplayAnimate] = useState(true);
  const [currentReplayGame, setCurrentReplayGame] = useState<ReplayGame>({
    id: "current",
    label: "Current game",
    moves: [],
  });

  const {
    muted: coachAudioMuted,
    autoRead: coachAutoRead,
    status: coachAudioStatus,
    speak: speakCoachReply,
    stop: stopCoachReply,
    setMuted: setCoachAudioMuted,
    setAutoRead: setCoachAutoRead,
  } = useCoachAudio();

  // --- Gameplay telemetry (refs shared between page and hook) ---
  const botMoveAtRef = useRef(0);
  const playerSetbacksRef = useRef<number[]>([]);
  const lastEvalLossRef = useRef<{ loss: number; at: number } | null>(null);
  const lastPlayerEvalRef = useRef<number | null>(null);

  function getGameSignals(): Partial<GameSignals> {
    const now = Date.now();
    playerSetbacksRef.current = playerSetbacksRef.current.filter(
      (t) => now - t < SETBACK_WINDOW_MS,
    );
    const freshLoss =
      lastEvalLossRef.current &&
      now - lastEvalLossRef.current.at < EVAL_LOSS_FRESH_MS
        ? lastEvalLossRef.current.loss
        : null;
    return {
      thinkTimeMs:
        botMoveAtRef.current > 0 ? now - botMoveAtRef.current : null,
      lastMoveEvalLossCp: freshLoss,
      recentSetbacks: playerSetbacksRef.current.length,
      playerEvalCp: lastPlayerEvalRef.current,
    };
  }

  function clearGameplayTelemetry(): void {
    botMoveAtRef.current = 0;
    playerSetbacksRef.current = [];
    lastEvalLossRef.current = null;
    lastPlayerEvalRef.current = null;
  }

  // --- Emotion detection ---
  const {
    videoRef,
    emotion,
    setEmotion,
    emotionHistoryRef,
    emotionScores,
    emotionTimeline,
    latestFrame,
    latestFrameRef,
    faceCount,
  } = useEmotionDetection({
    activeTab,
    workspaceActive:
      workspaceTab === "games" &&
      (activeGame === "chess2d" || activeGame === "chess3d"),
    auto: emotionMode === "auto",
    onStatus: setCameraNotice,
    getGameSignals,
    // Multiplayer keeps the face pipeline alive in the 3D arena and borrows
    // the arena camera that hand tracking already opened.
    forceActive: multiplayerActive,
    externalStreamMode: multiplayerActive,
    externalStream: arenaStream,
  });

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "I am Sentio. I can coach your position, explain plans, and adapt engine strength based on your emotional state.",
    },
  ]);

  // --- Game hook ---
  const game = useChessGame(
    emotion,
    emotionMode,
    workspaceTab,
    activeTab,
    setWorkspaceTab,
    setChatMessages,
    getGameSignals,
    clearGameplayTelemetry,
    handleMoveReward,
  );

  const {
    gamePosition,
    selectedSquare,
    legalMoveTargets,
    pendingPromotion,
    gameOutcome,
    gameHydrated,
    gameStartFen,
    restoredGameOutcome,
    statusMessage,
    hintMove,
    isHintLoading,
    evaluation,
    isBotThinking,
    lastBotMove,
    liveAiMode,
    liveAiDepth,
    botRemark,
    engineProfile,
    openingName,
    canUndo,
    moveHistory,
    moveHistoryRef,
    chessRef,
    boardWrapRef,
    aiHandRef,
    liveAiTurnInFlightRef,
    setSelectedSquare,
    setLegalMoveTargets,
    setGamePosition,
    setGameOutcome,
    setStatusMessage,
    setLiveAiMode,
    setLiveAiDepth,
    setLiveAiAnimating,
    setSavedReplayGames,
    updateGameOutcome,
    triggerBotTurn,
    handleSquareClick,
    playCoachMoveWithHand,
    resignGame,
    offerDraw,
    resetGame,
    startTrainingGame,
    savedReplayGames,
    requestHint,
    undoMovePair,
    choosePromotion,
    applyMove,
    recordExternalPlayerMove,
    syncHistoryFromChess,
  } = game;

  // Human-vs-human 3D arena. The room socket is also the WebRTC signalling
  // relay; the camera stream comes from the arena so only one device capture
  // is ever open (hand tracking and face sharing share it).
  const multiplayer = useMultiplayer({
    localStream: arenaStream,
    onReady: handleMultiplayerReady,
    onRemoteMove: handleMultiplayerMove,
    onSync: handleMultiplayerSync,
    onReset: handleMultiplayerReset,
    onResign: handleMultiplayerResign,
    onRemoteEmote: handleRemoteEmote,
  });
  const {
    phase: multiplayerPhase,
    roomCode: multiplayerRoomCode,
    color: multiplayerColor,
    peerName: multiplayerPeerName,
    peerConnected: multiplayerPeerConnected,
    remoteStream: multiplayerRemoteStream,
    peerEmotion: multiplayerPeerEmotion,
    mediaState: multiplayerMediaState,
    error: multiplayerError,
    createRoom: createMultiplayerRoom,
    joinRoom: joinMultiplayerRoom,
    leaveRoom: leaveMultiplayerRoom,
    sendMove: sendMultiplayerMove,
    sendEmotion: sendMultiplayerEmotion,
    sendEmote: sendMultiplayerEmote,
    resetRoom: resetMultiplayerRoom,
    resign: resignMultiplayerMatch,
  } = multiplayer;

  // Restore the player's display name and honour invite links such as
  // /?mp=ABC234 by opening the lobby with the code already filled in. The
  // frame callback keeps this out of the render/effect critical path (the
  // repo uses the same pattern for other localStorage restores).
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setMultiplayerName(storedMultiplayerName());
      try {
        setAvatarStyles(
          parseAvatarStyles(window.localStorage.getItem(AVATAR_STORAGE_KEY)),
        );
      } catch {
        // Private mode — keep the defaults.
      }
      avatarStylesRestoredRef.current = true;
      const rawSix = new URLSearchParams(window.location.search).get("six");
      const sixCode = rawSix ? rawSix.trim().toUpperCase() : null;
      if (sixCode && isValidRaceRoomCode(sixCode)) {
        setWorkspaceTab("games");
        setActiveGame("racing");
        setSixInviteCode(sixCode);
        return;
      }
      const code = roomCodeFromSearch(window.location.search);
      if (code) {
        const targetGame = gameFromSearch(window.location.search);
        if (
          targetGame === "checkers" ||
          targetGame === "wand" ||
          targetGame === "pong" ||
          targetGame === "airHockey" ||
          targetGame === "badminton" ||
          targetGame === "racing"
        ) {
          setWorkspaceTab("games");
          setActiveGame(targetGame);
          setMultiplayerInviteCode(code);
        } else {
          setMultiplayerInviteCode(code);
          setMultiplayerLobbyOpen(true);
        }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Persist the selected avatars so a reload keeps the same cast. Wait until
  // the restore pass has run, otherwise the initial defaults would overwrite
  // the user's saved selection before it is read.
  useEffect(() => {
    if (!avatarStylesRestoredRef.current) return;
    try {
      window.localStorage.setItem(
        AVATAR_STORAGE_KEY,
        JSON.stringify(avatarStyles),
      );
    } catch {
      // Storage can be unavailable in private mode.
    }
  }, [avatarStyles]);

  // Share the local emotion with the opponent whenever it changes. The hook
  // throttles and only sends while the peer is connected.
  useEffect(() => {
    if (!multiplayerActive) return;
    sendMultiplayerEmotion(
      emotion,
      emotionScores ? { ...emotionScores } : null,
    );
  }, [
    emotion,
    emotionScores,
    multiplayerActive,
    sendMultiplayerEmotion,
  ]);

  // Remote emote bubbles are transient. A timeout is fine here (it is not a
  // synchronous effect update) and survives the arena remounting.
  useEffect(() => {
    if (!remoteEmote) return;
    const timer = window.setTimeout(() => setRemoteEmote(null), 3200);
    return () => window.clearTimeout(timer);
  }, [remoteEmote]);

  // A closed room or unrecoverable socket failure drops the player back to
  // the solo arena so the board never freezes on an absent opponent. Defer
  // the state changes one frame to avoid cascading renders from the socket
  // callback that flips the phase.
  useEffect(() => {
    if (!multiplayerActive || multiplayerPhase !== "error") return;
    const frame = window.requestAnimationFrame(() => {
      const message = multiplayerError ?? "Multiplayer disconnected.";
      leaveMultiplayerRoom();
      setMultiplayerActive(false);
      setMultiplayerResignedBy(null);
      setRemoteEmote(null);
      setStatusMessage(message);
      resetGame();
    });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiplayerPhase, multiplayerActive]);

  // --- Multiplayer handlers ---

  // Fired by the room socket once both seats are filled (or after a
  // reconnect). This is an event callback, not an effect, so it can safely
  // move the page into the arena with a single synchronous batch of updates.
  function handleMultiplayerReady(fen: string): void {
    // Cancel any solo bot request that could otherwise commit a move into the
    // shared board after the server position has been applied.
    resetGame();
    liveAiTurnInFlightRef.current = false;
    setLiveAiAnimating(false);
    setMultiplayerActive(true);
    setMultiplayerLobbyOpen(false);
    setMultiplayerInviteCode(null);
    setLiveAiMode("off");
    setWorkspaceTab("games");
    setActiveGame("chess3d");
    setActiveTab("3d");
    setMultiplayerResignedBy(null);
    setRemoteEmote(null);
    try {
      chessRef.current.load(fen);
    } catch {
      // Keep the current position if the server sent something unexpected.
    }
    const nextFen = chessRef.current.fen();
    setGamePosition(nextFen);
    syncHistoryFromChess();
    updateGameOutcome(chessRef.current);
    setStatusMessage(
      "Multiplayer match — you control your own pieces with your hand.",
    );
  }

  function handleRemoteEmote(kind: string): void {
    const meta = humanEmoteMeta(kind);
    if (!meta) return;
    setRemoteEmote({
      kind: meta.id,
      emoji: meta.emoji,
      label: meta.label,
      at: Date.now(),
    });
  }

  function handleLocalEmote(kind: HumanEmoteKind): void {
    if (multiplayerActive) sendMultiplayerEmote(kind);
  }

  function handleOpenMultiplayer(): void {
    setMultiplayerInviteCode(null);
    setMultiplayerLobbyOpen(true);
  }

  function handleCloseMultiplayerLobby(): void {
    leaveMultiplayerRoom();
    setMultiplayerLobbyOpen(false);
    setMultiplayerInviteCode(null);
  }

  function handleExitMultiplayerMatch(): void {
    leaveMultiplayerRoom();
    setMultiplayerActive(false);
    setMultiplayerLobbyOpen(false);
    setMultiplayerInviteCode(null);
    setMultiplayerResignedBy(null);
    setRemoteEmote(null);
    setArenaStream(null);
    resetGame();
    setStatusMessage("Left the multiplayer match.");
  }

  function handleMultiplayerLocalResign(): void {
    if (!multiplayerActive) {
      resignGame();
      return;
    }
    setMultiplayerResignedBy(multiplayerColor ?? "w");
    resignMultiplayerMatch();
    resignGame();
    setStatusMessage("You resigned. Your opponent wins.");
  }

  function handleMultiplayerMove(message: {
    uci: string;
    san: string;
    fen: string;
    by: PlayerColor;
  }): void {
    if (!multiplayerActive) return;
    const chess = chessRef.current;
    if (chess.fen() === message.fen) return;

    const from = message.uci.slice(0, 2);
    const to = message.uci.slice(2, 4);
    const promotion = message.uci.length === 5 ? message.uci[4] : undefined;
    let applied = false;
    try {
      applied = Boolean(chess.move({ from, to, promotion }));
    } catch {
      applied = false;
    }

    if (!applied || chess.fen() !== message.fen) {
      try {
        chess.load(message.fen);
      } catch {
        return;
      }
      setGamePosition(chess.fen());
      syncHistoryFromChess();
    } else {
      recordExternalPlayerMove();
    }
    const finished = updateGameOutcome(chess);
    if (!finished) setStatusMessage(`Opponent played ${message.san}.`);
  }

  function handleMultiplayerSync(fen: string, message?: string): void {
    const chess = chessRef.current;
    try {
      chess.load(fen);
    } catch {
      return;
    }
    setGamePosition(chess.fen());
    syncHistoryFromChess();
    updateGameOutcome(chess);
    if (message) setStatusMessage(message);
  }

  function handleMultiplayerReset(fen: string): void {
    resetGame();
    const chess = chessRef.current;
    if (fen && chess.fen() !== fen) {
      try {
        chess.load(fen);
      } catch {
        // Fall back to the standard start position from resetGame().
      }
    }
    setGamePosition(chess.fen());
    syncHistoryFromChess();
    updateGameOutcome(chess);
    setMultiplayerResignedBy(null);
    setStatusMessage("Rematch — new game.");
  }

  function handleMultiplayerResign(by: PlayerColor): void {
    setMultiplayerResignedBy(by);
    setGameOutcome("resigned");
    setStatusMessage(
      by === multiplayerColor
        ? "You resigned."
        : "Opponent resigned — you win!",
    );
  }

  // Restore persisted replay games once on mount
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(REPLAY_GAMES_KEY);
        if (saved) setSavedReplayGames(JSON.parse(saved) as ReplayGame[]);
      } catch {
        // Ignore corrupted replay storage.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Persist replay games whenever they change.
  useEffect(() => {
    try {
      window.localStorage.setItem(REPLAY_GAMES_KEY, JSON.stringify(savedReplayGames));
    } catch {
      // Storage unavailable; replays stay in-memory for this session.
    }
  }, [savedReplayGames]);

  // Restore the replay selection/step after a refresh. Playback itself stays
  // paused so a reload never starts moving pieces unexpectedly.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(REPLAY_STATE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as {
            gameId?: string;
            moveIndex?: number;
          };
          if (typeof saved.gameId === "string") {
            setReplayGameId(saved.gameId);
          }
          if (typeof saved.moveIndex === "number") {
            setReplayMoveIndex(saved.moveIndex);
          }
        }
      } catch {
        // Ignore corrupt replay state.
      }
      setReplayStateReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!replayStateReady) return;
    try {
      window.localStorage.setItem(
        REPLAY_STATE_KEY,
        JSON.stringify({ gameId: replayGameId, moveIndex: replayMoveIndex }),
      );
    } catch {
      // Replay-state persistence is optional.
    }
  }, [replayGameId, replayMoveIndex, replayStateReady]);
  useEffect(() => {
    if (!replayStateReady) return;
    const frame = window.requestAnimationFrame(() => {
      const allGames = [currentReplayGame, ...savedReplayGames];
      const active = allGames.find((candidate) => candidate.id === replayGameId);
      if (!active) {
        if (replayGameId !== "current") {
          setReplayGameId("current");
          setReplayMoveIndex(-1);
        }
      } else if (
        active.moves.length > 0 &&
        replayMoveIndex > active.moves.length - 1
      ) {
        setReplayMoveIndex(active.moves.length - 1);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    currentReplayGame,
    savedReplayGames,
    replayGameId,
    replayMoveIndex,
    replayStateReady,
  ]);

  // Auto-read latest coach reply aloud
  const lastSpokenRef = useRef<string>("");
  const [chatReady, setChatReady] = useState(false);

  // Restore the coach conversation after refresh. The latest assistant reply is
  // marked as already spoken so a reload does not unexpectedly play audio.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as ChatMessage[];
          if (Array.isArray(saved) && saved.length > 0) {
            const recent = saved.slice(-50);
            setChatMessages(recent);
            const lastAssistant = [...recent]
              .reverse()
              .find((message) => message.role === "assistant");
            if (lastAssistant) lastSpokenRef.current = lastAssistant.id;
          }
        }
      } catch {
        // Keep the welcome message if stored chat is corrupt.
      }
      setChatReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!chatReady) return;
    try {
      window.localStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify(chatMessages.slice(-50)),
      );
    } catch {
      // Chat persistence is optional.
    }
  }, [chatMessages, chatReady]);

  useEffect(() => {
    if (!coachAutoRead || coachAudioMuted) return;
    const latest = chatMessages[chatMessages.length - 1];
    if (
      latest &&
      latest.role === "assistant" &&
      latest.id !== "welcome" &&
      !latest.id.startsWith("assistant-error-") &&
      latest.id !== lastSpokenRef.current
    ) {
      lastSpokenRef.current = latest.id;
      void speakCoachReply(latest.id, latest.content);
    }
  }, [chatMessages, coachAutoRead, coachAudioMuted, speakCoachReply]);

  // Coach health check
  useEffect(() => {
    let active = true;

    async function refreshCoachHealth() {
      try {
        const response = await fetch(COACH_API_URL, {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Health endpoint failed (${response.status}).`);
        }

        const data = (await response.json()) as {
          enabled: boolean;
          connected: boolean;
          detail: string;
          model: string;
          groq?: {
            available: boolean;
            detail: string;
            model: string;
          };
        };

        if (!active) return;

        setGroqAvailable(data.groq?.available ?? false);
        setGroqDetail(
          data.groq?.available
            ? `Groq: ${data.groq.model}`
            : (data.groq?.detail ?? "Groq unavailable."),
        );

        if (!data.enabled) {
          setCoachLlmConnection("disabled");
          setCoachLlmDetail(data.detail);
          return;
        }

        setCoachLlmConnection(data.connected ? "connected" : "disconnected");
        setCoachLlmDetail(`${data.detail} Model: ${data.model}`);
      } catch (error) {
        if (!active) return;
        setCoachLlmConnection("disconnected");
        setCoachLlmDetail(
          error instanceof Error
            ? error.message
            : "Could not check LLM connection.",
        );
      }
    }

    void refreshCoachHealth();
    const intervalId = window.setInterval(() => {
      void refreshCoachHealth();
    }, 10000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  // --- Replay UI helpers ---
  function setReplayBoard(
    game: ReplayGame,
    targetIndex: number,
    animateMove: boolean,
  ) {
    const board = new Chess();
    const boundedIndex = Math.max(
      -1,
      Math.min(targetIndex, game.moves.length - 1),
    );
    const movesToApply = game.moves.slice(0, boundedIndex + 1);
    for (const move of movesToApply) {
      board.move({
        from: move.from as Square,
        to: move.to as Square,
        promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
      });
    }
    if (!animateMove) {
      chessRef.current = board;
      setGamePosition(board.fen());
      setReplayMoveIndex(boundedIndex);
      setReplayBusy(false);
      setReplayAnimate(false);
      return;
    }
    const move = game.moves[boundedIndex];
    if (!move) return;
    const before = new Chess();
    for (const previous of game.moves.slice(0, boundedIndex)) {
      before.move({
        from: previous.from as Square,
        to: previous.to as Square,
        promotion: previous.promotion as "q" | "r" | "b" | "n" | undefined,
      });
    }
    const animatedBoard = new Chess(before.fen());
    const applied = animatedBoard.move({
      from: move.from as Square,
      to: move.to as Square,
      promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
    });
    if (!applied) return;
    chessRef.current = animatedBoard;
    setReplayMoveIndex(boundedIndex);
    setReplayBusy(true);
    setReplayAnimate(true);
    setGamePosition(animatedBoard.fen());
    setStatusMessage(`Replay: ${applied.san}`);
  }

  function selectReplayGame(gameId: string) {
    const allReplayGames = [currentReplayGame, ...savedReplayGames];
    const game = allReplayGames.find((candidate) => candidate.id === gameId);
    if (!game) return;
    setReplayGameId(gameId);
    setReplayPlaying(false);
    setReplayBusy(false);
    setReplayAnimate(false);
    setReplayBoard(game, -1, false);
  }

  function stepReplay(direction: -1 | 1) {
    const allReplayGames = [currentReplayGame, ...savedReplayGames];
    const activeReplayGame = allReplayGames.find((g) => g.id === replayGameId) ?? allReplayGames[0];
    if (!activeReplayGame || replayBusy) return;
    const nextIndex = replayMoveIndex + direction;
    if (direction === 1 && nextIndex >= activeReplayGame.moves.length) {
      setReplayPlaying(false);
      return;
    }
    if (direction === 1) setReplayBoard(activeReplayGame, nextIndex, true);
    else setReplayBoard(activeReplayGame, nextIndex, false);
  }

  // Replay board stepping effect
  useEffect(() => {
    const replayActive = activeTab === "replay";
    if (
      !replayActive ||
      !replayPlaying ||
      replayBusy ||
      !currentReplayGame ||
      replayMoveIndex >= currentReplayGame.moves.length - 1
    ) {
      return;
    }
    const timer = window.setTimeout(() => stepReplay(1), 980);
    return () => window.clearTimeout(timer);
  }, [activeTab, replayPlaying, replayBusy, currentReplayGame, replayMoveIndex]);

  // Sync currentReplayGame when viewing "current"
  useEffect(() => {
    if (replayGameId === "current") {
      setCurrentReplayGame({
        id: "current",
        label: "Current game",
        startFen: gameStartFen,
        moves: serializeReplayMoves(moveHistoryRef.current),
      });
    }
  }, [gamePosition, replayGameId, activeTab, moveHistoryRef, gameStartFen]);

  function handleBoardTouchEndCapture(event: React.TouchEvent<HTMLDivElement>) {
    if (!event.cancelable) {
      event.stopPropagation();
    }
  }

  async function handleAskCoach(
    now: number,
    options?: { question?: string; source?: "typed" | "voice-coach" },
  ) {
    const source = options?.source ?? "typed";
    const question = (options?.question ?? chatInput).trim();
    if (!question || isCoachThinking) return;

    const userMessage: ChatMessage = {
      id: `user-${now}`,
      role: "user",
      content: question,
    };

    setChatMessages((previous) => [...previous, userMessage]);
    setChatInput("");

    try {
      setIsCoachThinking(true);
      const response = await fetch(COACH_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fen: chessRef.current.fen(),
          emotion,
          recentEmotions: emotionHistoryRef.current,
          question,
          mode: coachMode,
          ...(source === "voice-coach"
            ? {
                responseLanguage: "my",
                inputLanguage: "my",
                source: "voice-coach",
              }
            : coachReplyLang === "my"
              ? { responseLanguage: "my" }
              : {}),
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          detail?: string;
        } | null;
        throw new Error(data?.detail ?? "Coach service unavailable.");
      }

      const data = (await response.json()) as {
        message: string;
        suggestions?: string[];
        bestMove?: { uci: string; san: string } | null;
      };

      const coachMessage: ChatMessage = {
        id: `assistant-${now}`,
        role: "assistant",
        bestMove: data.bestMove ?? undefined,
        content: `${data.message}${
          data.suggestions?.length ? `\n${data.suggestions.join("\n")}` : ""
        }`,
      };
      if (
        data.bestMove &&
        questionWantsMove(question) &&
        chessRef.current.turn() === "w" &&
        gameOutcome === "active"
      ) {
        coachMessage.playedByCoach = true;
      }
      setChatMessages((previous) => [...previous, coachMessage]);
      if (coachMessage.playedByCoach && data.bestMove) {
        playCoachMoveWithHand(data.bestMove.uci);
      }
    } catch (error) {
      const coachError: ChatMessage = {
        id: `assistant-error-${now}`,
        role: "assistant",
        content:
          error instanceof Error
            ? error.message
            : "Coach service is currently unavailable.",
      };
      setChatMessages((previous) => [...previous, coachError]);
    } finally {
      setIsCoachThinking(false);
    }
  }

  const hintSquareStyles: Record<string, Record<string, string>> = hintMove
    ? {
        [hintMove.from]: {
          boxShadow: "inset 0 0 0 4px rgba(251, 191, 36, 0.85)",
        },
        [hintMove.to]: {
          boxShadow: "inset 0 0 0 4px rgba(251, 191, 36, 0.85)",
          background:
            "radial-gradient(circle, rgba(251,191,36,0.5) 30%, transparent 30%)",
        },
      }
    : {};

  const lastAnnotatedMove =
    showAnnotations && moveHistory.length > 0
      ? moveHistory[moveHistory.length - 1]
      : null;
  const lastMoveColor = lastAnnotatedMove
    ? colorForProvenance(lastAnnotatedMove.provenance)
    : null;
  const lastMoveLabel = lastAnnotatedMove
    ? provenanceSummary(lastAnnotatedMove.provenance)
    : null;
  const provenanceSquareStyles =
    lastMoveColor && lastAnnotatedMove
      ? {
          [lastAnnotatedMove.from]: {
            backgroundColor: `${lastMoveColor.hex}44`,
          },
          [lastAnnotatedMove.to]: {
            boxShadow: `inset 0 0 0 3px ${lastMoveColor.hex}`,
          },
        }
      : {};
  const provenanceArrows =
    lastMoveColor && lastAnnotatedMove
      ? [
          {
            startSquare: lastAnnotatedMove.from,
            endSquare: lastAnnotatedMove.to,
            color: lastMoveColor.hex,
          },
        ]
      : [];

  const customSquareStyles = {
    ...hintSquareStyles,
    ...provenanceSquareStyles,
    ...(selectedSquare
      ? {
          [selectedSquare]: { backgroundColor: "rgba(245, 158, 11, 0.45)" },
          ...Object.fromEntries(
            legalMoveTargets.map(({ square: sq, isCapture }) => {
              if (isCapture) {
                return [
                  sq,
                  {
                    boxShadow: "inset 0 0 0 4px rgba(239,68,68,0.5)",
                    borderRadius: "0",
                  },
                ];
              }
              return [
                sq,
                {
                  background:
                    "radial-gradient(circle, rgba(34,197,94,0.5) 25%, transparent 25%)",
                },
              ];
            }),
          ),
        }
      : {}),
  };

  const chessboardOptions: ChessboardOptions = {
    id: "sentio-engine-board",
    position: gamePosition,
    onSquareClick: ({ square }) => {
      handleSquareClick(square, Date.now());
    },
    onPieceClick: ({ square }) => {
      if (square) handleSquareClick(square, Date.now());
    },
    onPieceDrop: ({ sourceSquare, targetSquare }) => {
      if (!targetSquare) return false;
      const chess = chessRef.current;
      if (chess.turn() !== "w") return false;

      const now = Date.now();
      return applyMove(sourceSquare, targetSquare, now);
    },
    squareStyles: customSquareStyles,
    arrows: provenanceArrows,
    pieces: CHESSCOM_PIECES,
    allowDragging: gameOutcome === "active",
    animationDurationInMs: 200,
    showNotation: true,
    darkSquareStyle: { backgroundColor: "var(--sentio-board-dark)" },
    lightSquareStyle: { backgroundColor: "var(--sentio-board-light)" },
    darkSquareNotationStyle: {
      color: "#ebecd0",
      fontSize: "11px",
      opacity: 0.65,
    },
    lightSquareNotationStyle: {
      color: "#4a6741",
      fontSize: "11px",
      opacity: 0.65,
    },
    boardStyle: {
      touchAction: "none",
      borderRadius: "6px",
      overflow: "hidden",
      cursor: "grab",
    },
    draggingPieceStyle: {
      cursor: "grabbing",
    },
    dropSquareStyle: {
      boxShadow: "inset 0 0 0 4px rgba(251,191,36,0.6)",
    },
  };

  // In the solo arena the human is White; in multiplayer the server assigns a
  // side, so win/loss must be read relative to that colour.
  const localPlayerColor: PlayerColor = multiplayerActive
    ? (multiplayerColor ?? "w")
    : "w";
  const matedColor =
    gameOutcome === "checkmate" ? gamePosition.split(" ")[1] : null;
  const playerWon =
    gameOutcome === "checkmate" &&
    matedColor !== null &&
    matedColor !== localPlayerColor;
  const multiplayerResignWin =
    multiplayerActive &&
    multiplayerResignedBy !== null &&
    multiplayerResignedBy !== localPlayerColor;
  const gameResultKind: GameResult | null =
    gameOutcome === "checkmate"
      ? playerWon
        ? "win"
        : "loss"
      : gameOutcome === "stalemate" || gameOutcome === "draw"
        ? "draw"
        : gameOutcome === "resigned"
          ? multiplayerActive
            ? multiplayerResignWin
              ? "win"
              : "loss"
            : "resign"
          : null;
  const gameResultText =
    gameResultKind === "win"
      ? "You Win!"
      : gameResultKind === "loss"
        ? multiplayerActive && multiplayerResignedBy === localPlayerColor
          ? "You Resigned"
          : "You Lose"
        : gameResultKind === "draw"
          ? gameOutcome === "stalemate"
            ? "Stalemate - Draw"
            : "Draw"
          : gameResultKind === "resign"
            ? "You Resigned"
            : null;

  // A finished game restored from storage already paid out its result XP.
  // Mark it handled once, before the award effect below can see it.
  useEffect(() => {
    if (!gameHydrated || restoredResultHandledRef.current) return;
    restoredResultHandledRef.current = true;
    if (restoredGameOutcome && restoredGameOutcome !== "active") {
      gameXpAwardedRef.current = true;
    }
  }, [gameHydrated, restoredGameOutcome]);

  // Bank the result once per finished game.
  useEffect(() => {
    if (!gameResultKind || gameXpAwardedRef.current) return;
    gameXpAwardedRef.current = true;
    const outcome = recordGameResult(trainProgress, gameResultKind);
    setTrainProgress(outcome.progress);
    saveProgress(outcome.progress);
    setGameXpGained(outcome.xpGained);
  }, [gameResultKind, trainProgress]);

  // Reset result state when a fresh game begins. Wait for session hydration so
  // the initial "active" default cannot clear a restored dismissed result.
  useEffect(() => {
    if (!gameHydrated || gameOutcome !== "active") return;
    gameXpAwardedRef.current = false;
    const id = requestAnimationFrame(() => {
      setGameXpGained(null);
      setGameOverDismissed(false);
      setMoveRewardToast(null);
    });
    return () => cancelAnimationFrame(id);
  }, [gameOutcome, gameHydrated]);

  function openGameReview() {
    setGameOverDismissed(true);
    setReviewOpen(true);
  }

  const reviewGames: ReviewableGame[] = [
    {
      id: "current",
      label: "Current game",
      startFen: gameStartFen,
      moves: moveHistory,
    },
    ...savedReplayGames,
  ];

  function playLogicianMove(uci: string) {
    if (uci.length < 4) return;
    applyMove(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, Date.now());
  }

  function exportPgn() {
    const pgn = chessRef.current.pgn();
    if (!pgn) {
      setStatusMessage("No moves to export yet.");
      return;
    }
    const blob = new Blob([pgn], { type: "application/x-chess-pgn" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `sentio-game-${Date.now()}.pgn`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatusMessage("PGN downloaded.");
  }

  function handleStartGame(game: PlayableGameId) {
    setWorkspaceTab("games");
    setActiveGame(game);
    if (game === "chess3d") {
      setActiveTab("3d");
    } else if (game === "chess2d" && (activeTab === "3d" || activeTab === "replay")) {
      setActiveTab("coach");
    }
  }

  function handleSwitchGame() {
    if (multiplayerActive) handleExitMultiplayerMatch();
    liveAiTurnInFlightRef.current = false;
    setLiveAiMode("off");
    setLiveAiAnimating(false);
    setReplayPlaying(false);
    setReplayBusy(false);
    if (activeTab === "3d" || activeTab === "replay") {
      setActiveTab("coach");
    }
    setActiveGame(null);
    setWorkspaceTab("games");
  }

  const isChessActive =
    workspaceTab === "games" &&
    (activeGame === "chess2d" || activeGame === "chess3d");
  // The game library and the five hand-controlled minigames are full-bleed
  // console experiences with their own top bars. Chess and the Learning Lab
  // keep the shared app chrome (emotion/engine controls).
  const isFullBleed = workspaceTab === "games" && !isChessActive;

  return (
    <main
      className={`flex h-[100dvh] min-h-0 w-full flex-col overflow-y-auto sentio-bg transition-colors duration-300 lg:flex-row lg:overflow-hidden ${theme === "light" ? "light text-foreground" : "text-zinc-100"}`}
    >
      <section
        className={`flex min-w-0 flex-col ${
          isFullBleed ? "min-h-0 flex-1" : "lg:min-h-0 lg:flex-1"
        }`}
      >
        {!isFullBleed && (
          <TopBar
            workspaceTab={workspaceTab}
            setWorkspaceTab={setWorkspaceTab}
            activeGameLabel={activeGame ? GAME_LABELS[activeGame] : null}
            onSwitchGame={activeGame ? handleSwitchGame : undefined}
            showChessControls
            emotionMode={emotionMode}
            setEmotionMode={setEmotionMode}
            emotion={emotion}
            setEmotion={setEmotion}
            engineProfile={engineProfile}
            soundMuted={soundMutedState}
            setSoundMuted={(muted: boolean) => {
              setSoundMutedState(muted);
              setSoundMuted(muted);
            }}
            theme={theme}
            setTheme={setTheme}
            isBotThinking={isBotThinking}
            trainProgress={trainProgress}
            progressLoaded={progressLoaded}
          />
        )}

        {workspaceTab === "learning" ? (
          <LearningLabWorkspace
            gamePosition={gamePosition}
            isBotThinking={isBotThinking}
            lastBotMove={lastBotMove}
            emotion={emotion}
            theme={theme}
            trainProgress={trainProgress}
            onProgressUpdate={setTrainProgress}
            onPlayFromPosition={(fen) => {
              startTrainingGame(fen);
              setActiveGame("chess2d");
              setActiveTab("game");
            }}
            onPlayPrologMove={playLogicianMove}
            canPlayPrologMove={
              gameOutcome === "active" &&
              !isBotThinking &&
              gamePosition.split(" ")[1] === "w"
            }
          />
        ) : activeGame === null ? (
          <GameHub
            onStartGame={handleStartGame}
            onOpenLearningLab={() => setWorkspaceTab("learning")}
            theme={theme}
            setTheme={setTheme}
            soundMuted={soundMutedState}
            setSoundMuted={(muted: boolean) => {
              setSoundMutedState(muted);
              setSoundMuted(muted);
            }}
          />
        ) : activeGame === "checkers" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <CheckersPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
            />
          </div>
        ) : activeGame === "oddParts" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <OddPartsPage onExit={() => setActiveGame(null)} />
          </div>
        ) : activeGame === "wand" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <WandPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
            />
          </div>
        ) : activeGame === "pong" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <PingPongPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
            />
          </div>
        ) : activeGame === "airHockey" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <AirHockeyPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
            />
          </div>
        ) : activeGame === "badminton" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <BadmintonPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
            />
          </div>
        ) : activeGame === "racing" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <RacingPage
              onExit={() => setActiveGame(null)}
              initialInviteCode={multiplayerInviteCode}
              onInviteCodeConsumed={() => setMultiplayerInviteCode(null)}
              initialSixCode={sixInviteCode}
              onSixCodeConsumed={() => setSixInviteCode(null)}
            />
          </div>
        ) : (
          <BoardWorkspace
            evaluation={evaluation}
            chessboardOptions={chessboardOptions}
            boardWrapRef={boardWrapRef}
            aiHandRef={aiHandRef}
            pendingPromotion={pendingPromotion}
            choosePromotion={choosePromotion}
            videoRef={videoRef}
            emotion={emotion}
            emotionScores={emotionScores}
            emotionTimeline={emotionTimeline}
            emotionMode={emotionMode}
            botRemark={botRemark}
            handleBoardTouchEndCapture={handleBoardTouchEndCapture}
            latestFrame={latestFrame}
            latestFrameRef={latestFrameRef}
            faceCount={faceCount}
            cameraNotice={cameraNotice}
            showAnnotations={showAnnotations}
            setShowAnnotations={setShowAnnotations}
            lastMoveColor={lastMoveColor}
            lastMoveLabel={lastMoveLabel}
          />
        )}
      </section>

      {isChessActive ? (
        <ControllerPanel
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          workspaceTab={workspaceTab}
          setWorkspaceTab={setWorkspaceTab}
          chessRef={chessRef}
          gamePosition={gamePosition}
          gameOutcome={gameOutcome}
          statusMessage={statusMessage}
          engineProfile={engineProfile}
          isBotThinking={isBotThinking}
          openingName={openingName}
          canUndo={canUndo}
          moves={moveHistory}
          isHintLoading={isHintLoading}
          requestHint={requestHint}
          undoMovePair={undoMovePair}
          resetGame={resetGame}
          exportPgn={exportPgn}
          setStatusMessage={setStatusMessage}
          chatMessages={chatMessages}
          chatInput={chatInput}
          setChatInput={setChatInput}
          isCoachThinking={isCoachThinking}
          coachMode={coachMode}
          setCoachMode={setCoachMode}
          coachReplyLang={coachReplyLang}
          setCoachReplyLang={setCoachReplyLang}
          coachLlmConnection={coachLlmConnection}
          coachLlmDetail={coachLlmDetail}
          groqAvailable={groqAvailable}
          groqDetail={groqDetail}
          handleAskCoach={handleAskCoach}
          coachAudioMuted={coachAudioMuted}
          coachAutoRead={coachAutoRead}
          coachAudioStatus={coachAudioStatus}
          speakCoachReply={speakCoachReply}
          stopCoachReply={stopCoachReply}
          setCoachAudioMuted={setCoachAudioMuted}
          setCoachAutoRead={setCoachAutoRead}
          onSpeechMoveExecuted={() => {
            syncHistoryFromChess();
            const nextFen = chessRef.current.fen();
            setGamePosition(nextFen);
            setSelectedSquare(null);
            setLegalMoveTargets([]);
            updateGameOutcome(chessRef.current);
            if (
              chessRef.current.turn() === "b" &&
              !chessRef.current.isGameOver()
            ) {
              void triggerBotTurn(nextFen);
            }
          }}
          onPlayBookMove={playLogicianMove}
          onResign={resignGame}
          onOfferDraw={offerDraw}
          onReviewGame={openGameReview}
        />
      ) : null}

      {isChessActive && gameResultText && !gameOverDismissed && (
        <GameOverOverlay
          resultText={gameResultText}
          xpGained={gameXpGained}
          onPlayAgain={
            multiplayerActive ? resetMultiplayerRoom : resetGame
          }
          onDismiss={() => setGameOverDismissed(true)}
          onReview={moveHistory.length > 0 ? openGameReview : undefined}
          onTrain={() => {
            if (multiplayerActive) handleExitMultiplayerMatch();
            setGameOverDismissed(true);
            setWorkspaceTab("learning");
          }}
        />
      )}

      {reviewOpen && (
        <GameReview
          games={reviewGames}
          initialGameId="current"
          onClose={() => setReviewOpen(false)}
        />
      )}

      {moveRewardToast && (
        <MoveRewardToast
          key={moveRewardToast.id}
          reward={moveRewardToast.reward}
        />
      )}

      {isChessActive &&
        (activeTab === "3d" || activeTab === "replay") && (
          <div className="fixed inset-0 z-50">
            <Simulation3D
              key={`${
                multiplayerActive
                  ? `multiplayer-${multiplayerColor ?? "w"}`
                  : "solo"
              }-${avatarStyles.player}-${avatarStyles.opponent}`}
              chessRef={chessRef}
              playerColor={multiplayerActive ? (multiplayerColor ?? "w") : "w"}
              multiplayerActive={multiplayerActive}
              avatarStyles={avatarStyles}
              inputLocked={
                (multiplayerLobbyOpen && !multiplayerActive) ||
                avatarStudioOpen
              }
              gamePosition={gamePosition}
              gameResult={gameResultKind}
              onResign={handleMultiplayerLocalResign}
              theme={theme}
              onOpenMultiplayer={
                multiplayerActive ? undefined : handleOpenMultiplayer
              }
              onOpenAvatarStudio={() => setAvatarStudioOpen(true)}
              onLocalEmote={handleLocalEmote}
              onCameraStream={setArenaStream}
              onMoveExecuted={() => {
                const nextFen = recordExternalPlayerMove();
                if (!nextFen) return;
                updateGameOutcome(chessRef.current);
                if (multiplayerActive) {
                  const last = chessRef.current
                    .history({ verbose: true })
                    .at(-1);
                  if (last) sendMultiplayerMove(moveToUci(last));
                  return;
                }
                if (
                  chessRef.current.turn() === "b" &&
                  !chessRef.current.isGameOver()
                ) {
                  void triggerBotTurn(nextFen);
                }
              }}
              setStatusMessage={setStatusMessage}
              liveAiMode={liveAiMode}
              liveAiDepth={liveAiDepth}
              onLiveAiModeChange={(mode) => {
                liveAiTurnInFlightRef.current = false;
                setLiveAiMode(mode);
                if (mode === "off") setLiveAiAnimating(false);
              }}
              onLiveAiDepthChange={setLiveAiDepth}
              replayActive={activeTab === "replay"}
              replayGames={[currentReplayGame, ...savedReplayGames]}
              replayGameId={replayGameId}
              replayMoveIndex={replayMoveIndex}
              replayPlaying={replayPlaying}
              replayBusy={replayBusy}
              replayAnimate={replayAnimate}
              onReplaySelect={selectReplayGame}
              onReplayStep={stepReplay}
              onReplayPlayingChange={setReplayPlaying}
              progress={{
                xp: trainProgress.xp,
                level: levelFromXp(trainProgress.xp),
              }}
              onAnimationStateChange={(animating) => {
                liveAiTurnInFlightRef.current = animating;
                setLiveAiAnimating(animating);
                if (activeTab === "replay") setReplayBusy(animating);
              }}
              onExit={() => {
                setAvatarStudioOpen(false);
                if (multiplayerActive) handleExitMultiplayerMatch();
                liveAiTurnInFlightRef.current = false;
                setLiveAiMode("off");
                setLiveAiAnimating(false);
                setReplayPlaying(false);
                setReplayBusy(false);
                setReplayGameId("current");
                if (activeGame === "chess3d" && activeTab === "3d") {
                  setActiveGame(null);
                }
                setActiveTab("coach");
              }}
            />
          </div>
        )}

      <MultiplayerLobby
        open={multiplayerLobbyOpen}
        initialCode={multiplayerInviteCode}
        phase={multiplayerPhase}
        roomCode={multiplayerRoomCode}
        color={multiplayerColor}
        peerName={multiplayerPeerName}
        error={multiplayerError}
        defaultName={multiplayerName}
        onCreate={createMultiplayerRoom}
        onJoin={joinMultiplayerRoom}
        onLeave={handleCloseMultiplayerLobby}
        onClose={handleCloseMultiplayerLobby}
      />

      <AvatarStudio
        open={avatarStudioOpen}
        styles={avatarStyles}
        onChange={setAvatarStyles}
        onClose={() => setAvatarStudioOpen(false)}
        multiplayerActive={multiplayerActive}
      />

      {multiplayerActive && (
        <OpponentCam
          roomCode={multiplayerRoomCode}
          color={multiplayerColor}
          peerName={multiplayerPeerName}
          connected={multiplayerPeerConnected}
          remoteStream={multiplayerRemoteStream}
          emotion={multiplayerPeerEmotion}
          mediaState={multiplayerMediaState}
          gameResult={gameResultKind}
          emote={remoteEmote}
          onLeave={handleExitMultiplayerMatch}
          onRematch={resetMultiplayerRoom}
        />
      )}
    </main>
  );
}
