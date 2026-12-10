"use client";

import { useEffect, useRef, useState } from "react";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import WandArena, { GlyphIcon } from "@/components/minigames/WandArena";
import MinigameConsoleFrame, {
  HowToPlay,
  MinigameModeTile,
} from "@/components/minigames/MinigameConsoleFrame";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import type { GlyphKind } from "@/lib/glyphs";
import {
  ALL_SPELLS,
  DEFAULT_WAND_LOADOUT,
  GLYPH_SLOTS,
  SPELL_META,
  WAND_LOADOUT_PRESETS,
  WAND_LOADOUT_STORAGE_KEY,
  WAND_MANA_PER_TURN,
  WAND_MAX_HEALTH,
  WAND_MAX_MANA,
  applySpell,
  chooseWandAiSpell,
  initialWandState,
  isSpell,
  loadoutSpells,
  parseSpellLoadout,
  parseWandEvent,
  parseWandState,
  passTurn,
  type Spell,
  type SpellCategory,
  type SpellLoadout,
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

function loadStoredLoadout(): SpellLoadout {
  if (typeof window === "undefined") return { ...DEFAULT_WAND_LOADOUT };
  try {
    const raw = window.localStorage.getItem(WAND_LOADOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WAND_LOADOUT };
    return parseSpellLoadout(raw);
  } catch {
    return { ...DEFAULT_WAND_LOADOUT };
  }
}

const GLYPH_NAMES: Record<GlyphKind, string> = {
  circle: "Circle",
  triangle: "Triangle",
  square: "Square",
  zigzag: "Zigzag",
  infinity: "Figure-8",
  spiral: "Spiral",
};

const CATEGORY_BADGE_STYLE: Record<SpellCategory, string> = {
  offense: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  pierce: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  defense: "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300",
  sustain: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  buff: "border-teal-500/40 bg-teal-500/10 text-teal-300",
};

export default function WandPage({
  onExit,
  initialInviteCode = null,
  onInviteCodeConsumed,
}: WandPageProps) {
  const [mode, setMode] = useState<"menu" | "practice" | "dummy" | "online">(() =>
    initialInviteCode ? "online" : "menu",
  );
  const [loadout, setLoadout] = useState<SpellLoadout>(loadStoredLoadout);
  const [selectedSlot, setSelectedSlot] = useState<GlyphKind>("circle");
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
    "Choose your 6-spell Mana deck, then enter a turn-based duel.",
  );
  const stateRef = useRef(duel);
  const modeRef = useRef(mode);
  const eventIdRef = useRef(0);
  useEffect(() => {
    stateRef.current = duel;
  }, [duel]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        WAND_LOADOUT_STORAGE_KEY,
        JSON.stringify(loadout),
      );
    } catch {
      // Ignore storage errors
    }
  }, [loadout]);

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

  function equipSpellToSlot(spell: Spell): void {
    setLoadout((prev) => {
      if (prev[selectedSlot] === spell) return prev;
      const next: SpellLoadout = { ...prev };
      const existingSlot = GLYPH_SLOTS.find((g) => prev[g] === spell);
      if (existingSlot) {
        next[existingSlot] = prev[selectedSlot];
      }
      next[selectedSlot] = spell;
      return next;
    });
  }

  function applyNext(next: WandState, nextEvent: WandEvent | null): void {
    stateRef.current = next;
    setDuel(next);
    if (nextEvent) setEvent(nextEvent);
  }

  function hostBroadcast(next: WandState, nextEvent: WandEvent | null): void {
    if (modeRef.current !== "online" || color !== "w") return;
    sendRelay({ t: "wand-state", state: next });
    if (nextEvent) sendRelay({ t: "wand-event", event: nextEvent });
  }

  function hostSpell(by: WandColor, spell: Spell): boolean {
    const now = Date.now();
    if (stateRef.current.winner) return false;
    const result = applySpell(
      stateRef.current,
      by,
      spell,
      now,
      ++eventIdRef.current,
      { freeCast: modeRef.current === "dummy" },
    );
    if (result.event) {
      applyNext(result.state, result.event);
      hostBroadcast(result.state, result.event);
      return true;
    }
    hostBroadcast(stateRef.current, null);
    return false;
  }

  function hostPassTurn(by: WandColor): boolean {
    const now = Date.now();
    if (stateRef.current.winner || modeRef.current === "dummy") return false;
    const result = passTurn(stateRef.current, by, now, ++eventIdRef.current);
    if (result.event) {
      applyNext(result.state, result.event);
      hostBroadcast(result.state, result.event);
      return true;
    }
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
    setStatus("Duel connected. White goes first.");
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
    if (payload.t === "wand-pass" && from === "b" && color === "w") {
      hostPassTurn("b");
      return;
    }
    if (payload.t === "wand-rematch" && from === "b" && color === "w") {
      setEvent(null);
      const next = initialWandState();
      applyNext(next, null);
      hostBroadcast(next, null);
    }
  }

  useEffect(() => {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "wand-state", state: duel });
  }, [mode, color, peerConnected, duel, sendRelay]);

  // Practice vs AI: AI takes its turn cleanly after a brief cinematic beat
  const aiPreset =
    WAND_LOADOUT_PRESETS[practiceMatchId % WAND_LOADOUT_PRESETS.length];

  useEffect(() => {
    if (mode !== "practice" || duel.winner || duel.turn !== "b") return;
    const aiSpells = loadoutSpells(aiPreset.loadout);
    const timer = window.setTimeout(() => {
      const current = stateRef.current;
      if (current.winner || current.turn !== "b") return;
      const choice = chooseWandAiSpell(current, "b", {
        allowedSpells: aiSpells,
      });
      if (!choice) return;
      const now = Date.now();
      const result =
        choice === "meditate"
          ? passTurn(current, "b", now, ++eventIdRef.current)
          : applySpell(current, "b", choice, now, ++eventIdRef.current);
      if (result.event) {
        stateRef.current = result.state;
        setDuel(result.state);
        setEvent(result.event);
      }
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [mode, duel.turn, duel.turnNumber, duel.winner, aiPreset]);

  function startPractice(): void {
    setEvent(null);
    setDuel(initialWandState());
    setPracticeMatchId((id) => id + 1);
    setMode("practice");
    setStatus("Turn-based duel vs AI — manage your Mana and draw glyphs.");
  }

  function startDummy(): void {
    setEvent(null);
    const dummyState = {
      ...initialWandState(),
      mana: { w: WAND_MAX_MANA, b: WAND_MAX_MANA },
    };
    setDuel(dummyState);
    setMode("dummy");
    setStatus("Training dummy — unlimited Mana to practice glyphs & combos.");
  }

  function startOnline(): void {
    setLobbyOpen(true);
    setMode("online");
    setStatus("Create or join a room.");
  }

  function returnToSpellbook(): void {
    leaveRoom();
    setLobbyOpen(false);
    setLocalStream(null);
    setEvent(null);
    setDuel(initialWandState());
    setMode("menu");
    setStatus("Choose your 6-spell Mana deck, then enter a turn-based duel.");
  }

  function closeLobby(): void {
    leaveRoom();
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setLobbyOpen(false);
    setMode("menu");
    setEvent(null);
    setDuel(initialWandState());
    setStatus("Choose your 6-spell Mana deck, then enter a turn-based duel.");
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

  function handlePassTurn(): void {
    if (mode === "practice") {
      hostPassTurn("w");
      return;
    }
    if (mode !== "online" || !color || duel.winner) return;
    if (color === "w") {
      hostPassTurn("w");
    } else {
      sendRelay({ t: "wand-pass" });
      setStatus("Meditating…");
    }
  }

  function handleRematch(): void {
    setEvent(null);
    if (mode === "practice" || mode === "dummy") {
      const next =
        mode === "dummy"
          ? { ...initialWandState(), mana: { w: WAND_MAX_MANA, b: WAND_MAX_MANA } }
          : initialWandState();
      setDuel(next);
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
    (mode === "dummy" ||
      (mode === "practice" && duel.turn === "w") ||
      (online && peerConnected && Boolean(color) && duel.turn === color));
  const statusMessage =
    mode === "dummy"
      ? "Training dummy — unlimited Mana"
      : mode === "practice"
        ? duel.winner
          ? duel.winner === myColor
            ? "You win the duel."
            : "Rival sorcerer wins the duel."
          : duel.turn === "w"
            ? `Your turn vs AI (${aiPreset.name})`
            : `AI (${aiPreset.name}) is casting…`
        : online && !peerConnected
          ? "Waiting for your opponent…"
          : duel.winner
            ? duel.winner === myColor
              ? "You win the duel."
              : "You lost the duel."
            : duel.turn === myColor
              ? "Your turn — draw a glyph or tap a spell."
              : "Opponent's turn…";

  if (showArena && myColor) {
    return (
      <>
        <WandArena
          key={`${mode}-${myColor}`}
          state={duel}
          playerColor={myColor}
          canCast={canCast}
          isTrainingDummy={mode === "dummy"}
          event={event}
          loadout={loadout}
          onCast={handleCast}
          onPassTurn={handlePassTurn}
          onExit={handleExit}
          onChangeSpells={returnToSpellbook}
          onRematch={handleRematch}
          statusMessage={statusMessage}
          opponentName={
            mode === "practice"
              ? `AI · ${aiPreset.name}`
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

  const equippedSlotBySpell = new Map<Spell, GlyphKind>();
  for (const glyph of GLYPH_SLOTS) {
    equippedSlotBySpell.set(loadout[glyph], glyph);
  }

  return (
    <>
      <MinigameConsoleFrame
        eyebrow="Spellcasting · turn-based duel"
        title="Wand Duel"
        subtitle={`Both duelists start with ${WAND_MAX_HEALTH} HP and regenerate +${WAND_MANA_PER_TURN} Mana each turn (max ${WAND_MAX_MANA}). Build your 6-spell deck below, then step into the Arcane Sanctum.`}
        accent="#c084fc"
        cover="/minigames/wand-duel.svg"
        brandLabel="Arcane Sanctum"
        statusLabel={`Turn-based · ${WAND_MAX_HEALTH} HP · ${WAND_MAX_MANA} Mana`}
        onBack={onExit}
        backLabel="All games"
      >
        <div className="mx-auto w-full max-w-6xl space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <MinigameModeTile
              meta="Solo · vs AI"
              title="Practice vs AI"
              description="Duel the AI duelist with your equipped glyph loadout."
              accent="#c084fc"
              primary
              onClick={startPractice}
            />
            <MinigameModeTile
              meta="Free practice"
              title="Training dummy"
              description="Unlimited mana. Test every glyph and spell line safely."
              accent="#c084fc"
              onClick={startDummy}
            />
            <MinigameModeTile
              meta="Room code"
              title="Play online"
              description="Take your loadout into a duel room against a friend."
              accent="#c084fc"
              onClick={startOnline}
            />
          </div>

          <HowToPlay
            accent="#c084fc"
            steps={[
              {
                title: "Draw a glyph in the air",
                body: "Trace with your wand hand (or mouse): circle, triangle, square, zigzag, figure-8, or spiral.",
              },
              {
                title: "Spend mana to cast",
                body: "Each glyph fires its bound spell. Shields block, bolts pierce, and lightning answers a casting foe.",
              },
              {
                title: "Meditate between turns",
                body: "Regain mana each turn — or meditate for bonus mana and healing when you can pass safely.",
              },
            ]}
          />

          <div className="rounded-3xl border border-white/12 bg-black/50 p-4 backdrop-blur-xl sm:p-5">

            {/* Active 6 Glyph Loadout Bar */}
            <div className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                  Equipped Glyph Loadout · select a slot to customize
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {WAND_LOADOUT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.tagline}
                      onClick={() => setLoadout({ ...preset.loadout })}
                      className="rounded-md border border-zinc-700/70 bg-zinc-900/70 px-2.5 py-1 font-mono text-[10px] text-zinc-300 transition hover:border-amber-400/60 hover:text-amber-200"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {GLYPH_SLOTS.map((glyphId) => {
                  const spell = loadout[glyphId];
                  const meta = SPELL_META[spell];
                  const isSelected = selectedSlot === glyphId;
                  return (
                    <button
                      key={glyphId}
                      type="button"
                      onClick={() => setSelectedSlot(glyphId)}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                        isSelected
                          ? "border-amber-400 bg-amber-500/15 shadow-[0_0_20px_rgba(251,191,36,0.18)]"
                          : "border-zinc-700/70 bg-zinc-900/70 hover:border-zinc-500"
                      }`}
                    >
                      <GlyphIcon kind={glyphId} color={meta.color} />
                      <div className="min-w-0">
                        <div className="font-mono text-[9px] uppercase tracking-wider text-zinc-400">
                          {GLYPH_NAMES[glyphId]} · {meta.manaCost}💎
                        </div>
                        <div className="truncate font-mono text-xs font-semibold text-zinc-100">
                          {meta.emoji} {meta.label}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 12-Spell Grimoire Selector */}
            <div className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-400">
                  Spell Grimoire · click any spell to bind to{" "}
                  <span className="text-amber-300">
                    {GLYPH_NAMES[selectedSlot]}
                  </span>
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  12 balanced spells · 2–6 Mana
                </span>
              </div>

              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {ALL_SPELLS.map((spell) => {
                  const meta = SPELL_META[spell];
                  const boundGlyph = equippedSlotBySpell.get(spell);
                  const isCurrentSlot = boundGlyph === selectedSlot;
                  return (
                    <button
                      key={spell}
                      type="button"
                      onClick={() => equipSpellToSlot(spell)}
                      className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                        isCurrentSlot
                          ? "border-amber-400/80 bg-amber-500/12"
                          : boundGlyph
                            ? "border-violet-400/50 bg-violet-500/10 hover:border-violet-300"
                            : "border-zinc-800 bg-zinc-900/55 hover:border-zinc-600 hover:bg-zinc-900/85"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-lg leading-none">
                            {meta.emoji}
                          </span>
                          <div>
                            <div className="font-mono text-xs font-semibold text-zinc-100">
                              {meta.label}
                            </div>
                            <div
                              className="font-mono text-[10px]"
                              style={{ color: meta.color }}
                            >
                              {meta.statLine}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] uppercase ${CATEGORY_BADGE_STYLE[meta.category]}`}
                        >
                          {boundGlyph
                            ? GLYPH_NAMES[boundGlyph]
                            : meta.category}
                        </span>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
                        {meta.blurb}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="mt-3 font-mono text-xs text-white/40">{status}</p>
        </div>
      </MinigameConsoleFrame>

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
