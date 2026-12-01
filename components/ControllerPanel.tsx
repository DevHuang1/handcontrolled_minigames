"use client";

import { useEffect, useRef, useState } from "react";
import { detectScriptLanguage } from "@/lib/burmese";
import dynamic from "next/dynamic";
import type { Chess } from "chess.js";
import type { ChatMessage, CoachLlmConnection, EngineProfile } from "@/lib/gameTypes";
import { useSidebarPreferences, type SidebarTab } from "@/hooks/useSidebarPreferences";
import { SIDEBAR_TABS, sidebarTabMeta } from "@/lib/sidebarTabs";
import benchmarkReport from "@/benchmarks/search-benchmark.json";
import GameInfo, { type GameInfoMove } from "@/components/GameInfo";
import OverflowMenu from "@/components/OverflowMenu";
import VoiceCoachControl from "@/components/VoiceCoachControl";
import CollapsedControllerRail from "@/components/CollapsedControllerRail";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  controllerContentIn,
  controllerToggleIn,
  controllerRailIn,
  controllerLabelIn,
  controllerStatusPulse,
  controllerWideIn,
  controllerFloatIn,
} from "@/lib/animations";

function TabLoading({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-xs text-zinc-500 light:text-stone-600">
      Loading {label}…
    </div>
  );
}

// Each controller tab is only mounted when selected. Splitting them keeps the
// speech parser, Prolog client, and benchmark table out of the initial board
// bundle; the fallback is a lightweight inline label.
const SpeechTab = dynamic(() => import("@/components/SpeechTab"), {
  ssr: false,
  loading: () => <TabLoading label="speech controls" />,
});
const LogicianPanel = dynamic(() => import("@/components/LogicianPanel"), {
  ssr: false,
  loading: () => <TabLoading label="rule-based advice" />,
});
const BenchmarkTab = dynamic(() => import("@/components/BenchmarkTab"), {
  ssr: false,
  loading: () => <TabLoading label="benchmarks" />,
});

export interface ControllerPanelProps {
  // Shared tab state
  activeTab: SidebarTab;
  setActiveTab: (tab: SidebarTab) => void;
  workspaceTab: "board" | "aiLab" | "train";
  setWorkspaceTab: (tab: "board" | "aiLab" | "train") => void;

  // Game state
  chessRef: React.MutableRefObject<Chess>;
  gamePosition: string;
  gameOutcome: string;
  statusMessage: string;
  engineProfile: EngineProfile;
  isBotThinking: boolean;
  openingName: string | null;
  canUndo: boolean;
  isHintLoading: boolean;
  moves: GameInfoMove[];

  // Callbacks
  requestHint: () => Promise<void>;
  undoMovePair: () => void;
  resetGame: () => void;
  exportPgn: () => void;
  setStatusMessage: (msg: string) => void;

  // Coach state
  chatMessages: ChatMessage[];
  chatInput: string;
  setChatInput: (value: string) => void;
  isCoachThinking: boolean;
  coachMode: "groq" | "llm";
  setCoachMode: (mode: "groq" | "llm") => void;
  coachReplyLang?: "en" | "my";
  setCoachReplyLang?: (lang: "en" | "my") => void;
  coachLlmConnection: CoachLlmConnection;
  coachLlmDetail: string;
  groqAvailable: boolean;
  groqDetail: string;
  handleAskCoach: (
    now: number,
    options?: { question?: string; source?: "typed" | "voice-coach" },
  ) => Promise<void>;

  // Coach audio
  coachAudioMuted: boolean;
  coachAutoRead: boolean;
  coachAudioStatus: { phase: string; id: string | null };
  speakCoachReply: (id: string, content: string) => Promise<void>;
  stopCoachReply: () => void;
  setCoachAudioMuted: (muted: boolean) => void;
  setCoachAutoRead: (autoRead: boolean) => void;

  // Speech tab
  onSpeechMoveExecuted: () => void;

  // Logician tab
  onPlayBookMove: (uci: string) => void;

  // Game controls
  onResign: () => void;
  onOfferDraw: () => void;
  onReviewGame: () => void;
}

export default function ControllerPanel({
  activeTab,
  setActiveTab,
  workspaceTab,
  chessRef,
  gamePosition,
  gameOutcome,
  statusMessage,
  isBotThinking,
  openingName,
  canUndo,
  isHintLoading,
  moves,
  requestHint,
  undoMovePair,
  resetGame,
  exportPgn,
  setStatusMessage,
  chatMessages,
  chatInput,
  setChatInput,
  isCoachThinking,
  coachMode,
  setCoachMode,
  coachReplyLang = "en",
  setCoachReplyLang,
  coachLlmConnection,
  coachLlmDetail,
  groqAvailable,
  groqDetail,
  handleAskCoach,
  coachAudioMuted,
  coachAutoRead,
  coachAudioStatus,
  speakCoachReply,
  stopCoachReply,
  setCoachAudioMuted,
  setCoachAutoRead,
  onSpeechMoveExecuted,
  onPlayBookMove,
  onResign,
  onOfferDraw,
  onReviewGame,
}: ControllerPanelProps) {
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const activeTabMeta = sidebarTabMeta(activeTab);
  const [messageTranslations, setMessageTranslations] = useState<
    Record<string, { text: string; targetLang: "my" | "en"; showing: boolean }>
  >({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [translateErrors, setTranslateErrors] = useState<Record<string, string>>({});

  async function handleTranslateMessage(messageId: string, content: string) {
    const existing = messageTranslations[messageId];
    if (existing) {
      setMessageTranslations((prev) => ({
        ...prev,
        [messageId]: { ...existing, showing: !existing.showing },
      }));
      return;
    }
    if (translatingId === messageId) return;
    setTranslatingId(messageId);
    setTranslateErrors((prev) => {
      const next = { ...prev };
      delete next[messageId];
      return next;
    });
    try {
      const targetLang = detectScriptLanguage(content) === "my" ? "en" : "my";
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: content, targetLang, domain: "chess" }),
      });
      const data = (await response.json()) as {
        translatedText?: string;
        detail?: string;
      };
      if (!response.ok || !data.translatedText) {
        throw new Error(data.detail ?? "Translation failed.");
      }
      setMessageTranslations((prev) => ({
        ...prev,
        [messageId]: { text: data.translatedText!, targetLang, showing: true },
      }));
    } catch (error) {
      setTranslateErrors((prev) => ({
        ...prev,
        [messageId]:
          error instanceof Error ? error.message : "Translation unavailable",
      }));
    } finally {
      setTranslatingId((current) => (current === messageId ? null : current));
    }
  }

  // Sidebar layout preferences (internal)
  const {
    expanded: controllerExpanded,
    wide: controllerWide,
    detached: controllerDetached,
    setExpanded: setControllerExpanded,
    setWide: setControllerWide,
    setDetached: setControllerDetached,
  } = useSidebarPreferences();

  // Controller animation refs
  const toggleRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const railLabelRef = useRef<HTMLSpanElement>(null);
  const railStatusRef = useRef<HTMLSpanElement>(null);
  const asideRef = useRef<HTMLElement>(null);

  // Entrance animations
  useEffect(() => {
    if (toggleRef.current) controllerToggleIn(toggleRef.current);
  }, []);
  useEffect(() => {
    if (contentRef.current) controllerContentIn(contentRef.current);
  }, []);
  useEffect(() => {
    if (railRef.current) controllerRailIn(railRef.current);
    if (railLabelRef.current) controllerLabelIn(railLabelRef.current);
    if (railStatusRef.current) controllerStatusPulse(railStatusRef.current);
  }, []);
  useEffect(() => {
    if (workspaceTab === "board" && controllerWide && contentRef.current) {
      controllerWideIn(contentRef.current);
    }
  }, [workspaceTab, controllerWide]);
  useEffect(() => {
    if (controllerDetached && asideRef.current) {
      controllerFloatIn(asideRef.current);
    }
  }, [controllerDetached]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages]);

  return (
    <aside
      ref={asideRef}
      className={`controller-panel ${controllerDetached ? "controller-floating" : ""} ${controllerExpanded ? (controllerWide ? "controller-panel-wide w-full" : "controller-panel-expanded w-full lg:w-[360px] xl:w-[440px]") : "controller-panel-collapsed w-full px-2 lg:w-[64px] xl:w-[72px]"} flex shrink-0 flex-col overflow-hidden border-t border-zinc-800/80 bg-zinc-950/90 p-4 backdrop-blur-md lg:border-l lg:border-t-0 light:border-stone-300/80`}
      data-controller-expanded={controllerExpanded}
      data-controller-wide={controllerWide}
      data-controller-detached={controllerDetached}
    >
      <div
        className={`flex items-center ${controllerExpanded ? "justify-between" : "justify-center"} mb-2`}
      >
        {controllerExpanded ? (
          <div className="min-w-0">
            <h1 className="truncate font-mono text-base font-bold text-amber-400 light:text-amber-800">
              Game Sidebar
            </h1>
            <p
              className="truncate text-xs text-zinc-400 light:text-stone-700"
              title={statusMessage}
            >
              {statusMessage}
            </p>
          </div>
        ) : (
          <span
            className="font-mono text-lg font-bold text-amber-400 light:text-amber-800"
            aria-hidden="true"
          >
            S
          </span>
        )}
        <div
          className={`flex shrink-0 items-center ${controllerExpanded ? "gap-2" : "flex-col gap-2"}`}
        >
          {controllerExpanded ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void requestHint();
              }}
              disabled={
                isHintLoading || isBotThinking || gameOutcome !== "active"
              }
              title="Ask the engine for a strong move (5s cooldown)"
            >
              {isHintLoading ? "…" : "Hint"}
            </Button>
          ) : null}
          {controllerExpanded ? (
            <Button
              variant="outline"
              size="sm"
              onClick={undoMovePair}
              disabled={!canUndo || gameOutcome !== "active"}
              title="Take back your last move (Ctrl/Cmd+Z)"
            >
              Undo
            </Button>
          ) : null}
          {controllerExpanded ? (
            <OverflowMenu
              items={[
                {
                  label: "Export PGN",
                  icon: "📄",
                  onSelect: exportPgn,
                  title: "Download the current game as PGN",
                },
                {
                  label: "Reset Game",
                  icon: "🔄",
                  onSelect: resetGame,
                },
                {
                  label: controllerWide ? "Compact width" : "Wide panel",
                  icon: "↔",
                  onSelect: () => setControllerWide((wide) => !wide),
                  title: "Toggle controller width",
                },
                {
                  label: controllerDetached
                    ? "Dock sidebar"
                    : "Float sidebar",
                  icon: "🪟",
                  onSelect: () =>
                    setControllerDetached((detached) => !detached),
                },
              ]}
            />
          ) : null}
          <Button
            ref={toggleRef}
            variant="ghost"
            size="icon"
            aria-label={
              controllerExpanded
                ? "Collapse game controller"
                : "Expand game controller"
            }
            aria-expanded={controllerExpanded}
            onClick={() => setControllerExpanded((expanded) => !expanded)}
            className="h-8 w-8 min-w-8 transition-transform duration-300 hover:-translate-x-0.5 hover:scale-105"
            title={
              controllerExpanded
                ? "Collapse game controller"
                : "Expand game controller"
            }
          >
            {controllerExpanded ? "›" : "‹"}
          </Button>
        </div>
      </div>

      {controllerExpanded ? (
        <div
          ref={contentRef}
          className="controller-content mx-auto w-full max-w-2xl min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <nav
            aria-label="Sidebar sections"
            className="mt-3 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-1 light:border-stone-300/80 light:bg-stone-100/90"
          >
            <div className="grid grid-cols-4 gap-1">
              {SIDEBAR_TABS.slice(0, 4).map((tab) => {
                const current = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    title={`${tab.label}: ${tab.description}`}
                    aria-current={current ? "page" : undefined}
                    className={`group flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 ${
                      current
                        ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/30 light:bg-amber-600/10 light:text-amber-800 light:ring-amber-600/30"
                        : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200 light:text-stone-600 light:hover:bg-stone-200/60 light:hover:text-stone-900"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`text-sm leading-none transition-transform group-hover:scale-110 ${
                        current ? "" : "opacity-80"
                      }`}
                    >
                      {tab.icon}
                    </span>
                    <span className="max-w-full truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mx-1 my-1 h-px bg-zinc-800/70 light:bg-stone-300/70" />
            <div className="grid grid-cols-3 gap-1">
              {SIDEBAR_TABS.slice(4).map((tab) => {
                const current = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    title={`${tab.label}: ${tab.description}`}
                    aria-current={current ? "page" : undefined}
                    className={`group flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50 ${
                      current
                        ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/30 light:bg-amber-600/10 light:text-amber-800 light:ring-amber-600/30"
                        : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200 light:text-stone-600 light:hover:bg-stone-200/60 light:hover:text-stone-900"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`text-sm leading-none transition-transform group-hover:scale-110 ${
                        current ? "" : "opacity-80"
                      }`}
                    >
                      {tab.icon}
                    </span>
                    <span className="max-w-full truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <p className="mt-2 flex items-start gap-2 rounded-lg border border-zinc-800/60 bg-zinc-900/40 px-2.5 py-2 text-[11px] leading-snug text-zinc-400 light:border-stone-300/70 light:bg-stone-100/60 light:text-stone-700">
            <span className="text-sm leading-none" aria-hidden="true">
              {activeTabMeta.icon}
            </span>
            <span>
              <span className="font-semibold text-zinc-200 light:text-stone-900">
                {activeTabMeta.label}
              </span>
              {" — "}
              {activeTabMeta.description}
            </span>
          </p>

          <div className="mt-3 flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3.5 backdrop-blur-md light:border-stone-300/80 light:bg-[#fffdf8]/80">
              {activeTab === "game" ? (
                <>
                  <GameInfo
                    moves={moves}
                    openingName={openingName}
                    fen={gamePosition}
                    plain
                  />
                  {gameOutcome !== "active" ? (
                    <div className="mt-3 flex flex-col gap-2">
                      <Button
                        variant="default"
                        size="sm"
                        className="w-full"
                        onClick={resetGame}
                        title="Start a fresh game"
                      >
                        ▶ Play again
                      </Button>
                      {moves.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={onReviewGame}
                          title="Step through every move from the finished game"
                        >
                          🔍 Review Game
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={onOfferDraw}
                        disabled={isBotThinking}
                        title="Offer a draw to Sentio (after a few moves)"
                      >
                        🤝 Offer draw
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={onResign}
                        title="Resign this game"
                      >
                        🏳 Resign
                      </Button>
                    </div>
                  )}
                  <p className="mt-2 text-[10px] leading-relaxed text-zinc-500 light:text-stone-600">
                    Great captures, promotions, and checkmates earn bonus XP
                    automatically.
                  </p>
                </>
              ) : activeTab === "coach" ? (
                <>
                  <div className="flex items-center justify-between mb-2.5">
                    <p className="text-sm text-zinc-200 font-semibold light:text-stone-900">
                      Coach Assistant
                    </p>
                    {coachMode === "groq" ? (
                      <Badge
                        variant={groqAvailable ? "success" : "destructive"}
                        title={groqDetail}
                        className="text-[10px] font-bold"
                      >
                        {groqAvailable ? "Groq Active" : "Groq Needs Key"}
                      </Badge>
                    ) : (
                      <Badge
                        variant={
                          coachLlmConnection === "connected"
                            ? "success"
                            : coachLlmConnection === "disabled"
                              ? "muted"
                              : coachLlmConnection === "checking"
                                ? "warning"
                                : "destructive"
                        }
                        title={coachLlmDetail}
                        className="text-[10px] font-bold"
                      >
                        {coachLlmConnection === "connected"
                          ? "LLM Active"
                          : coachLlmConnection === "disabled"
                            ? "Standard Mode"
                            : coachLlmConnection === "checking"
                              ? "Checking LLM..."
                              : "Offline"}
                      </Badge>
                    )}
                  </div>
                  <div className="mb-2.5 flex items-center gap-1.5">
                    <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-1 light:border-stone-300/80 light:bg-stone-100/90">
                      <Button
                        variant={coachMode === "groq" ? "accent" : "ghost"}
                        size="sm"
                        onClick={() => setCoachMode("groq")}
                        disabled={!groqAvailable}
                        title={groqDetail}
                      >
                        Groq
                      </Button>
                      <Button
                        variant={coachMode === "llm" ? "accent" : "ghost"}
                        size="sm"
                        onClick={() => setCoachMode("llm")}
                        disabled={coachLlmConnection === "disabled"}
                        title={coachLlmDetail}
                      >
                        Local LLM
                      </Button>
                    </div>
                    {setCoachReplyLang && (
                      <div
                        className="grid grid-cols-2 gap-0.5 rounded-lg border border-zinc-800/80 bg-zinc-900/70 p-1 light:border-stone-300/80 light:bg-stone-100/90"
                        title="Coach reply language"
                      >
                        <Button
                          variant={coachReplyLang === "en" ? "accent" : "ghost"}
                          size="sm"
                          className="px-2 text-[11px]"
                          onClick={() => setCoachReplyLang("en")}
                        >
                          EN
                        </Button>
                        <Button
                          variant={coachReplyLang === "my" ? "accent" : "ghost"}
                          size="sm"
                          className="px-2 text-[11px]"
                          onClick={() => setCoachReplyLang("my")}
                        >
                          မြန်မာ
                        </Button>
                      </div>
                    )}
                  </div>

                  <VoiceCoachControl
                    onTranscriptReady={(text) => setChatInput(text)}
                    onSubmit={(text) =>
                      void handleAskCoach(Date.now(), {
                        question: text,
                        source: "voice-coach",
                      })
                    }
                    disabled={isCoachThinking}
                  />

                  <div className="mb-2.5 flex items-center gap-3 text-[11px] text-zinc-400 light:text-stone-700">
                    <label className="flex items-center gap-1.5">
                      <Checkbox
                        checked={coachAudioMuted}
                        onChange={(event) =>
                          setCoachAudioMuted(event.target.checked)
                        }
                      />
                      Mute audio
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Checkbox
                        checked={!coachAudioMuted && coachAutoRead}
                        onChange={(event) =>
                          setCoachAutoRead(event.target.checked)
                        }
                      />
                      Read replies aloud
                    </label>
                  </div>

                  <div
                    ref={chatScrollRef}
                    className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1 chat-scroll"
                  >
                    {chatMessages.map((message) => {
                      const translation = messageTranslations[message.id];
                      const showingTranslation = Boolean(translation?.showing);
                      const displayedContent = showingTranslation
                        ? translation.text
                        : message.content;
                      const sourceIsBurmese =
                        detectScriptLanguage(message.content) === "my";
                      const translateError = translateErrors[message.id];
                      const audioMatchesMessage =
                        coachAudioStatus.id === message.id ||
                        coachAudioStatus.id === `${message.id}-translated`;
                      return (
                      <div
                        key={message.id}
                        className={`rounded-xl border ${
                          message.role === "assistant"
                            ? "border-zinc-800/80 bg-zinc-900/90 text-zinc-200 light:border-stone-300/80 light:bg-[#fffdf8] light:text-stone-900"
                            : "border-amber-500/20 bg-amber-950/20 text-amber-100 light:border-amber-300/70 light:bg-amber-50/90 light:text-amber-900"
                        }`}
                      >
                        <div className="p-3 text-xs leading-relaxed whitespace-pre-line">
                          {displayedContent}
                        </div>
                        {message.role === "assistant" && (
                          <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/80 px-3 py-1.5 light:border-stone-300/80">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Read reply aloud: ${message.id}`}
                              title="Read this reply aloud (Burmese)"
                              onClick={() => {
                                if (
                                  coachAudioStatus.phase === "playing" &&
                                  audioMatchesMessage
                                ) {
                                  stopCoachReply();
                                } else {
                                  void speakCoachReply(
                                    showingTranslation
                                      ? `${message.id}-translated`
                                      : message.id,
                                    displayedContent,
                                  );
                                }
                              }}
                              className={`h-auto w-auto px-2 py-0.5 text-[11px] font-semibold ${
                                coachAudioStatus.phase === "playing" &&
                                audioMatchesMessage
                                  ? "text-amber-300 hover:text-amber-200 light:text-amber-800"
                                  : "text-zinc-400 hover:text-amber-300 light:text-stone-600 light:hover:text-amber-700"
                              }`}
                            >
                              {coachAudioStatus.phase === "loading" &&
                              audioMatchesMessage ? (
                                <span className="animate-pulse">⏳</span>
                              ) : coachAudioStatus.phase === "playing" &&
                                audioMatchesMessage ? (
                                <span>■ stop</span>
                              ) : (
                                <span>🔊 read aloud</span>
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Translate reply: ${message.id}`}
                              title={
                                showingTranslation
                                  ? "Show original text"
                                  : sourceIsBurmese
                                    ? "Translate to English"
                                    : "Translate to Burmese"
                              }
                              disabled={translatingId === message.id}
                              onClick={() =>
                                void handleTranslateMessage(
                                  message.id,
                                  message.content,
                                )
                              }
                              className={`h-auto w-auto px-2 py-0.5 text-[11px] font-semibold ${
                                showingTranslation
                                  ? "text-teal-300 hover:text-teal-200 light:text-teal-800"
                                  : "text-zinc-400 hover:text-teal-300 light:text-stone-600 light:hover:text-teal-700"
                              }`}
                            >
                              {translatingId === message.id ? (
                                <span className="animate-pulse">⏳ translating…</span>
                              ) : showingTranslation ? (
                                <span>↩ original</span>
                              ) : sourceIsBurmese ? (
                                <span>🌐 English</span>
                              ) : (
                                <span>🌐 မြန်မာ</span>
                              )}
                            </Button>
                            {coachAudioStatus.phase === "error" &&
                              audioMatchesMessage && (
                                <span className="text-[10px] italic text-zinc-500 light:text-stone-600">
                                  audio unavailable — text still shown
                                </span>
                              )}
                            {translateError && (
                              <span className="text-[10px] italic text-rose-400 light:text-rose-700">
                                {translateError}
                              </span>
                            )}
                          </div>
                        )}
                        {message.bestMove && message.playedByCoach && (
                          <div className="border-t border-zinc-800/80 px-3 py-2 text-[11px] light:border-stone-300/80">
                            <span className="font-mono font-bold text-amber-400 light:text-amber-800">
                              ▶ {message.bestMove.san}
                            </span>
                            <span className="ml-2 text-zinc-400 light:text-stone-600">
                              playing it now
                            </span>
                          </div>
                        )}
                      </div>
                    );
                    })}
                  </div>

                  <div className="mt-3 flex gap-2">
                    <Input
                      value={chatInput}
                      onChange={(event) => setChatInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          void handleAskCoach(Date.now());
                        }
                      }}
                      placeholder="Ask coach for tactical advice or plan..."
                      className="min-w-0 flex-1 border-zinc-800/80 bg-zinc-950 text-xs text-zinc-100 focus:border-amber-500/60 light:border-stone-300/90 light:bg-[#fffdf8] light:text-stone-800 light:placeholder:text-stone-500"
                    />
                    <Button
                      variant="default"
                      onClick={() => {
                        void handleAskCoach(Date.now());
                      }}
                      disabled={isCoachThinking || !chatInput.trim()}
                    >
                      {isCoachThinking ? "..." : "Ask"}
                    </Button>
                  </div>
                </>
              ) : activeTab === "speech" ? (
                <SpeechTab
                  chessRef={chessRef}
                  gameOutcome={gameOutcome}
                  isBotThinking={isBotThinking}
                  onMoveExecuted={onSpeechMoveExecuted}
                  setStatusMessage={setStatusMessage}
                />
              ) : activeTab === "logician" ? (
                <LogicianPanel
                  fen={gamePosition}
                  active
                  onPlayMove={onPlayBookMove}
                  canPlayMove={
                    gameOutcome === "active" &&
                    !isBotThinking &&
                    gamePosition.split(" ")[1] === "w"
                  }
                />
              ) : activeTab === "benchmarks" ? (
                <BenchmarkTab report={benchmarkReport} />
              ) : (
                <div className="flex flex-1 flex-col justify-between p-1 space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2.5 light:border-stone-300/80">
                      <span className="text-xs font-bold text-amber-400 light:text-amber-800">
                        3D Interactive Arena
                      </span>
                      <Badge variant="accent" className="text-[10px] font-bold">
                        3D Active
                      </Badge>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed light:text-stone-700">
                      The board has morphed into a full 3D studio where you
                      and Sentio AI sit face-to-face.
                    </p>

                    <div className="rounded-xl bg-zinc-950/80 border border-zinc-800/80 p-3 space-y-2.5 text-xs light:bg-[#fffdf8] light:border-stone-300/80">
                      <span className="font-semibold text-zinc-300 block light:text-stone-800">
                        Controls:
                      </span>
                      <ul className="space-y-2 text-zinc-400 text-[11px] light:text-stone-700">
                        <li className="flex items-start gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 mt-1 shrink-0 light:bg-amber-600" />
                          <span>
                            <strong className="text-zinc-200 light:text-stone-900">
                              Move Piece:
                            </strong>{" "}
                            Click a piece and a green square, or use fist +
                            hold for 2s
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 mt-1 shrink-0 light:bg-teal-600" />
                          <span>
                            <strong className="text-zinc-200 light:text-stone-900">
                              Orbit View:
                            </strong>{" "}
                            Right-click & drag canvas to tilt and rotate
                            camera angle
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 mt-1 shrink-0 light:bg-emerald-600" />
                          <span>
                            <strong className="text-zinc-200 light:text-stone-900">
                              Zoom:
                            </strong>{" "}
                            Scroll wheel or pinch trackpad
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-purple-400 mt-1 shrink-0 light:bg-violet-600" />
                          <span>
                            <strong className="text-zinc-200 light:text-stone-900">
                              Webcam Gestures:
                            </strong>{" "}
                            Palm to aim · Fist to grab · Hold still over a
                            green square for 2s to place · Palm to release
                          </span>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    onClick={() => setActiveTab("coach")}
                    className="w-full"
                  >
                    Return to 2D Board & Coach
                  </Button>
                </div>
              )}
            </div>
          </div>
      ) : (
        <CollapsedControllerRail
          railRef={railRef}
          railLabelRef={railLabelRef}
          railStatusRef={railStatusRef}
          statusMessage={statusMessage}
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setControllerExpanded(true);
          }}
        />
      )}
    </aside>
  );
}
