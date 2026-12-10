"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import HandCamPreview from "@/components/HandCamPreview";
import { ArenaVignette, ArenaWinnerOverlay } from "@/components/minigames/MinigameHud";
import OpponentCam from "@/components/OpponentCam";
import SoundToggleButton from "@/components/SoundToggleButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHandTracker } from "@/hooks/useHandTracker";
import {
  playGameLoseSound,
  playGameWinSound,
  playWandCast,
  playWandDrawSparkle,
  playWandFizzle,
  playWandImpact,
} from "@/lib/audio";
import { createArenaEnvironment } from "@/lib/arenaEnvironment3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import { createArenaCameraRig, damp } from "@/lib/arenaCamera3D";
import { createGlyphRecognizerWorker } from "@/lib/glyphRecognizerClient";
import {
  recognizeGlyphDetailed,
  type GlyphKind,
  type GlyphPoint,
} from "@/lib/glyphs";
import {
  DEFAULT_WAND_LOADOUT,
  GLYPH_SLOTS,
  SPELL_MANA_COST,
  SPELL_META,
  WAND_MANA_PER_TURN,
  WAND_MAX_HEALTH,
  WAND_MAX_MANA,
  WAND_MEDITATE_HEAL,
  WAND_MEDITATE_MANA_BONUS,
  spellForGlyph,
  type Spell,
  type SpellLoadout,
  type WandColor,
  type WandEvent,
  type WandState,
} from "@/lib/wandDuel";
import {
  createWandSanctum,
  createWizardDuelist,
} from "@/lib/wandModels3D";
import { createWandVfx } from "@/lib/wandVfx3D";
import type { GameResult } from "@/lib/puzzleProgress";

type OnlineInfo = {
  roomCode: string | null;
  color: WandColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  gameResult: GameResult | null;
  onLeave: () => void;
  onRematch: () => void;
  onStream: (stream: MediaStream | null) => void;
};

type WandArenaProps = {
  state: WandState;
  playerColor: WandColor;
  canCast: boolean;
  isTrainingDummy?: boolean;
  event: WandEvent | null;
  loadout?: SpellLoadout;
  onCast: (spell: Spell) => void;
  onPassTurn?: () => void;
  onExit: () => void;
  onChangeSpells?: () => void;
  onRematch: () => void;
  statusMessage: string;
  opponentName: string;
  online?: OnlineInfo;
};

type StrokeMode = "hand" | "pointer" | null;

type CombatPopup = {
  id: number;
  side: "player" | "opponent";
  text: string;
  color: string;
};

const GLYPH_LABELS: Record<GlyphKind, string> = {
  circle: "Circle",
  triangle: "Triangle",
  square: "Square",
  zigzag: "Zigzag",
  infinity: "Figure-8",
  spiral: "Spiral",
};

export function GlyphIcon({ kind, color }: { kind: GlyphKind; color: string }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {kind === "circle" && <circle cx="12" cy="12" r="8" />}
      {kind === "triangle" && <polygon points="12,4 4,19 20,19" />}
      {kind === "square" && <rect x="5" y="5" width="14" height="14" rx="1" />}
      {kind === "zigzag" && <polyline points="3,16 8,7 13,16 18,7 21,14" />}
      {kind === "infinity" && (
        <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
      )}
      {kind === "spiral" && (
        <path d="M12 12c0-1.4 1.2-2.2 2.4-2 2 .3 3 2.5 2.4 4.4-.8 2.6-3.7 3.8-6.2 2.9-3.2-1.1-4.6-4.8-3.4-7.9 1.4-3.7 5.7-5.4 9.3-3.9" />
      )}
    </svg>
  );
}

function hexStringToNumber(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}

function ManaPips({
  current,
  max,
  align = "left",
}: {
  current: number;
  max: number;
  align?: "left" | "right";
}) {
  return (
    <div
      className={`mt-1 flex items-center gap-0.5 ${
        align === "right" ? "justify-end" : "justify-start"
      }`}
    >
      {Array.from({ length: max }, (_, idx) => {
        const filled = idx < current;
        return (
          <span
            key={idx}
            className={`h-2 w-2.5 rounded-sm transition-all duration-300 ${
              filled
                ? "bg-gradient-to-t from-blue-500 to-cyan-300 shadow-[0_0_8px_rgba(56,189,248,0.75)]"
                : "bg-zinc-800/90"
            }`}
          />
        );
      })}
      <span className="ml-1.5 font-mono text-[10px] font-bold text-cyan-300">
        {current}/{max} 💎
      </span>
    </div>
  );
}

export default function WandArena({
  state,
  playerColor,
  canCast,
  isTrainingDummy = false,
  event,
  loadout = DEFAULT_WAND_LOADOUT,
  onCast,
  onPassTurn,
  onExit,
  onChangeSpells,
  onRematch,
  statusMessage,
  opponentName,
  online,
}: WandArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const drawingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stateRef = useRef(state);
  const canCastRef = useRef(canCast);
  const isDummyRef = useRef(isTrainingDummy);
  const onCastRef = useRef(onCast);
  const playerColorRef = useRef(playerColor);
  const loadoutRef = useRef<SpellLoadout>(loadout);
  const triggerEventRef = useRef<(event: WandEvent) => void>(() => {});
  const castSpellRef = useRef<(glyph: GlyphKind) => void>(() => {});
  const victoryBurstRef = useRef<(winner: WandColor) => void>(() => {});
  const popupIdRef = useRef(0);
  const [popups, setPopups] = useState<CombatPopup[]>([]);
  const [feedback, setFeedback] = useState(
    "Your turn — draw a glyph (or tap a spell) to cast, or Meditate for bonus Mana.",
  );

  function pushPopup(side: "player" | "opponent", text: string, color: string) {
    const id = ++popupIdRef.current;
    setPopups((prev) => [...prev.slice(-4), { id, side, text, color }]);
    window.setTimeout(() => {
      setPopups((prev) => prev.filter((item) => item.id !== id));
    }, 1250);
  }

  const prevWinnerRef = useRef(state.winner);
  useEffect(() => {
    if (state.winner && state.winner !== prevWinnerRef.current) {
      if (state.winner === playerColor) playGameWinSound();
      else playGameLoseSound();
      victoryBurstRef.current(state.winner);
    }
    prevWinnerRef.current = state.winner;
    stateRef.current = state;
  }, [state, playerColor]);
  useEffect(() => {
    canCastRef.current = canCast;
  }, [canCast]);
  useEffect(() => {
    isDummyRef.current = isTrainingDummy;
  }, [isTrainingDummy]);
  useEffect(() => {
    onCastRef.current = onCast;
  }, [onCast]);
  useEffect(() => {
    playerColorRef.current = playerColor;
  }, [playerColor]);
  useEffect(() => {
    loadoutRef.current = loadout;
  }, [loadout]);
  useEffect(() => {
    if (event) triggerEventRef.current(event);
  }, [event]);

  const hand = useHandTracker({
    videoRef,
    enabled: true,
    onStream: online?.onStream,
    marginX: 0.06,
    marginY: 0.06,
  });

  useEffect(() => {
    if (!containerRef.current || !drawingCanvasRef.current) return;
    const host = containerRef.current as HTMLDivElement;
    const canvas = drawingCanvasRef.current as HTMLCanvasElement;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();

    // 46-degree cinematic framing showing both duelists, turn halos, and high
    // meteor arcs. The rig pulls the camera back on portrait screens so both
    // duelists stay in frame instead of cropping at the edges.
    const rig = createArenaCameraRig({
      fov: 46,
      aspect: width / height,
      target: [0, 1.35, 0],
      offset: [0, 6.25, 15.6],
      designAspect: 1.35,
      minScale: 1,
      maxScale: 2.15,
      far: 120,
    });
    const camera = rig.camera;
    const baseCameraPos = rig.basePosition;
    const cameraLookAt = rig.target;

    const quality = getRenderQuality(1.5);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: "high-performance",
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false });
      } catch {
        return;
      }
    }
    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = quality.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const arenaEnv = createArenaEnvironment(scene, "wand", {
      renderer,
      floorY: -0.2,
    });
    const sanctum = createWandSanctum(scene);
    const vfx = createWandVfx(scene);

    scene.add(new THREE.AmbientLight(0x9fb4ff, 0.22));
    const key = new THREE.DirectionalLight(0xe0ebff, 2.45);
    key.position.set(5, 11, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(quality.lowPower ? 1024 : 2048, quality.lowPower ? 1024 : 2048);
    key.shadow.camera.left = -9;
    key.shadow.camera.right = 9;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -9;
    scene.add(key);

    const purpleLight = new THREE.PointLight(0xa855f7, 32, 28, 1.8);
    purpleLight.position.set(-5.5, 4.5, -4.5);
    scene.add(purpleLight);
    const cyanLight = new THREE.PointLight(0x22d3ee, 26, 26, 1.8);
    cyanLight.position.set(5.5, 4.5, 4.5);
    scene.add(cyanLight);

    // Bespoke 3D Arcane Wizard Duelists & Ornate Wands
    const playerDuelist = createWizardDuelist("player");
    playerDuelist.rig.position.set(0, 0.02, 4.7);
    scene.add(playerDuelist.rig);

    const opponentDuelist = createWizardDuelist("opponent");
    opponentDuelist.rig.position.set(0, 0.02, -4.7);
    opponentDuelist.rig.rotation.y = Math.PI;
    scene.add(opponentDuelist.rig);

    const armUp = new THREE.Vector3(0, 1, 0);
    const armDir = new THREE.Vector3();
    const playerHandTarget = new THREE.Vector3(0.45, 1.38, -0.78);
    const opponentHandTarget = new THREE.Vector3(0.45, 1.38, -0.78);
    const playerTip = new THREE.Vector3();
    const opponentTip = new THREE.Vector3();
    const playerBodyPos = new THREE.Vector3(0, 1.35, 4.7);
    const opponentBodyPos = new THREE.Vector3(0, 1.35, -4.7);
    const shakeOffset = new THREE.Vector3();

    let castPose: { rig: "player" | "opponent"; startedAt: number } | null =
      null;
    let recoilPose: { rig: "player" | "opponent"; startedAt: number } | null =
      null;
    let lastState: WandState | null = null;

    function refreshTips() {
      playerDuelist.wand.tip.getWorldPosition(playerTip);
      opponentDuelist.wand.tip.getWorldPosition(opponentTip);
    }

    victoryBurstRef.current = (winColor: WandColor) => {
      const isLocalWin = winColor === playerColorRef.current;
      const pos = isLocalWin ? playerBodyPos : opponentBodyPos;
      vfx.spawnVictoryFireworks(pos, isLocalWin ? 0x38bdf8 : 0xe879f9);
    };

    function triggerEvent(next: WandEvent) {
      refreshTips();
      const casterLocal = next.by === playerColorRef.current;
      const casterSide: "player" | "opponent" = casterLocal
        ? "player"
        : "opponent";
      const targetSide: "player" | "opponent" = casterLocal
        ? "opponent"
        : "player";

      const casterTip = casterLocal ? playerTip : opponentTip;
      const targetTip = casterLocal ? opponentTip : playerTip;
      const casterBody = casterLocal ? playerBodyPos : opponentBodyPos;
      const targetBody = casterLocal ? opponentBodyPos : playerBodyPos;

      if (next.spell === "meditate") {
        playWandCast("heal");
        castPose = { rig: casterSide, startedAt: performance.now() };
        if (casterLocal) playerDuelist.wand.setSpellTint(0x38bdf8, 2.2);
        else opponentDuelist.wand.setSpellTint(0x38bdf8, 2.2);
        const parts: string[] = [];
        if (next.manaGained && next.manaGained > 0) {
          parts.push(`+${next.manaGained} 💎`);
        }
        if (next.healed && next.healed > 0) {
          parts.push(`+${next.healed} HP`);
        }
        pushPopup(
          casterSide,
          `🧘 ${parts.join(" · ") || "MEDITATE"}`,
          "#38bdf8",
        );
        vfx.spawnSpell({
          event: next,
          casterLocal,
          casterTip,
          targetTip,
          casterBody,
          targetBody,
        });
        return;
      }

      playWandCast(next.spell);
      const meta = SPELL_META[next.spell];
      const spellHex = hexStringToNumber(meta.color);

      castPose = { rig: casterSide, startedAt: performance.now() };
      if (casterLocal) {
        playerDuelist.wand.setSpellTint(spellHex, 2.35);
      } else {
        opponentDuelist.wand.setSpellTint(spellHex, 2.35);
      }

      // Self-cast popups immediately
      if (next.spell === "shield") {
        pushPopup(casterSide, "🛡️ SHIELD", "#38bdf8");
      } else if (next.spell === "reflect") {
        pushPopup(casterSide, "🪞 MIRROR WARD", "#e879f9");
      } else if (next.spell === "heal" && next.healed) {
        pushPopup(casterSide, `+${next.healed} HP`, "#34d399");
      } else if (next.spell === "surge") {
        pushPopup(
          casterSide,
          next.healed ? `⚡ ×1.45 · +${next.healed} HP` : "⚡ SURGE ×1.45",
          "#2dd4bf",
        );
      }

      const spellForAudio = next.spell;
      vfx.spawnSpell({
        event: next,
        casterLocal,
        casterTip,
        targetTip,
        casterBody,
        targetBody,
        onImpact: () => {
          playWandImpact(spellForAudio, next.blocked);
          if (next.damage > 0) {
            recoilPose = { rig: targetSide, startedAt: performance.now() };
            const label = next.empoweredHit
              ? `-${next.damage} ⚡`
              : next.blocked
                ? `-${next.damage} PIERCE`
                : `-${next.damage}`;
            pushPopup(targetSide, label, meta.color);
          } else if (next.blocked) {
            pushPopup(targetSide, "🛡️ BLOCKED", "#67e8f9");
          }
          if (next.reflectedDamage && next.reflectedDamage > 0) {
            recoilPose = { rig: casterSide, startedAt: performance.now() };
            pushPopup(
              casterSide,
              `🪞 REFLECT -${next.reflectedDamage}`,
              "#e879f9",
            );
          }
          if (next.healed && next.healed > 0 && next.target !== next.by) {
            pushPopup(casterSide, `+${next.healed} HP`, "#34d399");
          }
        },
      });
    }
    triggerEventRef.current = triggerEvent;

    const ctx = canvas.getContext("2d");
    const glyphWorker = createGlyphRecognizerWorker();
    let previewToken = 0;
    let previewInFlight = false;
    let stroke: GlyphPoint[] = [];
    let strokeMode: StrokeMode = null;
    let pointerDown = false;
    let lastHandDrawAt = 0;
    let lastPreviewAt = 0;
    let lastSparkAt = 0;
    let livePreview: { glyph: GlyphKind; score: number } | null = null;
    const dpr = quality.pixelRatio;

    function resizeOverlay() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeOverlay();

    function normalizeStrokeIsotropic(raw: GlyphPoint[]): GlyphPoint[] {
      const scale = Math.max(1, Math.min(host.clientWidth, host.clientHeight));
      return raw.map((point) => ({
        x: point.x / scale,
        y: point.y / scale,
      }));
    }

    function clearStroke() {
      previewToken += 1;
      stroke = [];
      strokeMode = null;
      livePreview = null;
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    function finishStroke() {
      if (stroke.length < 10 || !ctx) {
        clearStroke();
        return;
      }
      const scale = Math.max(1, Math.min(host.clientWidth, host.clientHeight));
      const length = stroke.reduce(
        (total, point, index) =>
          index === 0
            ? 0
            : total +
              Math.hypot(
                point.x - stroke[index - 1].x,
                point.y - stroke[index - 1].y,
              ),
        0,
      );
      const normalized = normalizeStrokeIsotropic(stroke);
      clearStroke();
      if (length < scale * 0.12) {
        playWandFizzle();
        setFeedback("Draw a slightly larger shape so your wand can read it.");
        return;
      }
      const match = recognizeGlyphDetailed(normalized);
      if (!match) {
        playWandFizzle();
        setFeedback(
          "Glyph not recognised — try Circle, Triangle, Square, Zigzag, Figure-8, or Spiral.",
        );
        return;
      }
      castGlyph(match.glyph);
    }

    function castGlyph(glyph: GlyphKind) {
      const spell = spellForGlyph(glyph, loadoutRef.current);
      const st = stateRef.current;
      const me = playerColorRef.current;
      if (!canCastRef.current || st.winner) {
        playWandFizzle();
        setFeedback(st.winner ? "The duel is over." : "Wait for your turn!");
        return;
      }
      if (!isDummyRef.current && st.turn !== me) {
        playWandFizzle();
        setFeedback("Wait for your opponent's turn to finish.");
        return;
      }
      const cost = SPELL_MANA_COST[spell];
      const myManaNow = st.mana[me];
      if (!isDummyRef.current && myManaNow < cost) {
        playWandFizzle();
        setFeedback(
          `Need ${cost} 💎 for ${SPELL_META[spell].label} (you have ${myManaNow} 💎) — cast a cheaper spell or Meditate.`,
        );
        return;
      }
      if ((spell === "shield" || spell === "reflect") && st.shield[me]) {
        playWandFizzle();
        setFeedback("Your barrier is already active.");
        return;
      }
      if (spell === "heal" && st.health[me] >= WAND_MAX_HEALTH) {
        playWandFizzle();
        setFeedback("Already at full health.");
        return;
      }
      setFeedback(`Cast ${SPELL_META[spell].emoji} ${SPELL_META[spell].label} (-${cost} 💎)!`);
      onCastRef.current(spell);
    }
    castSpellRef.current = castGlyph;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      pointerDown = true;
      stroke = [];
      livePreview = null;
      strokeMode = "pointer";
      const rect = canvas.getBoundingClientRect();
      stroke.push({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pointerDown || strokeMode !== "pointer") return;
      const rect = canvas.getBoundingClientRect();
      const next = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      const prev = stroke[stroke.length - 1];
      const dist = prev ? Math.hypot(prev.x - next.x, prev.y - next.y) : 0;
      if (!prev || dist > 2.5) {
        stroke.push(next);
        if (prev) playWandDrawSparkle(Math.min(1, dist / 24));
      }
    };
    const endPointer = () => {
      if (strokeMode !== "pointer" || !pointerDown) return;
      pointerDown = false;
      finishStroke();
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointerleave", endPointer);

    let animationFrame = 0;
    let disposed = false;
    let lastFrameAt = performance.now();
    let lastRenderedAt = 0;

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;
      const nowSec = now * 0.001;

      arenaEnv.update(dt, nowSec);
      sanctum.update(dt, nowSec);
      playerDuelist.update(dt, nowSec);
      opponentDuelist.update(dt, nowSec);
      vfx.update(dt, now, nowSec);

      // Sync shields, empower auras, and 3D Active Turn Spotlight
      if (stateRef.current !== lastState) {
        lastState = stateRef.current;
        const me = playerColorRef.current;
        const opp: WandColor = me === "w" ? "b" : "w";
        vfx.updateShields(
          stateRef.current.shield[me],
          stateRef.current.reflect?.[me] ?? false,
          stateRef.current.shield[opp],
          stateRef.current.reflect?.[opp] ?? false,
          stateRef.current.empowered?.[me] ?? false,
          stateRef.current.empowered?.[opp] ?? false,
        );
        vfx.setActiveTurn(
          stateRef.current.winner
            ? null
            : stateRef.current.turn === me
              ? "player"
              : "opponent",
        );
      }

      const frame = hand.frameRef.current;
      const activelyPointing = frame.active && frame.gesture === "point";
      const continuingStroke =
        strokeMode === "hand" &&
        frame.active &&
        frame.gesture === "none" &&
        now - lastHandDrawAt < 110;
      const drawing =
        (activelyPointing || continuingStroke) && strokeMode !== "pointer";
      const activelyDrawingAny = drawing || pointerDown;

      // Live 3D wand-arm aiming, breathing & victory/defeat stance
      const breath = Math.sin(nowSec * 2.1);
      const blink = Math.abs(Math.sin(nowSec * 1.15)) > 0.985 ? 0.12 : 1;
      playerDuelist.idle.eyeL.scale.y = 0.68 * blink;
      playerDuelist.idle.eyeR.scale.y = 0.68 * blink;
      opponentDuelist.idle.eyeL.scale.y = 0.68 * blink;
      opponentDuelist.idle.eyeR.scale.y = 0.68 * blink;
      playerDuelist.idle.torso.rotation.z = breath * 0.015;
      opponentDuelist.idle.torso.rotation.z = -breath * 0.015;

      const winner = stateRef.current.winner;
      const playerWon = winner !== null && winner === playerColorRef.current;
      const opponentWon = winner !== null && winner !== playerColorRef.current;

      if (playerWon) {
        playerHandTarget.set(0.35, 2.25 + Math.sin(nowSec * 4) * 0.08, -0.55);
      } else if (opponentWon) {
        playerHandTarget.set(0.42, 0.95, -0.52);
      } else if (frame.active) {
        playerHandTarget.set(
          0.35 + frame.tipNdcX * 0.62,
          1.45 + frame.tipNdcY * 0.48,
          -0.86 - (frame.depth - 0.5) * 0.35,
        );
      } else {
        playerHandTarget.set(0.45, 1.38 + breath * 0.04, -0.78);
      }
      playerDuelist.hand.position.lerp(
        playerHandTarget,
        1 - Math.exp(-10 * dt),
      );
      armDir.subVectors(
        playerDuelist.hand.position,
        playerDuelist.shoulder.position,
      );
      const pLen = armDir.length();
      playerDuelist.armMesh.position
        .copy(playerDuelist.shoulder.position)
        .add(playerDuelist.hand.position)
        .multiplyScalar(0.5);
      playerDuelist.armMesh.scale.set(1, Math.max(pLen, 0.01), 1);
      if (pLen > 0.001) {
        playerDuelist.armMesh.quaternion.setFromUnitVectors(
          armUp,
          armDir.normalize(),
        );
      }

      if (opponentWon) {
        opponentHandTarget.set(0.35, 2.25 + Math.sin(nowSec * 4) * 0.08, -0.55);
      } else if (playerWon) {
        opponentHandTarget.set(0.42, 0.95, -0.52);
      } else {
        opponentHandTarget.set(
          0.45 + Math.sin(nowSec * 1.3) * 0.14,
          1.42 + Math.cos(nowSec * 1.7) * 0.08,
          -0.78,
        );
      }
      opponentDuelist.hand.position.lerp(
        opponentHandTarget,
        1 - Math.exp(-6 * dt),
      );
      armDir.subVectors(
        opponentDuelist.hand.position,
        opponentDuelist.shoulder.position,
      );
      const oLen = armDir.length();
      opponentDuelist.armMesh.position
        .copy(opponentDuelist.shoulder.position)
        .add(opponentDuelist.hand.position)
        .multiplyScalar(0.5);
      opponentDuelist.armMesh.scale.set(1, Math.max(oLen, 0.01), 1);
      if (oLen > 0.001) {
        opponentDuelist.armMesh.quaternion.setFromUnitVectors(
          armUp,
          armDir.normalize(),
        );
      }

      // Live 3D casting circle & wand-tip sparkles while drawing
      refreshTips();
      if (activelyDrawingAny) {
        const previewSpell = livePreview
          ? spellForGlyph(livePreview.glyph, loadoutRef.current)
          : null;
        const activeHex = previewSpell
          ? hexStringToNumber(SPELL_META[previewSpell].color)
          : 0xa78bfa;
        playerDuelist.wand.setSpellTint(activeHex, 1.95);
        vfx.setCastingCircle(true, playerTip, activeHex);
        if (now - lastSparkAt > 40) {
          lastSparkAt = now;
          vfx.emitWandSpark(playerTip, activeHex);
        }
      } else {
        vfx.setCastingCircle(false, playerTip, 0x38bdf8);
        playerDuelist.wand.setSpellTint(0x38bdf8, 1.0);
        opponentDuelist.wand.setSpellTint(0xe879f9, 1.0);
      }

      const w = host.clientWidth;
      const h = host.clientHeight;
      const tipX = ((frame.tipNdcX + 1) / 2) * w;
      const tipY = ((1 - frame.tipNdcY) / 2) * h;

      if (drawing) {
        if (strokeMode !== "hand") {
          stroke = [];
          livePreview = null;
          strokeMode = "hand";
        }
        const previous = stroke[stroke.length - 1];
        const dist = previous
          ? Math.hypot(previous.x - tipX, previous.y - tipY)
          : 0;
        if (!previous || dist > 2.5) {
          stroke.push({ x: tipX, y: tipY });
          if (previous) playWandDrawSparkle(Math.min(1, dist / 24));
        }
        if (activelyPointing) {
          lastHandDrawAt = now;
        }
      } else if (strokeMode === "hand") {
        if (now - lastHandDrawAt > 260) {
          finishStroke();
        }
      }

      // Live real-time spell preview while drawing
      if (
        stroke.length >= 14 &&
        now - lastPreviewAt > 85 &&
        !previewInFlight
      ) {
        lastPreviewAt = now;
        const token = previewToken + 1;
        previewToken = token;
        const points = normalizeStrokeIsotropic(stroke);
        if (glyphWorker) {
          previewInFlight = true;
          void glyphWorker
            .recognize(points)
            .then((match) => {
              previewInFlight = false;
              if (!disposed && token === previewToken) livePreview = match;
            })
            .catch(() => {
              previewInFlight = false;
              if (!disposed && token === previewToken) {
                livePreview = recognizeGlyphDetailed(points);
              }
            });
        } else {
          livePreview = recognizeGlyphDetailed(points);
        }
      }

      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Live glowing wand fingertip cursor
        if (frame.active) {
          ctx.save();
          const previewColor = livePreview
            ? SPELL_META[spellForGlyph(livePreview.glyph, loadoutRef.current)]
                .color
            : activelyPointing
              ? "#a78bfa"
              : "#38bdf8";
          ctx.beginPath();
          ctx.arc(tipX, tipY, activelyPointing ? 10 : 13, 0, Math.PI * 2);
          ctx.strokeStyle = previewColor;
          ctx.lineWidth = activelyPointing ? 2.5 : 1.5;
          if (!activelyPointing) ctx.setLineDash([4, 4]);
          ctx.shadowColor = previewColor;
          ctx.shadowBlur = activelyPointing ? 18 : 6;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tipX, tipY, activelyPointing ? 4 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.restore();
        }

        if (stroke.length > 1) {
          const previewSpell = livePreview
            ? spellForGlyph(livePreview.glyph, loadoutRef.current)
            : null;
          const trailColor = previewSpell
            ? SPELL_META[previewSpell].color
            : "#a78bfa";
          ctx.save();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = trailColor;
          ctx.shadowBlur = 24;
          ctx.strokeStyle = trailColor;
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(stroke[0].x, stroke[0].y);
          for (const point of stroke.slice(1)) {
            ctx.lineTo(point.x, point.y);
          }
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.fillStyle = "#ffffff";
          for (let i = 0; i < stroke.length; i += 6) {
            const pt = stroke[i];
            const r = 1.4 + ((i * 7) % 3) * 0.6;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            ctx.fill();
          }

          if (previewSpell) {
            const meta = SPELL_META[previewSpell];
            const myManaNow = stateRef.current.mana[playerColorRef.current];
            const canAfford = isDummyRef.current || myManaNow >= meta.manaCost;
            const label = canAfford
              ? `${meta.emoji} ${meta.label} (${meta.manaCost} 💎) · release to cast`
              : `${meta.emoji} ${meta.label} — need ${meta.manaCost} 💎`;
            let minY = Infinity;
            let avgX = 0;
            for (const pt of stroke) {
              if (pt.y < minY) minY = pt.y;
              avgX += pt.x;
            }
            avgX /= stroke.length;
            const pillY = Math.max(76, minY - 22);
            ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
            const textW = ctx.measureText(label).width;
            const pillX = Math.max(
              16,
              Math.min(w - textW - 28, avgX - textW / 2 - 10),
            );
            ctx.fillStyle = "rgba(9, 12, 20, 0.9)";
            ctx.strokeStyle = canAfford ? meta.color : "#fb7185";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY - 14, textW + 20, 24, 12);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = canAfford ? "#f8fafc" : "#fda4af";
            ctx.fillText(label, pillX + 10, pillY + 2);
          }
          ctx.restore();
        }
      }

      // Cast lean & hit recoil animations
      let playerLean = 0;
      let opponentLean = 0;
      if (castPose) {
        const elapsed = (now - castPose.startedAt) / 460;
        if (elapsed >= 1) {
          castPose = null;
        } else {
          const lean = Math.sin(elapsed * Math.PI) * 0.24;
          if (castPose.rig === "player") playerLean += lean;
          else opponentLean += lean;
        }
      }
      if (recoilPose) {
        const elapsed = (now - recoilPose.startedAt) / 360;
        if (elapsed >= 1) {
          recoilPose = null;
        } else {
          const knock = -Math.sin(elapsed * Math.PI) * 0.28;
          if (recoilPose.rig === "player") playerLean += knock;
          else opponentLean += knock;
        }
      }
      playerDuelist.idle.torso.rotation.x = playerLean;
      playerDuelist.idle.head.rotation.x = playerLean * 0.4;
      opponentDuelist.idle.torso.rotation.x = opponentLean;
      opponentDuelist.idle.head.rotation.x = opponentLean * 0.4;

      // Subtle cinematic camera shift toward active turn + smooth trauma shake
      const turnTargetZ =
        stateRef.current.winner !== null
          ? 0
          : stateRef.current.turn === playerColorRef.current
            ? 0.45
            : -0.45;
      cameraLookAt.z = damp(cameraLookAt.z, turnTargetZ, 3.5, dt);
      vfx.getCameraShakeOffset(shakeOffset);
      camera.position.copy(baseCameraPos).add(shakeOffset);
      camera.lookAt(cameraLookAt);

      renderer.render(scene, camera);
    }
    animate();

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      rig.resize(w, h);
      renderer.setSize(w, h);
      resizeOverlay();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      disposed = true;
      castSpellRef.current = () => {};
      glyphWorker?.dispose();
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      arenaEnv.dispose();
      sanctum.dispose();
      vfx.dispose();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endPointer);
      canvas.removeEventListener("pointerleave", endPointer);
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          for (const material of materials) material.dispose();
        }
      });
      scene.clear();
    };
    // The arena mounts once per player colour; props flow through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerColor]);

  const myHealth = state.health[playerColor];
  const myMana = state.mana[playerColor];
  const otherColor: WandColor = playerColor === "w" ? "b" : "w";
  const opponentHealth = state.health[otherColor];
  const opponentMana = state.mana[otherColor];
  const myShield = state.shield[playerColor];
  const myReflect = state.reflect?.[playerColor] ?? false;
  const myEmpowered = state.empowered?.[playerColor] ?? false;
  const opponentShieldActive = state.shield[otherColor];
  const opponentReflectActive = state.reflect?.[otherColor] ?? false;
  const opponentEmpoweredActive = state.empowered?.[otherColor] ?? false;
  const isMyTurn = isTrainingDummy || (canCast && state.turn === playerColor && !state.winner);
  const myHpPct = Math.max(0, Math.min(100, (myHealth / WAND_MAX_HEALTH) * 100));
  const oppHpPct = Math.max(0, Math.min(100, (opponentHealth / WAND_MAX_HEALTH) * 100));

  const winnerLabel =
    state.winner === null
      ? null
      : state.winner === playerColor
        ? "Victory · You win the duel"
        : "Defeat · Opponent wins";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#05040c] text-zinc-100 light:bg-[#efe7d7] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />
      <ArenaVignette />
      <canvas
        ref={drawingCanvasRef}
        className="absolute inset-0 z-10 h-full w-full touch-none"
      />

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onExit}>
          ← All Games
        </Button>
        {onChangeSpells && (
          <Button variant="outline" size="sm" onClick={onChangeSpells}>
            Spellbook
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
        <SoundToggleButton />
      </div>

      {/* Top Health, Mana & Turn HUD */}
      <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(72vw,40rem)] -translate-x-1/2">
        <div className="rounded-2xl border border-white/15 bg-black/65 p-3 shadow-[0_16px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl light:border-stone-300/70 light:bg-[#fffdf8]/90">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400">
            <span className={isMyTurn ? "font-bold text-cyan-300" : ""}>You</span>
            <Badge
              variant={
                state.winner
                  ? "warning"
                  : isMyTurn
                    ? "success"
                    : "info"
              }
              className="font-mono text-[10px]"
            >
              {state.winner
                ? "Duel Complete"
                : isTrainingDummy
                  ? "Free Practice · Unlimited Mana"
                  : isMyTurn
                    ? `Turn ${state.turnNumber} · Your Turn`
                    : `Turn ${state.turnNumber} · ${opponentName}'s Turn`}
            </Badge>
            <span className={!isMyTurn && !state.winner ? "font-bold text-fuchsia-300" : ""}>
              {opponentName}
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-4">
            <div>
              <div className="h-2.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${myHpPct}%` }}
                />
              </div>
              <div
                aria-label={`Your health ${myHealth}`}
                className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-zinc-200"
              >
                <span className="font-semibold">
                  {myHealth}/{WAND_MAX_HEALTH} HP
                </span>
                {myShield && (
                  <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] text-cyan-300">
                    {myReflect ? "🪞 Mirror" : "🛡️ Shield"}
                  </span>
                )}
                {myEmpowered && (
                  <span className="rounded bg-teal-500/20 px-1.5 py-0.5 text-[9px] text-teal-300">
                    ⚡ ×1.45
                  </span>
                )}
              </div>
              <ManaPips current={myMana} max={WAND_MAX_MANA} align="left" />
            </div>

            <div className="text-right">
              <div className="h-2.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="ml-auto h-full rounded-full bg-gradient-to-l from-fuchsia-400 to-rose-400 transition-all duration-300"
                  style={{ width: `${oppHpPct}%` }}
                />
              </div>
              <div
                aria-label={`Opponent health ${opponentHealth}`}
                className="mt-1 flex flex-wrap items-center justify-end gap-1.5 font-mono text-[10px] text-zinc-200"
              >
                {opponentEmpoweredActive && (
                  <span className="rounded bg-teal-500/20 px-1.5 py-0.5 text-[9px] text-teal-300">
                    ⚡ ×1.45
                  </span>
                )}
                {opponentShieldActive && (
                  <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[9px] text-fuchsia-300">
                    {opponentReflectActive ? "🪞 Mirror" : "🛡️ Shield"}
                  </span>
                )}
                <span className="font-semibold">
                  {opponentHealth}/{WAND_MAX_HEALTH} HP
                </span>
              </div>
              <ManaPips current={opponentMana} max={WAND_MAX_MANA} align="right" />
            </div>
          </div>
        </div>
      </div>

      {/* Floating Combat Text Popups */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {popups.map((popup, idx) => (
          <div
            key={popup.id}
            style={{
              color: popup.color,
              top: popup.side === "opponent" ? `${28 + (idx % 3) * 4}%` : `${56 + (idx % 3) * 4}%`,
            }}
            className="absolute left-1/2 -translate-x-1/2 animate-bounce rounded-full border border-white/15 bg-black/75 px-3.5 py-1 font-mono text-sm font-bold tracking-wide shadow-lg backdrop-blur-sm"
          >
            {popup.text}
          </div>
        ))}
      </div>

      <div className="absolute right-4 top-4 z-20 hidden w-44 lg:block">
        <HandCamPreview
          videoRef={videoRef}
          frameRef={hand.frameRef}
          status={hand.status}
          handActive={hand.handActive}
          gesture={hand.gesture}
          marginX={0.06}
          marginY={0.06}
        />
      </div>

      {online && (
        <OpponentCam
          roomCode={online.roomCode}
          color={online.color}
          peerName={online.peerName}
          connected={online.connected}
          remoteStream={online.remoteStream}
          emotion={null}
          mediaState={online.remoteStream ? "connected" : "connecting"}
          gameResult={online.gameResult}
          emote={null}
          onLeave={online.onLeave}
          onRematch={online.onRematch}
        />
      )}

      {winnerLabel && (
        <ArenaWinnerOverlay
          title={winnerLabel}
          subtitle={`Final vitality — You ${myHealth} HP · ${opponentName} ${opponentHealth} HP`}
          accent="#c084fc"
          onRematch={onRematch}
          onExit={onExit}
          rematchLabel="Duel again"
        />
      )}

      {/* Equipped 6-Spell Mana Deck Bar + Meditate Button */}
      <div className="absolute bottom-4 left-4 z-20 max-w-[min(92vw,64rem)] rounded-2xl border border-white/14 bg-black/70 p-3 shadow-[0_20px_50px_rgba(0,0,0,0.5)] backdrop-blur-xl light:border-stone-300/70 light:bg-[#fffdf8]/92">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
          <div className="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
            {GLYPH_SLOTS.map((glyphId) => {
              const spell = loadout[glyphId];
              const meta = SPELL_META[spell];
              const cost = SPELL_MANA_COST[spell];
              const affordable = isTrainingDummy || myMana >= cost;
              const disabled = !isMyTurn || !affordable;

              return (
                <button
                  key={glyphId}
                  type="button"
                  disabled={disabled}
                  title={`${GLYPH_LABELS[glyphId]} → ${meta.label} (${cost} Mana): ${meta.blurb}`}
                  onClick={() => castSpellRef.current(glyphId)}
                  className={`relative flex items-center gap-2 overflow-hidden rounded-lg border px-2.5 py-2 text-left transition ${
                    disabled
                      ? "cursor-not-allowed border-zinc-800 bg-zinc-950/60 opacity-45"
                      : "border-zinc-700/80 bg-zinc-900/80 hover:border-cyan-400/70 hover:bg-cyan-500/10"
                  }`}
                >
                  <GlyphIcon kind={glyphId} color={meta.color} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-mono text-[11px] font-semibold text-zinc-100">
                        {meta.emoji} {meta.label}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px]">
                      <span className="truncate text-zinc-400">
                        {GLYPH_LABELS[glyphId]}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1 py-0.2 font-bold ${
                          affordable
                            ? "bg-cyan-500/20 text-cyan-200"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {cost}💎
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {!isTrainingDummy && onPassTurn && (
            <button
              type="button"
              disabled={!isMyTurn}
              onClick={onPassTurn}
              className={`flex shrink-0 flex-col items-center justify-center rounded-lg border px-3.5 py-2 font-mono transition ${
                isMyTurn
                  ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25"
                  : "cursor-not-allowed border-zinc-800 bg-zinc-950/60 text-zinc-500 opacity-45"
              }`}
            >
              <span className="text-xs font-bold">🧘 Meditate</span>
              <span className="text-[9px] text-cyan-300/90">
                +{WAND_MEDITATE_MANA_BONUS}💎 · +{WAND_MEDITATE_HEAL} HP
              </span>
            </button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-[11px] text-amber-300/90">
            {feedback}
          </div>
          <div className="font-mono text-[10px] text-zinc-400">
            {statusMessage} · +{WAND_MANA_PER_TURN}💎 each turn
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-4 right-4 z-20 hidden rounded-lg border border-zinc-700/60 bg-black/60 px-3 py-2 text-right font-mono text-[11px] text-zinc-400 backdrop-blur-sm xl:block">
        <div>
          {playerColor === "w" ? "Archmage (White)" : "Sorcerer (Black)"} · ✦
        </div>
        <div className="text-[10px] text-zinc-500">
          Turn-Based · {WAND_MAX_HEALTH} HP · Mana Duel
        </div>
      </div>
    </div>
  );
}
