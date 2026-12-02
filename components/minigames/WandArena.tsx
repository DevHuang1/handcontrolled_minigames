"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import OpponentCam from "@/components/OpponentCam";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHandTracker } from "@/hooks/useHandTracker";
import { createHuman } from "@/lib/avatarModels3D";
import {
  GLYPHS,
  recognizeGlyph,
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
  const cooldownsRef = useRef<Record<Spell, number>>({
    shield: 0,
    bolt: 0,
    lightning: 0,
  });
  const [cooldowns, setCooldowns] = useState<Record<Spell, number>>({
    shield: 0,
    bolt: 0,
    lightning: 0,
  });
  const [clock, setClock] = useState(0);
  const [feedback, setFeedback] = useState("Draw a circle, triangle or zigzag.");

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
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
    const timer = window.setInterval(() => setClock(Date.now()), 250);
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
    scene.background = new THREE.Color(0x05040c);
    scene.fog = new THREE.Fog(0x05040c, 14, 30);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 7.2, 13.8);
    camera.lookAt(0, 1.25, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false });
      } catch {
        return;
      }
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0x9fb4ff, 0.5));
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
      new THREE.CylinderGeometry(6.4, 6.8, 0.35, 64),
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
      new THREE.TorusGeometry(5.1, 0.035, 8, 96),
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
    };
    const opponentIdle = opponentRig.userData.idle as {
      torso: THREE.Object3D;
      head: THREE.Object3D;
    };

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

    const boltMat = new THREE.MeshStandardMaterial({
      color: 0xfff1a8,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const boltMesh = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), boltMat);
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

    const flashes: { mesh: THREE.Mesh; startedAt: number }[] = [];
    const flashGeo = new THREE.SphereGeometry(0.3, 16, 12);
    function spawnFlash(position: THREE.Vector3, color: number) {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(flashGeo, material);
      mesh.position.copy(position);
      scene.add(mesh);
      flashes.push({ mesh, startedAt: performance.now() });
    }

    const playerTip = new THREE.Vector3();
    const opponentTip = new THREE.Vector3();
    const boltStart = new THREE.Vector3();
    const boltEnd = new THREE.Vector3();
    let boltStartedAt = 0;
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

    function triggerEvent(next: WandEvent) {
      tips();
      const casterLocal = next.by === playerColorRef.current;
      castPose = {
        rig: casterLocal ? "player" : "opponent",
        startedAt: performance.now(),
      };
      const caster = casterTips(next.by);
      const target = targetTips(next.by);
      if (next.spell === "shield") {
        spawnFlash(caster, 0x67e8f9);
        return;
      }
      if (next.spell === "bolt") {
        boltStart.copy(caster);
        boltEnd.copy(target);
        boltStartedAt = performance.now();
        boltActive = true;
        boltMesh.visible = true;
        return;
      }
      boltStart.copy(caster);
      boltEnd.copy(target);
      lightningStartedAt = performance.now();
      lightningActive = true;
      const points: THREE.Vector3[] = [];
      for (let index = 0; index <= 12; index += 1) {
        const t = index / 12;
        const point = caster.clone().lerp(target, t);
        if (index > 0 && index < 12) {
          point.x += (Math.random() - 0.5) * 0.35;
          point.y += (Math.random() - 0.5) * 0.25;
          point.z += (Math.random() - 0.5) * 0.2;
        }
        points.push(point);
      }
      lightningLine.geometry.dispose();
      lightningLine.geometry = new THREE.BufferGeometry().setFromPoints(points);
      lightningLine.visible = true;
      spawnFlash(target, next.blocked ? 0x67e8f9 : 0xf87171);
    }
    triggerEventRef.current = triggerEvent;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2);
    const hit = new THREE.Vector3();

    function squareFromPointer(clientX: number, clientY: number) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return { x: hit.x, z: hit.z };
    }

    const ctx = canvas.getContext("2d");
    let stroke: GlyphPoint[] = [];
    let strokeMode: StrokeMode = null;
    let pointerDown = false;
    let lastHandDrawAt = 0;
    const dpr = Math.min(window.devicePixelRatio, 2);
    function resizeOverlay() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeOverlay();

    function clearStroke() {
      stroke = [];
      strokeMode = null;
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    function finishStroke() {
      if (stroke.length < 8 || !ctx) {
        clearStroke();
        return;
      }
      const w = host.clientWidth;
      const h = host.clientHeight;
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
      const normalized = stroke.map((point) => ({
        x: point.x / w,
        y: point.y / h,
      }));
      clearStroke();
      if (length < Math.min(w, h) * 0.12) {
        setFeedback("Draw a bigger shape.");
        return;
      }
      const glyph = recognizeGlyph(normalized);
      if (!glyph) {
        setFeedback("Glyph not recognised — try a circle, triangle or zigzag.");
        return;
      }
      setFeedback(`Recognised ${glyph}.`);
      castGlyph(glyph);
    }

    function castGlyph(glyph: GlyphKind) {
      const spell = spellForGlyph(glyph);
      const now = Date.now();
      const until = cooldownsRef.current[spell];
      if (!canCastRef.current || stateRef.current.winner) {
        setFeedback("The duel is not active.");
        return;
      }
      if (now < until) {
        setFeedback(
          `${SPELL_META[spell].label} cooling down (${Math.ceil((until - now) / 1000)}s).`,
        );
        return;
      }
      cooldownsRef.current = { ...cooldownsRef.current, [spell]: now + SPELL_COOLDOWNS_MS[spell] };
      setCooldowns({ ...cooldownsRef.current });
      setFeedback(`Cast ${SPELL_META[spell].label}!`);
      onCastRef.current(spell);
    }

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      pointerDown = true;
      stroke = [];
      strokeMode = "pointer";
      const rect = canvas.getBoundingClientRect();
      stroke.push({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!pointerDown || strokeMode !== "pointer") return;
      const rect = canvas.getBoundingClientRect();
      stroke.push({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    });
    const endPointer = () => {
      if (strokeMode !== "pointer" || !pointerDown) return;
      pointerDown = false;
      finishStroke();
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointerleave", endPointer);

    let animationFrame = 0;
    let disposed = false;

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();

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
      const drawing =
        frame.active && frame.gesture === "point" && strokeMode !== "pointer";
      if (drawing) {
        const w = host.clientWidth;
        const h = host.clientHeight;
        const x = ((frame.tipNdcX + 1) / 2) * w;
        const y = ((1 - frame.tipNdcY) / 2) * h;
        if (strokeMode !== "hand") {
          stroke = [];
          strokeMode = "hand";
        }
        const previous = stroke[stroke.length - 1];
        if (!previous || Math.hypot(previous.x - x, previous.y - y) > 2) {
          stroke.push({ x, y });
        }
        lastHandDrawAt = now;
      } else if (strokeMode === "hand") {
        if (now - lastHandDrawAt > 140) {
          finishStroke();
        }
      }

      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (stroke.length > 1) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = "#a78bfa";
          ctx.shadowBlur = 18;
          ctx.strokeStyle = "rgba(221,214,254,0.95)";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(stroke[0].x, stroke[0].y);
          for (const point of stroke.slice(1)) {
            ctx.lineTo(point.x, point.y);
          }
          ctx.stroke();
          ctx.shadowBlur = 0;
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
        const t = Math.min(1, (now - boltStartedAt) / 420);
        boltMesh.position.copy(boltStart).lerp(boltEnd, t);
        if (t >= 1) {
          boltActive = false;
          boltMesh.visible = false;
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
        const t = (now - flash.startedAt) / 360;
        if (t >= 1) {
          scene.remove(flash.mesh);
          (flash.mesh.material as THREE.Material).dispose();
          flashes.splice(index, 1);
        } else {
          flash.mesh.scale.setScalar(1 + t * 2.4);
          (flash.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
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
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", endPointer);
      renderer.domElement.remove();
      renderer.dispose();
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
          ← Minigames
        </Button>
        <Badge variant="info">Wand Duel · 3D hand arena</Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
      </div>

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(70vw,36rem)] -translate-x-1/2">
        <div className="rounded-xl border border-violet-500/25 bg-black/55 p-3 backdrop-blur-md light:border-violet-300 light:bg-[#fffdf8]/90">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-zinc-400 light:text-stone-500">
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
                className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-400"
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
                className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-zinc-400"
              >
                {opponentShieldActive && <span title="Shield active">🛡️</span>}{" "}
                {opponentHealth} HP
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute right-4 top-4 z-20 w-40">
        <div className="rounded-xl border border-zinc-700/60 bg-black/55 p-1.5 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90">
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-24 w-full scale-x-[-1] rounded-md object-cover"
          />
          <div className="flex items-center justify-between px-1 pt-1 text-[10px] text-zinc-400 light:text-stone-600">
            <span className="uppercase tracking-wider">Camera</span>
            <span>
              {hand.status === "ready"
                ? hand.handActive
                  ? hand.gesture === "point"
                    ? "pointing"
                    : hand.gesture === "palm"
                      ? "palm"
                      : "hand"
                  : "no hand"
                : hand.status === "unavailable"
                  ? "off"
                  : "loading"}
            </span>
          </div>
        </div>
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

      <div className="absolute bottom-4 left-4 z-20 max-w-[min(78vw,50rem)] rounded-xl border border-violet-500/25 bg-black/60 p-3 backdrop-blur-md light:border-violet-300 light:bg-[#fffdf8]/90">
        <div className="flex flex-wrap items-center gap-2">
          {GLYPHS.map((glyph) => {
            const spell = glyph.spell;
            const until = cooldowns[spell];
            const remaining = clock === 0 ? 0 : Math.max(0, Math.ceil((until - clock) / 1000));
            return (
              <div
                key={spell}
                className="flex min-w-[7.5rem] items-center gap-2 rounded-lg border border-zinc-700/60 bg-zinc-900/60 px-2.5 py-1.5 light:border-stone-300 light:bg-white/70"
              >
                <span className="text-lg" aria-hidden="true">
                  {glyph.emoji}
                </span>
                <div>
                  <div className="text-xs font-semibold">{glyph.label}</div>
                  <div className="text-[10px] text-zinc-500 light:text-stone-500">
                    {remaining > 0 ? `${remaining}s` : SPELL_META[spell].label}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-2 text-[11px] text-zinc-400 light:text-stone-600">
          {feedback}
        </div>
        <div className="mt-1 text-[10px] text-zinc-500 light:text-stone-500">
          {statusMessage} · draw with your index finger or mouse
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-4 right-4 z-20 rounded-lg border border-zinc-700/60 bg-black/55 px-3 py-2 text-right text-[11px] text-zinc-400 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90 light:text-stone-600">
        <div>
          {playerColor === "w" ? "You are White" : "You are Black"} · ✦
        </div>
        <div className="text-[10px] text-zinc-500 light:text-stone-500">
          Circle · Triangle · Zigzag
        </div>
      </div>
    </div>
  );
}
