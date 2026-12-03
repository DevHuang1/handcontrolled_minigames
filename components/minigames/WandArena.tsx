"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import HandCamPreview from "@/components/HandCamPreview";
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
import { createHuman } from "@/lib/avatarModels3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import { createGlyphRecognizerWorker } from "@/lib/glyphRecognizerClient";
import {
  GLYPHS,
  recognizeGlyphDetailed,
  type GlyphKind,
  type GlyphPoint,
} from "@/lib/glyphs";
import {
  SPELL_COOLDOWNS_MS,
  SPELL_META,
  spellForGlyph,
  type Spell,
  type WandColor,
  type WandEvent,
  type WandState,
} from "@/lib/wandDuel";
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
  event: WandEvent | null;
  onCast: (spell: Spell) => void;
  onExit: () => void;
  onRematch: () => void;
  statusMessage: string;
  opponentName: string;
  online?: OnlineInfo;
};

type StrokeMode = "hand" | "pointer" | null;

function emptyCooldownRecord(): Record<Spell, number> {
  return {
    shield: 0,
    bolt: 0,
    frost: 0,
    lightning: 0,
    heal: 0,
    meteor: 0,
  };
}

function GlyphIcon({ kind, color }: { kind: GlyphKind; color: string }) {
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

export default function WandArena({
  state,
  playerColor,
  canCast,
  event,
  onCast,
  onExit,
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
  const onCastRef = useRef(onCast);
  const playerColorRef = useRef(playerColor);
  const triggerEventRef = useRef<(event: WandEvent) => void>(() => {});
  const castSpellRef = useRef<(glyph: GlyphKind) => void>(() => {});
  const cooldownsRef = useRef<Record<Spell, number>>(emptyCooldownRecord());
  const [cooldowns, setCooldowns] =
    useState<Record<Spell, number>>(emptyCooldownRecord);
  const [clock, setClock] = useState(0);
  const [feedback, setFeedback] = useState(
    "Point your index finger (or drag mouse) to draw any of the 6 glyphs.",
  );

  const prevWinnerRef = useRef(state.winner);
  useEffect(() => {
    if (state.winner && state.winner !== prevWinnerRef.current) {
      if (state.winner === playerColor) playGameWinSound();
      else playGameLoseSound();
    }
    prevWinnerRef.current = state.winner;
    stateRef.current = state;
  }, [state, playerColor]);
  useEffect(() => {
    canCastRef.current = canCast;
  }, [canCast]);
  useEffect(() => {
    onCastRef.current = onCast;
  }, [onCast]);
  useEffect(() => {
    playerColorRef.current = playerColor;
  }, [playerColor]);
  useEffect(() => {
    if (event) triggerEventRef.current(event);
  }, [event]);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const hand = useHandTracker({
    videoRef,
    enabled: true,
    onStream: online?.onStream,
  });

  useEffect(() => {
    if (!containerRef.current || !drawingCanvasRef.current) return;
    const host = containerRef.current as HTMLDivElement;
    const canvas = drawingCanvasRef.current as HTMLCanvasElement;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 7.6, 15.2);
    camera.lookAt(0, 1.25, 0);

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
    renderer.shadowMap.enabled = quality.shadows;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(renderer.domElement);

    const arenaEnv = createArenaEnvironment(scene, "wand", {
      renderer,
      floorY: -0.2,
    });

    scene.add(new THREE.AmbientLight(0x9fb4ff, 0.42));
    const key = new THREE.DirectionalLight(0xd9e4ff, 2.2);
    key.position.set(5, 10, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    scene.add(key);
    const purple = new THREE.PointLight(0xa855f7, 26, 24, 2);
    purple.position.set(-5, 4, -4);
    scene.add(purple);
    const cyan = new THREE.PointLight(0x22d3ee, 20, 22, 2);
    cyan.position.set(5, 4, 4);
    scene.add(cyan);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(9.0, 9.6, 0.35, 64),
      new THREE.MeshStandardMaterial({
        color: 0x161225,
        roughness: 0.82,
        metalness: 0.18,
      }),
    );
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    scene.add(floor);

    const rune = new THREE.Mesh(
      new THREE.TorusGeometry(7.2, 0.035, 8, 96),
      new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x6366f1,
        emissiveIntensity: 1.2,
        roughness: 0.3,
      }),
    );
    rune.rotation.x = -Math.PI / 2;
    rune.position.y = 0.01;
    scene.add(rune);

    const makeWand = (handGroup: THREE.Object3D, tint: number) => {
      const wand = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({
        color: 0x3b2417,
        roughness: 0.7,
      });
      const glow = new THREE.MeshStandardMaterial({
        color: tint,
        emissive: tint,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.026, 0.9, 10),
        wood,
      );
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = -0.42;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), glow);
      tip.position.z = -0.88;
      wand.add(shaft, tip);
      handGroup.add(wand);
      return { tip, glow };
    };

    const playerRig = createHuman("scholar");
    playerRig.position.set(0, 0, 4.7);
    scene.add(playerRig);
    const opponentRig = createHuman("scholar");
    opponentRig.position.set(0, 0, -4.7);
    opponentRig.rotation.y = Math.PI;
    scene.add(opponentRig);

    const playerWand = makeWand(
      playerRig.userData.hand as THREE.Object3D,
      0x67e8f9,
    );
    const opponentWand = makeWand(
      opponentRig.userData.hand as THREE.Object3D,
      0xf0abfc,
    );

    const playerIdle = playerRig.userData.idle as {
      torso: THREE.Object3D;
      head: THREE.Object3D;
      eyeL: THREE.Object3D;
      eyeR: THREE.Object3D;
    };
    const opponentIdle = opponentRig.userData.idle as {
      torso: THREE.Object3D;
      head: THREE.Object3D;
      eyeL: THREE.Object3D;
      eyeR: THREE.Object3D;
    };
    const playerShoulder = playerRig.userData.shoulder as THREE.Object3D;
    const playerHand = playerRig.userData.hand as THREE.Group;
    const playerArm = playerRig.userData.armMesh as THREE.Mesh;
    const opponentShoulder = opponentRig.userData.shoulder as THREE.Object3D;
    const opponentHand = opponentRig.userData.hand as THREE.Group;
    const opponentArm = opponentRig.userData.armMesh as THREE.Mesh;
    const armUp = new THREE.Vector3(0, 1, 0);
    const armDir = new THREE.Vector3();
    const playerHandTarget = new THREE.Vector3(0.45, 1.38, -0.78);
    const opponentHandTarget = new THREE.Vector3(0.45, 1.38, -0.78);

    const shieldMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.2,
      roughness: 0.1,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const playerShield = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 28, 20),
      shieldMaterial.clone(),
    );
    playerShield.position.set(0, 1.25, 4.7);
    playerShield.visible = false;
    scene.add(playerShield);
    const opponentShield = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 28, 20),
      shieldMaterial.clone(),
    );
    opponentShield.position.set(0, 1.25, -4.7);
    opponentShield.visible = false;
    scene.add(opponentShield);

    // Reusable spell projectile mesh (re-tinted per spell: Fire Bolt / Frost Nova / Meteor)
    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xfff1a8,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const boltMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 16, 12),
      boltMat,
    );
    boltMesh.visible = false;
    scene.add(boltMesh);

    const lightningMat = new THREE.LineBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 1,
    });
    const lightningLine = new THREE.Line(
      new THREE.BufferGeometry(),
      lightningMat,
    );
    lightningLine.visible = false;
    scene.add(lightningLine);

    const flashes: { mesh: THREE.Mesh; startedAt: number; scaleMax: number }[] =
      [];
    const flashGeo = new THREE.SphereGeometry(0.32, 16, 12);
    function spawnFlash(
      position: THREE.Vector3,
      color: number,
      scaleMax = 2.4,
    ) {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(flashGeo, material);
      mesh.position.copy(position);
      scene.add(mesh);
      flashes.push({ mesh, startedAt: performance.now(), scaleMax });
    }

    const playerTip = new THREE.Vector3();
    const opponentTip = new THREE.Vector3();
    const boltStart = new THREE.Vector3();
    const boltEnd = new THREE.Vector3();
    let boltStartedAt = 0;
    let boltDuration = 420;
    let boltArcHeight = 0.25;
    let boltImpactColor = 0xf59e0b;
    let boltActive = false;
    let lightningStartedAt = 0;
    let lightningActive = false;
    let castPose: {
      rig: "player" | "opponent";
      startedAt: number;
    } | null = null;
    let lastState: WandState | null = null;

    function tips() {
      playerWand.tip.getWorldPosition(playerTip);
      opponentWand.tip.getWorldPosition(opponentTip);
    }

    function casterTips(by: WandColor) {
      const local = by === playerColorRef.current;
      return local ? playerTip : opponentTip;
    }

    function targetTips(by: WandColor) {
      const local = by === playerColorRef.current;
      return local ? opponentTip : playerTip;
    }

    let activeBoltSpell: Spell = "bolt";
    let activeBoltBlocked = false;

    function triggerEvent(next: WandEvent) {
      tips();
      playWandCast(next.spell);
      const casterLocal = next.by === playerColorRef.current;
      castPose = {
        rig: casterLocal ? "player" : "opponent",
        startedAt: performance.now(),
      };
      const caster = casterTips(next.by);
      const target = targetTips(next.by);

      if (next.spell === "shield") {
        spawnFlash(caster, 0x67e8f9, 2.8);
        return;
      }
      if (next.spell === "heal") {
        spawnFlash(
          new THREE.Vector3(0, 1.35, casterLocal ? 4.7 : -4.7),
          0x34d399,
          3.4,
        );
        return;
      }
      if (next.spell === "bolt" || next.spell === "frost" || next.spell === "meteor") {
        activeBoltSpell = next.spell;
        activeBoltBlocked = next.blocked;
        boltStart.copy(
          next.spell === "meteor"
            ? new THREE.Vector3(target.x, 7.2, target.z * 0.35)
            : caster,
        );
        boltEnd.copy(target);
        boltStartedAt = performance.now();
        boltDuration = next.spell === "meteor" ? 560 : next.spell === "frost" ? 460 : 380;
        boltArcHeight = next.spell === "meteor" ? 1.6 : next.spell === "frost" ? 0.55 : 0.22;
        boltImpactColor =
          next.spell === "frost"
            ? 0x67e8f9
            : next.spell === "meteor"
              ? 0xfb7185
              : 0xf59e0b;
        boltMat.color.setHex(
          next.spell === "frost"
            ? 0xe0f2fe
            : next.spell === "meteor"
              ? 0xfda4af
              : 0xfff1a8,
        );
        boltMat.emissive.setHex(boltImpactColor);
        boltMesh.scale.setScalar(
          next.spell === "meteor" ? 2.4 : next.spell === "frost" ? 1.45 : 1.0,
        );
        boltActive = true;
        boltMesh.visible = true;
        return;
      }

      boltStart.copy(caster);
      boltEnd.copy(target);
      lightningStartedAt = performance.now();
      lightningActive = true;
      const points: THREE.Vector3[] = [];
      for (let index = 0; index <= 14; index += 1) {
        const t = index / 14;
        const point = caster.clone().lerp(target, t);
        if (index > 0 && index < 14) {
          point.x += (Math.random() - 0.5) * 0.42;
          point.y += (Math.random() - 0.5) * 0.28;
          point.z += (Math.random() - 0.5) * 0.22;
        }
        points.push(point);
      }
      lightningLine.geometry.dispose();
      lightningLine.geometry = new THREE.BufferGeometry().setFromPoints(points);
      lightningLine.visible = true;
      playWandImpact("lightning", next.blocked);
      spawnFlash(target, next.blocked ? 0x67e8f9 : 0xc4b5fd, 3.0);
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

    /**
     * Isotropic normalization using the smaller viewport dimension so
     * widescreen monitors never squash circles into ovals or squares into
     * rectangles before recognition.
     */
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
      const spell = spellForGlyph(match.glyph);
      setFeedback(
        `Recognised ${SPELL_META[spell].emoji} ${SPELL_META[spell].label} (${Math.round(match.score * 100)}%).`,
      );
      castGlyph(match.glyph);
    }

    function castGlyph(glyph: GlyphKind) {
      const spell = spellForGlyph(glyph);
      const now = Date.now();
      const until = cooldownsRef.current[spell];
      if (!canCastRef.current || stateRef.current.winner) {
        playWandFizzle();
        setFeedback("The duel is not active.");
        return;
      }
      if (now < until) {
        playWandFizzle();
        setFeedback(
          `${SPELL_META[spell].label} cooling down (${Math.ceil((until - now) / 1000)}s).`,
        );
        return;
      }
      cooldownsRef.current = {
        ...cooldownsRef.current,
        [spell]: now + SPELL_COOLDOWNS_MS[spell],
      };
      setCooldowns({ ...cooldownsRef.current });
      setFeedback(`Cast ${SPELL_META[spell].emoji} ${SPELL_META[spell].label}!`);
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
      rune.rotation.z += dt * 0.16;

      if (stateRef.current !== lastState) {
        lastState = stateRef.current;
        playerShield.visible = stateRef.current.shield[playerColorRef.current];
        opponentShield.visible =
          stateRef.current.shield[
            playerColorRef.current === "w" ? "b" : "w"
          ];
      }
      const pulse = 1 + Math.sin(now * 0.004) * 0.04;
      playerShield.scale.setScalar(pulse);
      opponentShield.scale.setScalar(pulse);

      const frame = hand.frameRef.current;
      // Allow brief gesture flicker ("none") while actively drawing so fast
      // circular or spiral strokes aren't chopped mid-flight.
      const activelyPointing = frame.active && frame.gesture === "point";
      const continuingStroke =
        strokeMode === "hand" &&
        frame.active &&
        frame.gesture === "none" &&
        now - lastHandDrawAt < 180;
      const drawing =
        (activelyPointing || continuingStroke) && strokeMode !== "pointer";

      // Live 3D wand-arm aiming & breathing for both duelist avatars
      const breath = Math.sin(nowSec * 2.1);
      const blink = Math.abs(Math.sin(nowSec * 1.15)) > 0.985 ? 0.12 : 1;
      playerIdle.eyeL.scale.y = 0.68 * blink;
      playerIdle.eyeR.scale.y = 0.68 * blink;
      opponentIdle.eyeL.scale.y = 0.68 * blink;
      opponentIdle.eyeR.scale.y = 0.68 * blink;
      playerIdle.torso.rotation.z = breath * 0.015;
      opponentIdle.torso.rotation.z = -breath * 0.015;

      if (frame.active) {
        playerHandTarget.set(
          0.35 + frame.tipNdcX * 0.62,
          1.45 + frame.tipNdcY * 0.48,
          -0.86 - (frame.depth - 0.5) * 0.35,
        );
      } else {
        playerHandTarget.set(0.45, 1.38 + breath * 0.04, -0.78);
      }
      playerHand.position.lerp(playerHandTarget, 1 - Math.exp(-10 * dt));
      armDir.subVectors(playerHand.position, playerShoulder.position);
      const pLen = armDir.length();
      playerArm.position
        .copy(playerShoulder.position)
        .add(playerHand.position)
        .multiplyScalar(0.5);
      playerArm.scale.set(1, Math.max(pLen, 0.01), 1);
      if (pLen > 0.001) {
        playerArm.quaternion.setFromUnitVectors(armUp, armDir.normalize());
      }

      opponentHandTarget.set(
        0.45 + Math.sin(nowSec * 1.3) * 0.12,
        1.4 + Math.cos(nowSec * 1.7) * 0.06,
        -0.78,
      );
      opponentHand.position.lerp(opponentHandTarget, 1 - Math.exp(-6 * dt));
      armDir.subVectors(opponentHand.position, opponentShoulder.position);
      const oLen = armDir.length();
      opponentArm.position
        .copy(opponentShoulder.position)
        .add(opponentHand.position)
        .multiplyScalar(0.5);
      opponentArm.scale.set(1, Math.max(oLen, 0.01), 1);
      if (oLen > 0.001) {
        opponentArm.quaternion.setFromUnitVectors(armUp, armDir.normalize());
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
        const dist = previous ? Math.hypot(previous.x - tipX, previous.y - tipY) : 0;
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

      // Live real-time spell preview while drawing. The template matcher runs
      // in a worker so a long stroke never stalls the arena animation.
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

        // Draw live glowing wand fingertip cursor whenever hand is visible
        if (frame.active) {
          ctx.save();
          const previewColor = livePreview
            ? SPELL_META[spellForGlyph(livePreview.glyph)].color
            : activelyPointing
              ? "#a78bfa"
              : "#38bdf8";
          ctx.beginPath();
          ctx.arc(tipX, tipY, activelyPointing ? 9 : 12, 0, Math.PI * 2);
          ctx.strokeStyle = previewColor;
          ctx.lineWidth = activelyPointing ? 2.5 : 1.5;
          if (!activelyPointing) ctx.setLineDash([4, 4]);
          ctx.shadowColor = previewColor;
          ctx.shadowBlur = activelyPointing ? 16 : 6;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tipX, tipY, activelyPointing ? 3.5 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.restore();
        }

        if (stroke.length > 1) {
          const trailColor = livePreview
            ? SPELL_META[spellForGlyph(livePreview.glyph)].color
            : "#a78bfa";
          ctx.save();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = trailColor;
          ctx.shadowBlur = 20;
          ctx.strokeStyle = trailColor;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(stroke[0].x, stroke[0].y);
          for (const point of stroke.slice(1)) {
            ctx.lineTo(point.x, point.y);
          }
          ctx.stroke();

          // Bright white inner core for crisp wand-spark readability
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.lineWidth = 2;
          ctx.stroke();

          // Live spell recognition badge right above the stroke
          if (livePreview) {
            const spell = spellForGlyph(livePreview.glyph);
            const meta = SPELL_META[spell];
            const label = `${meta.emoji} ${meta.label} · release to cast`;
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
            ctx.fillStyle = "rgba(9, 12, 20, 0.85)";
            ctx.strokeStyle = meta.color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY - 14, textW + 20, 24, 12);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.fillText(label, pillX + 10, pillY + 2);
          }
          ctx.restore();
        }
      }

      if (castPose) {
        const elapsed = (now - castPose.startedAt) / 500;
        if (elapsed >= 1) {
          playerIdle.torso.rotation.x = 0;
          playerIdle.head.rotation.x = 0;
          opponentIdle.torso.rotation.x = 0;
          opponentIdle.head.rotation.x = 0;
          castPose = null;
        } else {
          const lean = Math.sin(elapsed * Math.PI) * 0.2;
          if (castPose.rig === "player") {
            playerIdle.torso.rotation.x = lean;
            playerIdle.head.rotation.x = lean * 0.4;
          } else {
            opponentIdle.torso.rotation.x = lean;
            opponentIdle.head.rotation.x = lean * 0.4;
          }
        }
      }

      if (boltActive) {
        const t = Math.min(1, (now - boltStartedAt) / boltDuration);
        boltMesh.position.copy(boltStart).lerp(boltEnd, t);
        boltMesh.position.y += Math.sin(t * Math.PI) * boltArcHeight;
        if (t >= 1) {
          boltActive = false;
          boltMesh.visible = false;
          playWandImpact(activeBoltSpell, activeBoltBlocked);
          spawnFlash(
            boltEnd,
            boltImpactColor,
            boltImpactColor === 0xfb7185 ? 4.0 : 2.6,
          );
        }
      }

      if (lightningActive) {
        const t = (now - lightningStartedAt) / 320;
        lightningMat.opacity = Math.max(0, 1 - t);
        if (t >= 1) {
          lightningActive = false;
          lightningLine.visible = false;
        }
      }

      for (let index = flashes.length - 1; index >= 0; index -= 1) {
        const flash = flashes[index];
        const t = (now - flash.startedAt) / 380;
        if (t >= 1) {
          scene.remove(flash.mesh);
          (flash.mesh.material as THREE.Material).dispose();
          flashes.splice(index, 1);
        } else {
          flash.mesh.scale.setScalar(1 + t * flash.scaleMax);
          (flash.mesh.material as THREE.MeshBasicMaterial).opacity =
            0.9 * (1 - t);
        }
      }

      renderer.render(scene, camera);
    }
    animate();

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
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
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endPointer);
      canvas.removeEventListener("pointerleave", endPointer);
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      playerShield.material.dispose();
      opponentShield.material.dispose();
      shieldMaterial.dispose();
      boltMat.dispose();
      lightningMat.dispose();
      lightningLine.geometry.dispose();
      flashGeo.dispose();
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
  const otherColor: WandColor = playerColor === "w" ? "b" : "w";
  const opponentHealth = state.health[otherColor];
  const myShield = state.shield[playerColor];
  const opponentShieldActive = state.shield[otherColor];
  const winnerLabel =
    state.winner === null
      ? null
      : state.winner === playerColor
        ? "You win"
        : "You lose";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#05040c] text-zinc-100 light:bg-[#efe7d7] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />
      <canvas
        ref={drawingCanvasRef}
        className="absolute inset-0 z-10 h-full w-full touch-none"
      />

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>
          ← All Games
        </Button>
        <Badge variant="accent" className="font-mono text-[10px]">
          Wand Duel · 6-Spell Arena
        </Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
        <SoundToggleButton />
      </div>

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(70vw,36rem)] -translate-x-1/2">
        <div className="sentio-card rounded-xl p-3">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400 light:text-stone-500">
            <span>You</span>
            <span>{opponentName}</span>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all"
                  style={{ width: `${myHealth}%` }}
                />
              </div>
              <div
                aria-label={`Your health ${myHealth}`}
                className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-zinc-400"
              >
                {myHealth} HP {myShield && <span title="Shield active">🛡️</span>}
              </div>
            </div>
            <div className="text-right">
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200">
                <div
                  className="ml-auto h-full rounded-full bg-gradient-to-l from-fuchsia-400 to-rose-400 transition-all"
                  style={{ width: `${opponentHealth}%` }}
                />
              </div>
              <div
                aria-label={`Opponent health ${opponentHealth}`}
                className="mt-0.5 flex items-center justify-end gap-1 font-mono text-[10px] text-zinc-400"
              >
                {opponentShieldActive && <span title="Shield active">🛡️</span>}{" "}
                {opponentHealth} HP
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute right-4 top-4 z-20 w-44">
        <HandCamPreview
          videoRef={videoRef}
          frameRef={hand.frameRef}
          status={hand.status}
          handActive={hand.handActive}
          gesture={hand.gesture}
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
        <div className="pointer-events-none absolute left-1/2 top-32 z-30 -translate-x-1/2 rounded-full border border-amber-400/60 bg-black/75 px-6 py-2 text-lg font-semibold text-amber-200 shadow-2xl backdrop-blur-md light:border-amber-500 light:bg-amber-50 light:text-amber-900">
          {winnerLabel}
        </div>
      )}

      <div className="sentio-card absolute bottom-4 left-4 z-20 max-w-[min(86vw,54rem)] rounded-xl p-3">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          {GLYPHS.map((glyph) => {
            const spell = glyph.spell;
            const until = cooldowns[spell];
            const remaining =
              clock === 0 ? 0 : Math.max(0, Math.ceil((until - clock) / 1000));
            return (
              <button
                key={spell}
                type="button"
                title={`${glyph.blurb} — tap to cast instantly`}
                onClick={() => castSpellRef.current(glyph.id)}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition hover:border-violet-300/60 hover:bg-violet-500/10 ${
                  remaining > 0
                    ? "border-zinc-800 bg-zinc-950/50 opacity-55 light:border-stone-300/60 light:bg-stone-100/60"
                    : "border-zinc-700/70 bg-zinc-900/70 light:border-stone-300 light:bg-white/80"
                }`}
              >
                <GlyphIcon kind={glyph.id} color={glyph.color} />
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11px] font-semibold">
                    {glyph.emoji} {glyph.label}
                  </div>
                  <div className="truncate text-[10px] text-zinc-400 light:text-stone-500">
                    {remaining > 0 ? `${remaining}s` : SPELL_META[spell].label}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-2 font-mono text-[11px] text-amber-300/90 light:text-amber-900">
          {feedback}
        </div>
        <div className="mt-0.5 text-[10px] text-zinc-400 light:text-stone-600">
          {statusMessage} · or tap a spell card
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-4 right-4 z-20 hidden rounded-lg border border-zinc-700/60 bg-black/55 px-3 py-2 text-right font-mono text-[11px] text-zinc-400 backdrop-blur-sm xl:block light:border-stone-300 light:bg-[#fffdf8]/90 light:text-stone-600">
        <div>
          {playerColor === "w" ? "You are White" : "You are Black"} · ✦
        </div>
        <div className="text-[10px] text-zinc-500 light:text-stone-500">
          6 Arcane Glyphs Ready
        </div>
      </div>
    </div>
  );
}
