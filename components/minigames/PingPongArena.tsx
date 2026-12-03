"use client";

import { useEffect, useRef } from "react";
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

function paddleMesh(color: number) {
  const group = new THREE.Group();
  const rubber = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.05,
  });
  const wood = new THREE.MeshStandardMaterial({
    color: 0x8b5a2b,
    roughness: 0.7,
  });
  const blade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.04, 32),
    rubber,
  );
  blade.rotation.x = Math.PI / 2;
  blade.scale.set(1, 1, 1.25);
  blade.castShadow = true;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.08), wood);
  handle.position.y = -0.32;
  handle.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 8, 32), wood);
  rim.rotation.x = Math.PI / 2;
  group.add(blade, handle, rim);
  return group;
}

/**
 * 3D hand-controlled ping pong.
 *
 * The host (White) owns the ball simulation and streams snapshots at 20 Hz.
 * Black renders the snapshots with interpolation and sends its paddle X. The
 * local paddle is always near the camera (the guest's camera is on the other
 * side of the table). Practice mode runs the same physics with a simple AI
 * opponent.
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
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    const localSign = playerColor === "w" ? 1 : -1;
    const placeCamera = () => {
      const aspect = host.clientWidth / Math.max(1, host.clientHeight);
      const framing = Math.min(
        1.8,
        Math.max(1, 1.38 / Math.max(0.45, aspect)),
      );
      camera.position.set(0, 7.2 * framing, localSign * 11.6 * framing);
      camera.lookAt(0, 0.85, 0.25);
    };
    placeCamera();

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.5);
    try {
      renderer = new THREE.WebGLRenderer({ antialias: quality.antialias });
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

    const arenaEnv = createArenaEnvironment(scene, "pong", {
      renderer,
      floorY: -0.05,
    });
    const floorTex = createStudioFloorTexture("#09131e", "#1e3a5f");

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.45));
    const key = new THREE.DirectionalLight(0xfff1d6, 2.3);
    key.position.set(4, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    scene.add(key);
    const rim = new THREE.PointLight(0x38bdf8, 16, 26, 2);
    rim.position.set(-5, 4, -4);
    scene.add(rim);
    const warmRim = new THREE.PointLight(0xf97316, 12, 24, 2);
    warmRim.position.set(5, 4, 4);
    scene.add(warmRim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.MeshStandardMaterial({
        color: floorTex ? 0xffffff : 0x0b1220,
        ...(floorTex ? { map: floorTex } : {}),
        roughness: 0.85,
        metalness: 0.1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    floor.receiveShadow = true;
    scene.add(floor);

    const table = new THREE.Mesh(
      new THREE.BoxGeometry(
        PONG_TABLE_HALF_WIDTH * 2 + 0.12,
        0.12,
        PONG_TABLE_HALF_LENGTH * 2 + 0.12,
      ),
      new THREE.MeshStandardMaterial({
        color: 0x134e4a,
        roughness: 0.55,
        metalness: 0.06,
      }),
    );
    table.position.y = PONG_TABLE_Y - 0.06;
    table.receiveShadow = true;
    table.castShadow = true;
    scene.add(table);

    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.008, PONG_TABLE_HALF_LENGTH * 2),
      lineMat,
    );
    centerLine.position.set(0, PONG_TABLE_Y + 0.006, 0);
    scene.add(centerLine);
    for (const sign of [-1, 1]) {
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(PONG_TABLE_HALF_WIDTH * 2, 0.008, 0.025),
        lineMat,
      );
      edge.position.set(0, PONG_TABLE_Y + 0.006, sign * PONG_TABLE_HALF_LENGTH);
      scene.add(edge);
      const sideEdge = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.008, PONG_TABLE_HALF_LENGTH * 2),
        lineMat,
      );
      sideEdge.position.set(sign * PONG_TABLE_HALF_WIDTH, PONG_TABLE_Y + 0.006, 0);
      scene.add(sideEdge);
    }

    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(PONG_TABLE_HALF_WIDTH * 2, 0.32),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        wireframe: true,
      }),
    );
    net.position.set(0, PONG_TABLE_Y + 0.16, 0);
    scene.add(net);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.38, 10),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 }),
      );
      post.position.set(side * PONG_TABLE_HALF_WIDTH, PONG_TABLE_Y + 0.19, 0);
      scene.add(post);
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.7, 0.1),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 }),
        );
        leg.position.set(
          sx * (PONG_TABLE_HALF_WIDTH - 0.15),
          0.35,
          sz * (PONG_TABLE_HALF_LENGTH - 0.25),
        );
        leg.castShadow = true;
        scene.add(leg);
      }
    }

    const localMesh = paddleMesh(playerColor === "w" ? 0xef4444 : 0x18181b);
    const opponentMesh = paddleMesh(playerColor === "w" ? 0x18181b : 0xef4444);
    localMesh.position.set(0, 1.05, localSign * PONG_PADDLE_Z);
    opponentMesh.position.set(0, 1.05, -localSign * PONG_PADDLE_Z);
    scene.add(localMesh, opponentMesh);

    // Animated 3D opponent avatar standing behind the far end of the table
    const opponentAvatar =
      role === "practice" ? createRobot("scout") : createHuman("cyber");
    const avatarScale = role === "practice" ? 0.72 : 0.85;
    opponentAvatar.scale.setScalar(avatarScale);
    opponentAvatar.position.set(0, 0, -localSign * (PONG_PADDLE_Z + 1.45));
    // Robot faces +Z by default, human faces -Z by default; orient toward center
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
      color: 0xfff7ed,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PONG_BALL_RADIUS, 16, 12),
      ballMat,
    );
    ballMesh.castShadow = true;
    ballMesh.visible = false;
    scene.add(ballMesh);
    const ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.1, 18),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.38,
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
    let serveAt = performance.now() + 900;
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

    function resetRally() {
      const serving = serverRef.current;
      const dir = serving === "w" ? 1 : -1;
      phase = "serve";
      serveAt = performance.now() + 900;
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
      ballMesh.visible = true;
      ballMesh.position.set(ball.x, ball.y, ball.z);
    }
    resetRally();

    function paddlePlane(color: PongColor) {
      const sign = color === "w" ? 1 : -1;
      const depth = color === playerColor ? localDepthZ : 0;
      return sign * (PONG_PADDLE_Z - depth);
    }

    function pointTo(color: PongColor) {
      if (phase === "over") return;
      phase = "over";
      ballMesh.visible = false;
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

      const rallyCtx = { ball, lastHitter, bouncedOnReceiver, aiShotCount };
      const boost = clamp(localDepthVel * 0.35, 0, 1.45);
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
      }
      if (outcome.hitBy) {
        playPingPongPaddle(Math.min(1, Math.abs(ball.vz) / 9));
      }
      if (outcome.reason === "net") {
        playPingPongNet();
      }
      if (outcome.pointWinner) {
        pointTo(outcome.pointWinner);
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

    renderer.domElement.addEventListener("pointermove", (event) => {
      const ndc = pointerNdc(event);
      if (ndc !== null) manualX = clamp(ndc, -1, 1);
    });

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
        const follow = 1 - Math.exp(-16 * dt);
        localX += (target - localX) * follow;
        const targetDepthZ = clamp((frame.depth - 0.5) * 0.44, -0.22, 0.24);
        localDepthZ +=
          (targetDepthZ - localDepthZ) * (1 - Math.exp(-12 * dt));
        localDepthVel = frame.depthVelocity;
      } else if (manualX !== null) {
        const target = clamp(
          manualX * localSign * PONG_PADDLE_MAX_X,
          -PONG_PADDLE_MAX_X,
          PONG_PADDLE_MAX_X,
        );
        localX += (target - localX) * (1 - Math.exp(-10 * dt));
        localDepthZ *= Math.exp(-8 * dt);
        localDepthVel = 0;
      }
      localVelocity = (localX - previousLocal) / Math.max(0.016, dt);
      previousLocal = localX;
      if (
        role === "guest" &&
        now - lastSendAt > 45 &&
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
          // Scale movement to arrive in time instead of always using a fixed
          // speed. Fast wide shots get a burst; slow lobs are met smoothly.
          const dx = intercept.x - aiX;
          const eta = Math.max(0.06, intercept.eta);
          const requiredSpeed = Math.abs(dx) / eta + 1.2;
          const aiSpeed = clamp(requiredSpeed, 6.5, 11.8);
          aiX += clamp(dx, -aiSpeed * dt, aiSpeed * dt);
        } else {
          // No returnable ball: stay ready near the middle, shaded toward the
          // ball instead of drifting to a stop or hugging one sideline.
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
        if (ballMesh.visible && phase !== "over") {
          ballMesh.rotation.x += dt * 6;
        }
      } else if (snapshotRef.current) {
        const snap = snapshotRef.current;
        const follow = 1 - Math.exp(-18 * dt);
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

      arenaEnv.update(dt, now * 0.001);
      localMesh.position.x = localX;
      localMesh.position.z = localSign * (PONG_PADDLE_Z - localDepthZ);
      localMesh.rotation.x = clamp(-localDepthVel * 0.14 * localSign, -0.35, 0.35);
      opponentMesh.position.x = remoteX;

      // Drive the 3D opponent avatar's stance, gaze, and paddle arm
      opponentAvatar.position.x += (remoteX * 0.65 - opponentAvatar.position.x) * (1 - Math.exp(-8 * dt));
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
        if (now - lastSnapshotAt > 50) {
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
      observer.disconnect();
      arenaEnv.dispose();
      floorTex?.dispose();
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
        <Badge variant="info">Ping Pong · 3D hand arena</Badge>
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
        <div className="text-center text-[10px] uppercase tracking-[0.16em] text-zinc-500">
          {winner ? "match over" : `${server === playerColor ? "You" : opponentName} serve`}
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
        <div className="pointer-events-none absolute left-1/2 top-28 z-30 -translate-x-1/2 rounded-full border border-amber-400/60 bg-black/75 px-6 py-2 text-lg font-semibold text-amber-200 shadow-2xl backdrop-blur-md light:border-amber-500 light:bg-amber-50 light:text-amber-900">
          {winnerLabel}
        </div>
      )}

      <div className="pointer-events-none absolute bottom-4 left-4 z-20 max-w-[min(78vw,44rem)] rounded-xl border border-cyan-500/25 bg-black/60 px-4 py-3 backdrop-blur-md light:border-teal-300 light:bg-[#fffdf8]/90">
        <div className="text-[10px] uppercase tracking-[0.18em] text-cyan-300 light:text-teal-700">
          Hand paddle
        </div>
        <div className="mt-0.5 text-xs text-zinc-300 light:text-stone-700">
          Move your hand left/right to cover the table. Mouse movement also works.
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
