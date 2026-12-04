"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import MultiplayerLobby from "@/components/MultiplayerLobby";
import WandArena, { GlyphIcon } from "@/components/minigames/WandArena";
import { storedMultiplayerName, useMultiplayer } from "@/hooks/useMultiplayer";
import type { GlyphKind } from "@/lib/glyphs";
import {
  ALL_SPELLS,
  DEFAULT_WAND_LOADOUT,
  GLYPH_SLOTS,
  SPELL_COOLDOWNS_MS,
  SPELL_META,
  WAND_LOADOUT_PRESETS,
  WAND_LOADOUT_STORAGE_KEY,
  applySpell,
  chooseWandAiSpell,
  emptySpellCooldowns,
  initialWandState,
  isSpell,
  loadoutSpells,
  parseSpellLoadout,
  parseWandEvent,
  parseWandState,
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

type CooldownMap = Record<WandColor, Record<Spell, number>>;

function emptyCooldowns(): CooldownMap {
  return {
    w: emptySpellCooldowns(),
    b: emptySpellCooldowns(),
  };
}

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
    "Choose your 6-spell loadout, then start a duel or practice.",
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
      // If already equipped in another glyph slot, swap cleanly so all 6 remain unique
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

  useEffect(() => {
    if (mode !== "online" || color !== "w" || !peerConnected) return;
    sendRelay({ t: "wand-state", state: duel });
  }, [mode, color, peerConnected, duel, sendRelay]);

  // Practice vs AI: AI rotates through the 4 curated preset loadouts across matches
  const aiPreset =
    WAND_LOADOUT_PRESETS[practiceMatchId % WAND_LOADOUT_PRESETS.length];

  useEffect(() => {
    if (mode !== "practice") return;
    const aiSpells = loadoutSpells(aiPreset.loadout);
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
        {
          playerLastCastAt: lastCastRef.current.w,
          allowedSpells: aiSpells,
        },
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
  }, [mode, practiceMatchId, aiPreset]);

  function startPractice(): void {
    lastCastRef.current = emptyCooldowns();
    setEvent(null);
    setDuel(initialWandState());
    setPracticeMatchId((id) => id + 1);
    setMode("practice");
    setStatus("Practice vs AI — draw glyphs to defeat the rival sorcerer.");
  }

  function startDummy(): void {
    lastCastRef.current = emptyCooldowns();
    setEvent(null);
    setDuel(initialWandState());
    setMode("dummy");
    setStatus("Training dummy — test your spell loadout and glyph shapes.");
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
    setStatus("Choose your 6-spell loadout, then start a duel or practice.");
  }

  function closeLobby(): void {
    leaveRoom();
    setPendingInviteCode(null);
    onInviteCodeConsumed?.();
    setLobbyOpen(false);
    setMode("menu");
    setEvent(null);
    setDuel(initialWandState());
    setStatus("Choose your 6-spell loadout, then start a duel or practice.");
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
            : "Rival sorcerer wins the duel."
          : `Duel vs AI (${aiPreset.name})`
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
          loadout={loadout}
          onCast={handleCast}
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
    <div className="min-h-full sentio-bg px-4 py-6 text-zinc-100 sm:px-8 light:text-foreground">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" size="sm" onClick={onExit}>
            ← All Games
          </Button>
          <Badge variant="accent" className="font-mono text-[10px]">
            12-Spell 3D Wand Duel
          </Badge>
        </div>

        <Card className="sentio-card mt-4 rounded-2xl border-zinc-700/50 bg-zinc-950/70">
          <CardContent className="p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h1 className="font-mono text-2xl font-bold text-amber-400">
                  🪄 Wand Duel
                </h1>
                <p className="mt-1 text-sm text-zinc-300">
                  Equip 6 spells from the 12-spell grimoire into your drawable
                  glyph slots before entering the Arcane Sanctum.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="accent" onClick={startPractice}>
                  Practice vs AI
                </Button>
                <Button variant="outline" onClick={startDummy}>
                  Training Dummy
                </Button>
                <Button variant="outline" onClick={startOnline}>
                  Play Online
                </Button>
              </div>
            </div>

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
                          {GLYPH_NAMES[glyphId]}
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
                  12 spells available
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
          </CardContent>
        </Card>
        <p className="mt-3 font-mono text-xs text-zinc-400">{status}</p>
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
