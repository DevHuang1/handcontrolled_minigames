"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SoundToggleButton from "@/components/SoundToggleButton";
import HandCamPreview from "@/components/HandCamPreview";
import OpponentCam from "@/components/OpponentCam";
import { useHandTracker } from "@/hooks/useHandTracker";
import {
  playGameLoseSound,
  playGameWinSound,
  playPingPongBounce,
  playPingPongNet,
  playPingPongPaddle,
  playPingPongPoint,
} from "@/lib/audio";
import {
  createArenaEnvironment,
  createStudioFloorTexture,
} from "@/lib/arenaEnvironment3D";
import { createHuman, createRobot } from "@/lib/avatarModels3D";
import { createAvatarPresence } from "@/lib/avatarPresence3D";
import {
  createNetMeshTexture,
  createRacketArenaVfx,
  type ShotVisualStyle,
} from "@/lib/racketArenaVfx3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  PONG_BALL_RADIUS,
  PONG_PADDLE_MAX_X,
  PONG_PADDLE_Z,
  PONG_TABLE_HALF_LENGTH,
  PONG_TABLE_HALF_WIDTH,
  PONG_TABLE_Y,
  PONG_WIN_SCORE,
  opponentOf,
  predictPongAiIntercept,
  predictPongBounce,
  stepPongRally,
  type PongBallState,
  type PongColor,
  type PongScores,
  type PongSnapshot,
} from "@/lib/pingPong";
import type { GameResult } from "@/lib/puzzleProgress";

type OnlineInfo = {
  roomCode: string | null;
  color: PongColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  gameResult: GameResult | null;
  onLeave: () => void;
  onRematch: () => void;
  onStream: (stream: MediaStream | null) => void;
};

type PingPongArenaProps = {
  role: "host" | "guest" | "practice";
  playerColor: PongColor;
  scores: PongScores;
  server: PongColor;
  winner: PongColor | null;
  rallyKey: number;
  remotePaddle: number;
  snapshot: PongSnapshot | null;
  onPoint: (winner: PongColor) => void;
  onLocalPaddle: (x: number) => void;
  onSnapshot: (snapshot: PongSnapshot) => void;
  onExit: () => void;
  onRematch: () => void;
  statusMessage: string;
  opponentName: string;
  online?: OnlineInfo;
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/**
 * Pro 5-ply table tennis paddle with red/black dual rubber faces, laminated
 * wood core, protective edge tape, flared ergonomic handle with inlaid stripe,
 * and hit-flash emissive rim.
 */
function paddleMesh(primaryRubberHex: number, accentHex: number) {
  const group = new THREE.Group();

  const frontRubberMat = new THREE.MeshStandardMaterial({
    color: primaryRubberHex,
    roughness: 0.48,
    metalness: 0.06,
  });
  const backRubberMat = new THREE.MeshStandardMaterial({
    color: primaryRubberHex === 0xef4444 ? 0x111827 : 0xdc2626,
    roughness: 0.48,
    metalness: 0.06,
  });
  const woodCoreMat = new THREE.MeshStandardMaterial({
    color: 0xd4a373,
    roughness: 0.62,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x6b4226,
    roughness: 0.68,
  });
  const edgeTapeMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.25,
    roughness: 0.3,
    metalness: 0.35,
  });

  const bladeGroup = new THREE.Group();
  bladeGroup.scale.set(1.06, 1.24, 1);

  const woodCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.022, 36),
    woodCoreMat,
  );
  woodCore.rotation.x = Math.PI / 2;
  woodCore.castShadow = true;

  const frontSheet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.276, 0.276, 0.012, 36),
    frontRubberMat,
  );
  frontSheet.rotation.x = Math.PI / 2;
  frontSheet.position.z = 0.016;

  const backSheet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.276, 0.276, 0.012, 36),
    backRubberMat,
  );
  backSheet.rotation.x = Math.PI / 2;
  backSheet.position.z = -0.016;

  const edgeRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.282, 0.016, 10, 36),
    edgeTapeMat,
  );

  bladeGroup.add(woodCore, frontSheet, backSheet, edgeRim);

  // Flared ergonomic wooden handle + center inlay stripe
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.058, 0.32, 16),
    darkWoodMat,
  );
  handle.scale.set(1.15, 1, 0.68);
  handle.position.y = -0.44;
  handle.castShadow = true;

  const inlay = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.31, 0.072),
    edgeTapeMat,
  );
  inlay.position.y = -0.44;

  const collar = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.06, 0.046),
    woodCoreMat,
  );
  collar.position.y = -0.28;

  group.add(bladeGroup, collar, handle, inlay);
  group.userData.flashMat = edgeTapeMat;
  return group;
}

/**
 * 3D hand-controlled ping pong.
 *
 * Host owns ball simulation and streams snapshots; guest interpolates and sends
 * paddle X. Push forward or Left-Click / Spacebar to unleash a Power Smash;
 * lateral swipes impart sidespin curve.
 */
export default function PingPongArena({
  role,
  playerColor,
  scores,
  server,
  winner,
  rallyKey,
  remotePaddle,
  snapshot,
  onPoint,
  onLocalPaddle,
  onSnapshot,
  onExit,
  onRematch,
  statusMessage,
  opponentName,
  online,
}: PingPongArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scoresRef = useRef(scores);
  const serverRef = useRef(server);
  const winnerRef = useRef(winner);
  const rallyKeyRef = useRef(rallyKey);
  const remotePaddleRef = useRef(remotePaddle);
  const snapshotRef = useRef(snapshot);
  const onPointRef = useRef(onPoint);
  const onLocalPaddleRef = useRef(onLocalPaddle);
  const onSnapshotRef = useRef(onSnapshot);

  const [rallyCount, setRallyCount] = useState(0);
  const [callout, setCallout] = useState<{ text: string; tone: "cyan" | "amber" | "rose" | "emerald" } | null>(null);
  const calloutTimerRef = useRef<number | null>(null);

  const triggerCallout = (
    text: string,
    tone: "cyan" | "amber" | "rose" | "emerald",
  ) => {
    setCallout({ text, tone });
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
    }
    calloutTimerRef.current = window.setTimeout(() => {
      setCallout(null);
    }, 900);
  };
  const triggerCalloutRef = useRef(triggerCallout);
  triggerCalloutRef.current = triggerCallout;

  const prevScoresRef = useRef(scores);
  const prevWinnerRef = useRef(winner);
  useEffect(() => {
    const prev = prevScoresRef.current;
    if (scores.w > prev.w || scores.b > prev.b) {
      const scorer: PongColor = scores.w > prev.w ? "w" : "b";
      playPingPongPoint(scorer === playerColor);
    }
    prevScoresRef.current = scores;
    scoresRef.current = scores;
  }, [scores, playerColor]);
  useEffect(() => { serverRef.current = server; }, [server]);
  useEffect(() => {
    if (winner && winner !== prevWinnerRef.current) {
      if (winner === playerColor) playGameWinSound();
      else playGameLoseSound();
    }
    prevWinnerRef.current = winner;
    winnerRef.current = winner;
  }, [winner, playerColor]);
  useEffect(() => { rallyKeyRef.current = rallyKey; }, [rallyKey]);
  useEffect(() => { remotePaddleRef.current = remotePaddle; }, [remotePaddle]);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  useEffect(() => { onPointRef.current = onPoint; }, [onPoint]);
  useEffect(() => { onLocalPaddleRef.current = onLocalPaddle; }, [onLocalPaddle]);
  useEffect(() => { onSnapshotRef.current = onSnapshot; }, [onSnapshot]);

  useEffect(() => {
    return () => {
      if (calloutTimerRef.current !== null) {
        window.clearTimeout(calloutTimerRef.current);
      }
    };
  }, []);

  const hand = useHandTracker({
    videoRef,
    enabled: true,
    onStream: online?.onStream,
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const host = containerRef.current as HTMLDivElement;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();
    // Wider 54-degree championship camera so wide crosscourt angles & opponent stay in full view
    const camera = new THREE.PerspectiveCamera(54, width / height, 0.1, 120);
    const localSign = playerColor === "w" ? 1 : -1;
    const baseCamPos = new THREE.Vector3();
    const camLookAt = new THREE.Vector3(0, 0.85, -localSign * 0.2);
    const placeCamera = () => {
      const aspect = host.clientWidth / Math.max(1, host.clientHeight);
      const framing = Math.min(
        1.75,
        Math.max(0.96, 1.3 / Math.max(0.45, aspect)),
      );
      baseCamPos.set(0, 6.5 * framing, localSign * 12.6 * framing);
      camera.position.copy(baseCamPos);
      camera.lookAt(camLookAt);
    };
    placeCamera();

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.5);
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
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = quality.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const arenaEnv = createArenaEnvironment(scene, "pong", {
      renderer,
      floorY: -0.05,
    });
    const floorTex = createStudioFloorTexture("#09131e", "#1e3a5f");
    const vfx = createRacketArenaVfx(scene, {
      trailLength: 20,
      trailRadius: 0.044,
      markerRadius: 0.24,
      lowPower: quality.lowPower,
    });

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.5));
    const key = new THREE.DirectionalLight(0xfff3dc, 2.5);
    key.position.set(4, 11, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    scene.add(key);
    const rimCyan = new THREE.PointLight(0x38bdf8, 22, 28, 1.8);
    rimCyan.position.set(-5.5, 4.5, -4.5);
    scene.add(rimCyan);
    const warmRim = new THREE.PointLight(0xf97316, 16, 26, 1.8);
    warmRim.position.set(5.5, 4.5, 4.5);
    scene.add(warmRim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 54),
      new THREE.MeshStandardMaterial({
        color: floorTex ? 0xffffff : 0x0b1220,
        ...(floorTex ? { map: floorTex } : {}),
        roughness: 0.82,
        metalness: 0.12,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    floor.receiveShadow = true;
    scene.add(floor);

    // Championship table top + thick metallic apron + LED underglow strip
    const tableW = PONG_TABLE_HALF_WIDTH * 2 + 0.14;
    const tableL = PONG_TABLE_HALF_LENGTH * 2 + 0.14;
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(tableW, 0.1, tableL),
      new THREE.MeshStandardMaterial({
        color: 0x0f4c5c,
        roughness: 0.42,
        metalness: 0.1,
      }),
    );
    table.position.y = PONG_TABLE_Y - 0.05;
    table.receiveShadow = true;
    table.castShadow = true;
    scene.add(table);

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(tableW - 0.16, 0.09, tableL - 0.16),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.4,
        metalness: 0.72,
      }),
    );
    apron.position.y = PONG_TABLE_Y - 0.145;
    scene.add(apron);

    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(tableW - 0.12, 0.02, tableL - 0.12),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.55,
      }),
    );
    ledStrip.position.y = PONG_TABLE_Y - 0.105;
    scene.add(ledStrip);

    // Crisp white table lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.008, PONG_TABLE_HALF_LENGTH * 2),
      lineMat,
    );
    centerLine.position.set(0, PONG_TABLE_Y + 0.006, 0);
    scene.add(centerLine);
    for (const sign of [-1, 1]) {
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(PONG_TABLE_HALF_WIDTH * 2, 0.008, 0.03),
        lineMat,
      );
      edge.position.set(0, PONG_TABLE_Y + 0.006, sign * PONG_TABLE_HALF_LENGTH);
      scene.add(edge);
      const sideEdge = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.008, PONG_TABLE_HALF_LENGTH * 2),
        lineMat,
      );
      sideEdge.position.set(sign * PONG_TABLE_HALF_WIDTH, PONG_TABLE_Y + 0.006, 0);
      scene.add(sideEdge);
    }

    // Pro tournament A-frame steel legs + horizontal cross-braces
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.78,
    });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.9 });
    for (const sz of [-1, 1]) {
      const zPos = sz * (PONG_TABLE_HALF_LENGTH - 0.45);
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.11), steelMat);
        leg.position.set(sx * (PONG_TABLE_HALF_WIDTH - 0.35), 0.31, zPos);
        leg.rotation.z = sx * 0.12;
        leg.castShadow = true;
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.04, 12), padMat);
        pad.position.set(sx * (PONG_TABLE_HALF_WIDTH - 0.31), -0.03, zPos);
        scene.add(leg, pad);
      }
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(PONG_TABLE_HALF_WIDTH * 1.65, 0.06, 0.06),
        steelMat,
      );
      brace.position.set(0, 0.24, zPos);
      scene.add(brace);
    }
    const spine = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.07, PONG_TABLE_HALF_LENGTH * 1.55),
      steelMat,
    );
    spine.position.set(0, 0.24, 0);
    scene.add(spine);

    // Pro woven net + crisp white top tape + metallic C-clamps
    const netTex = createNetMeshTexture(40, 8);
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      ...(netTex ? { map: netTex, alphaTest: 0.05 } : { wireframe: true }),
      transparent: true,
      opacity: netTex ? 0.82 : 0.35,
      side: THREE.DoubleSide,
      roughness: 0.65,
    });
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(PONG_TABLE_HALF_WIDTH * 2 + 0.18, 0.32, 16, 4),
      netMat,
    );
    net.position.set(0, PONG_TABLE_Y + 0.16, 0);
    scene.add(net);

    const netTopTape = new THREE.Mesh(
      new THREE.BoxGeometry(PONG_TABLE_HALF_WIDTH * 2 + 0.2, 0.036, 0.02),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.15,
        roughness: 0.4,
      }),
    );
    netTopTape.position.set(0, PONG_TABLE_Y + 0.32, 0);
    scene.add(netTopTape);

    const clampMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.85,
      roughness: 0.24,
    });
    for (const side of [-1, 1]) {
      const px = side * (PONG_TABLE_HALF_WIDTH + 0.1);
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.38, 12),
        clampMat,
      );
      post.position.set(px, PONG_TABLE_Y + 0.16, 0);
      const cClamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.1), steelMat);
      cClamp.position.set(px - side * 0.03, PONG_TABLE_Y - 0.04, 0);
      scene.add(post, cClamp);
    }

    const localMesh = paddleMesh(
      playerColor === "w" ? 0xef4444 : 0x18181b,
      playerColor === "w" ? 0x22d3ee : 0xfbbf24,
    );
    const opponentMesh = paddleMesh(
      playerColor === "w" ? 0x18181b : 0xef4444,
      playerColor === "w" ? 0xfbbf24 : 0x22d3ee,
    );
    localMesh.position.set(0, 1.05, localSign * PONG_PADDLE_Z);
    opponentMesh.position.set(0, 1.05, -localSign * PONG_PADDLE_Z);
    scene.add(localMesh, opponentMesh);

    // Animated 3D opponent avatar standing behind the far end of the table
    const opponentAvatar =
      role === "practice" ? createRobot("scout") : createHuman("cyber");
    const avatarScale = role === "practice" ? 0.74 : 0.86;
    opponentAvatar.scale.setScalar(avatarScale);
    opponentAvatar.position.set(0, 0, -localSign * (PONG_PADDLE_Z + 1.45));
    opponentAvatar.rotation.y =
      role === "practice"
        ? localSign > 0
          ? 0
          : Math.PI
        : localSign > 0
          ? Math.PI
          : 0;
    scene.add(opponentAvatar);
    const oppShoulder = opponentAvatar.userData.shoulder as THREE.Object3D;
    const oppHand = opponentAvatar.userData.hand as THREE.Group;
    const oppArm = opponentAvatar.userData.armMesh as THREE.Mesh;
    const opponentPresence = createAvatarPresence(opponentAvatar, {
      seed: role === "practice" ? 2 : 7,
      forward: role === "practice" ? 1 : -1,
    });
    const gaze = new THREE.Vector3();
    const oppArmUp = new THREE.Vector3(0, 1, 0);
    const oppArmDir = new THREE.Vector3();
    const oppHandLocal = new THREE.Vector3();

    const ballMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.05,
    });
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PONG_BALL_RADIUS, 20, 14),
      ballMat,
    );
    ballMesh.castShadow = true;
    ballMesh.visible = false;
    scene.add(ballMesh);

    const ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 20),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    );
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = PONG_TABLE_Y + 0.012;
    ballShadow.visible = false;
    scene.add(ballShadow);

    let localX = 0;
    let remoteX = 0;
    let manualX: number | null = null;
    let lastSendAt = 0;
    let lastSentX = 0;
    let lastSnapshotAt = 0;
    let aiX = 0;
    let lastRallyKey = rallyKeyRef.current;
    let phase: "serve" | "rally" | "over" = "serve";
    let serveAt = performance.now() + 850;
    let ball: PongBallState = {
      x: 0,
      y: 1.15,
      z: localSign * 1.5,
      vx: 0,
      vy: 0,
      vz: 0,
    };
    let lastHitter: PongColor = serverRef.current;
    let bouncedOnReceiver = false;
    let aiShotCount = 0;
    let previousRemote = remotePaddleRef.current;
    let remoteVelocity = 0;
    let previousLocal = 0;
    let localVelocity = 0;
    let localDepthZ = 0;
    let localDepthVel = 0;
    let currentRallyHits = 0;
    let shotStyle: ShotVisualStyle = "normal";
    let ballSpin = 0;

    // Active smash & visual feedback timers
    let smashQueuedUntil = 0;
    let localSwingAnim = 0;
    let oppSwingAnim = 0;
    let localHitFlash = 0;
    let oppHitFlash = 0;
    let cameraShake = 0;
    let netRipple = 0;

    function resetRally() {
      const serving = serverRef.current;
      const dir = serving === "w" ? 1 : -1;
      phase = "serve";
      serveAt = performance.now() + 850;
      ball = {
        x: 0,
        y: 1.15,
        z: dir * 1.5,
        vx: 0,
        vy: 0,
        vz: 0,
      };
      lastHitter = serving;
      bouncedOnReceiver = false;
      aiShotCount = 0;
      currentRallyHits = 0;
      setRallyCount(0);
      shotStyle = "normal";
      ballSpin = 0;
      vfx.clearTrail();
      vfx.setLandingMarker(false);
      ballMesh.visible = true;
      ballMesh.position.set(ball.x, ball.y, ball.z);
    }
    resetRally();

    function paddlePlane(color: PongColor) {
      const sign = color === "w" ? 1 : -1;
      const depth = color === playerColor ? localDepthZ : 0;
      return sign * (PONG_PADDLE_Z - depth);
    }

    function pointTo(color: PongColor, reason?: "net" | "own-side" | "out" | "missed") {
      if (phase === "over") return;
      phase = "over";
      ballMesh.visible = false;
      vfx.setLandingMarker(false);
      if (reason === "net") {
        netRipple = 1;
        vfx.spawnHitBurst(ball.x, PONG_TABLE_Y + 0.2, 0, {
          color: 0xf43f5e,
          count: 14,
          scale: 0.85,
        });
        triggerCalloutRef.current("NET!", "rose");
      } else if (reason === "out" || reason === "own-side") {
        triggerCalloutRef.current(reason === "own-side" ? "OWN SIDE!" : "OUT!", "amber");
      } else if (color === playerColor) {
        vfx.spawnCelebration(ball.x, PONG_TABLE_Y + 0.35, clamp(ball.z, -2.2, 2.2), 0x34d399);
        triggerCalloutRef.current(
          shotStyle === "smash" ? "SMASH WINNER!" : "POINT!",
          "emerald",
        );
      }
      onPointRef.current(color);
    }

    function step(dt: number) {
      if (rallyKeyRef.current !== lastRallyKey) {
        lastRallyKey = rallyKeyRef.current;
        resetRally();
      }
      if (phase === "over" || winnerRef.current) return;
      if (phase === "serve") {
        if (performance.now() >= serveAt) {
          phase = "rally";
          const dir = serverRef.current === "w" ? -1 : 1;
          ball.vz = dir * 4.75;
          ball.vy = 2.25;
          ball.vx =
            (Math.random() - 0.5) *
            (role === "practice" && serverRef.current !== playerColor ? 1.8 : 0.75);
          bouncedOnReceiver = false;
          playPingPongPaddle(0.55);
        } else {
          return;
        }
      }

      // Apply subtle Magnus sidespin curve during flight
      if (Math.abs(ballSpin) > 0.05) {
        ball.vx += ballSpin * dt * 0.45;
        ballSpin *= Math.max(0, 1 - dt * 0.7);
      }

      const rallyCtx = { ball, lastHitter, bouncedOnReceiver, aiShotCount };
      const nowMs = performance.now();
      const rawBoost = clamp(localDepthVel * 0.38, 0, 1.45);
      const boost = nowMs < smashQueuedUntil ? Math.max(rawBoost, 1.38) : rawBoost;
      const outcome = stepPongRally(rallyCtx, {
        dt,
        paddles: {
          w: playerColor === "w" ? localX : remoteX,
          b: playerColor === "w" ? remoteX : localX,
        },
        paddlePlanes: {
          w: paddlePlane("w"),
          b: paddlePlane("b"),
        },
        paddleVelX: {
          w: playerColor === "w" ? localVelocity : remoteVelocity,
          b: playerColor === "w" ? remoteVelocity : localVelocity,
        },
        pushBoost: {
          w: playerColor === "w" ? boost : 0,
          b: playerColor === "b" ? boost : 0,
        },
        aiColor: role === "practice" ? opponentOf(playerColor) : null,
      });
      lastHitter = rallyCtx.lastHitter;
      bouncedOnReceiver = rallyCtx.bouncedOnReceiver;
      aiShotCount = rallyCtx.aiShotCount ?? aiShotCount;

      if (outcome.bouncedTable) {
        playPingPongBounce(Math.min(1, Math.hypot(ball.vx, ball.vy, ball.vz) / 9));
        vfx.spawnHitBurst(ball.x, PONG_TABLE_Y + 0.02, ball.z, {
          color: shotStyle === "smash" ? 0xf43f5e : 0x38bdf8,
          flat: true,
          count: shotStyle === "smash" ? 14 : 8,
          scale: shotStyle === "smash" ? 0.9 : 0.62,
          speed: 2.4,
        });
      }
      if (outcome.hitBy) {
        const isLocalHit = outcome.hitBy === playerColor;
        const speedMag = Math.abs(ball.vz);
        const hitterVel = isLocalHit ? localVelocity : remoteVelocity;
        ballSpin = clamp(hitterVel * 0.42, -2.6, 2.6);
        const isSmash = speedMag > 7.4 || (isLocalHit && boost > 1.0);
        const isSpinDrive = !isSmash && Math.abs(ballSpin) > 1.2;

        currentRallyHits += 1;
        setRallyCount(currentRallyHits);
        shotStyle = isSmash ? "smash" : isSpinDrive ? "drive" : "normal";

        if (isLocalHit) {
          localSwingAnim = 1;
          localHitFlash = 1;
          smashQueuedUntil = 0;
          if (isSmash) {
            cameraShake = 0.2;
            triggerCalloutRef.current("POWER SMASH!", "rose");
          } else if (isSpinDrive) {
            triggerCalloutRef.current("SPIN DRIVE", "amber");
          }
        } else {
          oppSwingAnim = 1;
          oppHitFlash = 1;
          if (isSmash) cameraShake = 0.14;
        }

        vfx.spawnHitBurst(ball.x, ball.y, ball.z, {
          color: isSmash ? 0xf43f5e : isSpinDrive ? 0xfbbf24 : 0x38bdf8,
          count: isSmash ? 20 : 12,
          scale: isSmash ? 1.25 : 0.85,
          speed: isSmash ? 4.4 : 2.8,
        });
        playPingPongPaddle(Math.min(1, speedMag / 9));
      }
      if (outcome.reason === "net") {
        playPingPongNet();
      }
      if (outcome.pointWinner) {
        pointTo(outcome.pointWinner, outcome.reason);
      }
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.8);
    const hit = new THREE.Vector3();

    function pointerNdc(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return hit.x / (PONG_TABLE_HALF_WIDTH + 0.2);
    }

    const onPointerMove = (event: PointerEvent) => {
      const ndc = pointerNdc(event);
      if (ndc !== null) manualX = clamp(ndc, -1, 1);
    };
    const onPointerDown = () => {
      smashQueuedUntil = performance.now() + 360;
      localSwingAnim = Math.max(localSwingAnim, 0.65);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        event.preventDefault();
        smashQueuedUntil = performance.now() + 360;
        localSwingAnim = Math.max(localSwingAnim, 0.65);
      }
    };
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);

    let animationFrame = 0;
    let disposed = false;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const frame = hand.frameRef.current;
      if (frame.active) {
        const target = clamp(
          frame.ndcX * localSign * PONG_PADDLE_MAX_X,
          -PONG_PADDLE_MAX_X,
          PONG_PADDLE_MAX_X,
        );
        const follow = 1 - Math.exp(-26 * dt);
        localX += (target - localX) * follow;
        const targetDepthZ = clamp((frame.depth - 0.5) * 0.52, -0.24, 0.28);
        localDepthZ +=
          (targetDepthZ - localDepthZ) * (1 - Math.exp(-16 * dt));
        localDepthVel = frame.depthVelocity;
      } else if (manualX !== null) {
        const target = clamp(
          manualX * localSign * PONG_PADDLE_MAX_X,
          -PONG_PADDLE_MAX_X,
          PONG_PADDLE_MAX_X,
        );
        // Snappy mouse response matching hand tracking
        localX += (target - localX) * (1 - Math.exp(-26 * dt));
        const lungeTarget = now < smashQueuedUntil ? 0.22 : 0;
        localDepthZ += (lungeTarget - localDepthZ) * (1 - Math.exp(-18 * dt));
        localDepthVel = now < smashQueuedUntil ? 3.5 : 0;
      }
      localVelocity = (localX - previousLocal) / Math.max(0.016, dt);
      previousLocal = localX;
      if (
        role === "guest" &&
        now - lastSendAt > 40 &&
        Math.abs(localX - lastSentX) > 0.002
      ) {
        lastSendAt = now;
        lastSentX = localX;
        onLocalPaddleRef.current(localX);
      }

      if (role === "practice") {
        const aiColor = opponentOf(playerColor);
        const intercept = predictPongAiIntercept(
          ball,
          paddlePlane(aiColor),
          aiColor,
          bouncedOnReceiver,
        );
        if (intercept) {
          const dx = intercept.x - aiX;
          const eta = Math.max(0.06, intercept.eta);
          const requiredSpeed = Math.abs(dx) / eta + 1.2;
          const aiSpeed = clamp(requiredSpeed, 6.5, 11.8);
          aiX += clamp(dx, -aiSpeed * dt, aiSpeed * dt);
        } else {
          const readyX = clamp(
            ball.x * 0.24,
            -PONG_PADDLE_MAX_X * 0.55,
            PONG_PADDLE_MAX_X * 0.55,
          );
          aiX += clamp(readyX - aiX, -4.8 * dt, 4.8 * dt);
        }
        remoteX = aiX;
      } else {
        remoteX = clamp(
          remotePaddleRef.current,
          -PONG_PADDLE_MAX_X,
          PONG_PADDLE_MAX_X,
        );
      }
      remoteVelocity = (remoteX - previousRemote) / Math.max(0.016, dt);
      previousRemote = remoteX;

      if (role === "host" || role === "practice") {
        let remaining = dt;
        while (remaining > 1e-6) {
          const slice = Math.min(remaining, 1 / 120);
          step(slice);
          remaining -= slice;
        }
        ballMesh.position.set(ball.x, ball.y, ball.z);
        ballShadow.position.set(ball.x, PONG_TABLE_Y + 0.012, ball.z);
        ballShadow.visible = ballMesh.visible && phase !== "over";
        const ballH = Math.max(0, ball.y - PONG_TABLE_Y);
        ballShadow.scale.setScalar(1 + ballH * 0.35);
        (ballShadow.material as THREE.MeshBasicMaterial).opacity =
          0.42 * Math.max(0.18, 1 - ballH * 0.4);
        if (ballMesh.visible && phase !== "over") {
          ballMesh.rotation.x += dt * (6 + Math.abs(ball.vz) * 1.4);
          ballMesh.rotation.y += dt * ballSpin * 6;
        }
      } else if (snapshotRef.current) {
        const snap = snapshotRef.current;
        const follow = 1 - Math.exp(-20 * dt);
        ball.x += (snap.ball.x - ball.x) * follow;
        ball.y += (snap.ball.y - ball.y) * follow;
        ball.z += (snap.ball.z - ball.z) * follow;
        ballMesh.visible = !snap.winner;
        ballMesh.position.set(ball.x, ball.y, ball.z);
        ballShadow.position.set(ball.x, PONG_TABLE_Y + 0.012, ball.z);
        ballShadow.visible = ballMesh.visible;
        remoteX +=
          (snap.paddles[opponentOf(playerColor)] - remoteX) * follow;
        if (snap.winner) {
          phase = "over";
        }
      }

      // VFX trail, bounce target ring, and dynamic ball glow
      const ballActive = ballMesh.visible && phase === "rally";
      vfx.pushTrail(ball.x, ball.y, ball.z, shotStyle, ballActive);

      if (ballActive && !bouncedOnReceiver && ball.vz * localSign > 0.1) {
        const bounce = predictPongBounce(ball, localSign);
        if (bounce) {
          vfx.setLandingMarker(
            true,
            bounce.x,
            PONG_TABLE_Y + 0.016,
            bounce.z,
            clamp(1 - bounce.eta / 0.85, 0, 1),
          );
        } else {
          vfx.setLandingMarker(false);
        }
      } else {
        vfx.setLandingMarker(false);
      }

      ballMat.emissive.setHex(
        shotStyle === "smash" ? 0xf43f5e : shotStyle === "drive" ? 0xfbbf24 : 0xf59e0b,
      );
      ballMat.emissiveIntensity =
        shotStyle === "smash" ? 1.15 : shotStyle === "drive" ? 0.72 : 0.42;

      // Decay swing, hit-flash, net ripple, and camera shake
      localSwingAnim = Math.max(0, localSwingAnim - dt * 5.5);
      oppSwingAnim = Math.max(0, oppSwingAnim - dt * 5.5);
      localHitFlash = Math.max(0, localHitFlash - dt * 4.8);
      oppHitFlash = Math.max(0, oppHitFlash - dt * 4.8);
      cameraShake = Math.max(0, cameraShake - dt * 1.5);
      netRipple = Math.max(0, netRipple - dt * 2.4);

      const localFlashMat = localMesh.userData.flashMat as THREE.MeshStandardMaterial | undefined;
      if (localFlashMat) localFlashMat.emissiveIntensity = 0.25 + localHitFlash * 1.65;
      const oppFlashMat = opponentMesh.userData.flashMat as THREE.MeshStandardMaterial | undefined;
      if (oppFlashMat) oppFlashMat.emissiveIntensity = 0.25 + oppHitFlash * 1.65;

      if (netRipple > 0.001) {
        net.position.z = Math.sin(now * 0.06) * 0.045 * netRipple;
        netTopTape.position.z = Math.sin(now * 0.06) * 0.03 * netRipple;
      } else {
        net.position.z = 0;
        netTopTape.position.z = 0;
      }

      arenaEnv.update(dt, now * 0.001);
      vfx.update(dt, now * 0.001);

      const localSwingAngle = Math.sin(localSwingAnim * Math.PI) * 0.48 * localSign;
      localMesh.position.x = localX;
      localMesh.position.z = localSign * (PONG_PADDLE_Z - localDepthZ);
      localMesh.rotation.x =
        clamp(-localDepthVel * 0.14 * localSign, -0.35, 0.35) - localSwingAngle;
      localMesh.rotation.z = clamp(-localVelocity * 0.065 * localSign, -0.32, 0.32);

      const oppSwingAngle = Math.sin(oppSwingAnim * Math.PI) * 0.48 * localSign;
      opponentMesh.position.x = remoteX;
      opponentMesh.rotation.x = oppSwingAngle;
      opponentMesh.rotation.z = clamp(remoteVelocity * 0.06 * localSign, -0.28, 0.28);

      // Subtle dynamic camera tracking + smash impact shake
      const desiredCamX = baseCamPos.x + clamp(ball.x * 0.16, -0.45, 0.45);
      camera.position.x += (desiredCamX - camera.position.x) * (1 - Math.exp(-5 * dt));
      const shakeX = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.4 : 0;
      const shakeY = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.3 : 0;
      camera.position.y = baseCamPos.y + shakeY;
      camera.position.z = baseCamPos.z;
      camera.position.x += shakeX;
      camera.lookAt(
        clamp(ball.x * 0.12, -0.32, 0.32),
        camLookAt.y,
        camLookAt.z,
      );

      // Drive the 3D opponent avatar's stance, gaze, and paddle arm
      opponentAvatar.position.x +=
        (remoteX * 0.65 - opponentAvatar.position.x) * (1 - Math.exp(-8 * dt));
      gaze.set(ball.x, ball.y, ball.z);
      opponentPresence.update(now * 0.001, dt, { lookAt: gaze });
      oppHandLocal.set(remoteX, 1.02, -localSign * PONG_PADDLE_Z);
      opponentAvatar.worldToLocal(oppHandLocal);
      oppHand.position.lerp(oppHandLocal, 1 - Math.exp(-14 * dt));
      oppArmDir.subVectors(oppHand.position, oppShoulder.position);
      const oppLen = oppArmDir.length();
      oppArm.position.copy(oppShoulder.position).add(oppHand.position).multiplyScalar(0.5);
      oppArm.scale.set(1, Math.max(oppLen, 0.01), 1);
      if (oppLen > 0.001) oppArm.quaternion.setFromUnitVectors(oppArmUp, oppArmDir.normalize());

      if (role === "host" || role === "practice") {
        if (now - lastSnapshotAt > 42) {
          lastSnapshotAt = now;
          onSnapshotRef.current({
            ball: { ...ball },
            paddles: {
              w: playerColor === "w" ? localX : remoteX,
              b: playerColor === "w" ? remoteX : localX,
            },
            scores: { ...scoresRef.current },
            server: serverRef.current,
            winner: winnerRef.current,
            rallyKey: rallyKeyRef.current,
          });
        }
      }

      renderer.render(scene, camera);
    }
    animate();

    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("e2e")
    ) {
      const debug = {
        getState: () => ({
          role,
          ball: { ...ball },
          paddles: {
            w: playerColor === "w" ? localX : remoteX,
            b: playerColor === "w" ? remoteX : localX,
          },
          scores: { ...scoresRef.current },
          server: serverRef.current,
          winner: winnerRef.current,
          rallyKey: rallyKeyRef.current,
        }),
        forcePoint: (color: PongColor) => pointTo(color),
        setBall: (next: {
          x: number;
          y: number;
          z: number;
          vx: number;
          vy: number;
          vz: number;
        }) => {
          ball = { ...ball, ...next };
          lastHitter = next.vz < 0 ? "w" : "b";
          bouncedOnReceiver = false;
          phase = "rally";
          serveAt = 0;
          ballMesh.visible = true;
        },
      };
      (window as unknown as { __pongDebug?: typeof debug }).__pongDebug = debug;
    }

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      placeCamera();
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      disposed = true;
      if (typeof window !== "undefined") {
        delete (window as unknown as { __pongDebug?: unknown }).__pongDebug;
      }
      cancelAnimationFrame(animationFrame);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
      vfx.dispose();
      arenaEnv.dispose();
      floorTex?.dispose();
      netTex?.dispose();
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
    // Mounted once per side/role; live props flow through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerColor, role]);

  const myScore = scores[playerColor];
  const otherScore = scores[opponentOf(playerColor)];
  const winnerLabel =
    winner === null
      ? null
      : winner === playerColor
        ? "You win"
        : "You lose";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070b12] text-zinc-100 light:bg-[#e9e1d1] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>
          ← All Games
        </Button>
        <Badge variant="info">Ping Pong · 3D Pro Arena</Badge>
        <Badge variant={winner ? "warning" : "success"}>
          {winner ? `${winner === playerColor ? "You" : "Opponent"} win` : `First to ${PONG_WIN_SCORE}`}
        </Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
        <SoundToggleButton />
      </div>

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-xl border border-cyan-500/25 bg-black/55 px-5 py-2 backdrop-blur-md light:border-teal-300 light:bg-[#fffdf8]/90">
        <div className="flex items-center gap-4 text-lg font-semibold">
          <span className="text-cyan-300 light:text-teal-700">You {myScore}</span>
          <span className="text-xs text-zinc-500">—</span>
          <span className="text-rose-300 light:text-rose-700">{otherScore} {opponentName}</span>
        </div>
        <div className="flex items-center justify-center gap-2 text-center text-[10px] uppercase tracking-[0.16em] text-zinc-400">
          <span>{winner ? "match over" : `${server === playerColor ? "You" : opponentName} serve`}</span>
          {rallyCount > 1 && !winner && (
            <span className="rounded-full border border-cyan-400/35 bg-cyan-400/15 px-2 py-0.5 font-mono text-[9px] font-bold text-cyan-200">
              Rally {rallyCount}
            </span>
          )}
        </div>
      </div>

      {callout && !winner && (
        <div
          className={`pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-full border px-4 py-1 font-mono text-xs font-black uppercase tracking-[0.22em] shadow-xl backdrop-blur-md ${
            callout.tone === "rose"
              ? "border-rose-400/60 bg-rose-500/20 text-rose-200"
              : callout.tone === "amber"
                ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                : callout.tone === "emerald"
                  ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                  : "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
          }`}
        >
          {callout.text}
        </div>
      )}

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
        <div className="pointer-events-none absolute left-1/2 top-28 z-30 -translate-x-1/2 rounded-full border border-amber-400/60 bg-black/75 px-6 py-2 text-lg font-semibold text-amber-200 shadow-2xl backdrop-blur-md light:border-amber-500 light:bg-amber-50 light:text-amber-900">
          {winnerLabel}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-4 left-4 z-20 max-w-[min(78vw,44rem)] rounded-xl border border-cyan-500/25 bg-black/60 px-4 py-3 backdrop-blur-md light:border-teal-300 light:bg-[#fffdf8]/90">
        <div className="text-[10px] uppercase tracking-[0.18em] text-cyan-300 light:text-teal-700">
          Hand paddle · Pro controls
        </div>
        <div className="mt-0.5 text-xs text-zinc-300 light:text-stone-700">
          Swipe fast for <strong className="text-amber-300">Spin Curve</strong> · Push forward or Click / Space to <strong className="text-rose-300">Power Smash</strong>.
        </div>
        <div className="mt-1 text-[11px] text-zinc-500 light:text-stone-500">{statusMessage}</div>
      </div>

      <div className="pointer-events-none absolute bottom-4 right-4 z-20 rounded-lg border border-zinc-700/60 bg-black/55 px-3 py-2 text-right text-[11px] text-zinc-400 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90 light:text-stone-600">
        <div>{playerColor === "w" ? "You are White" : "You are Black"}</div>
        <div className="text-[10px] text-zinc-500 light:text-stone-500">
          {hand.handActive ? "hand tracking" : hand.status === "ready" ? "show your hand" : "mouse fallback"}
        </div>
      </div>
    </div>
  );
}
