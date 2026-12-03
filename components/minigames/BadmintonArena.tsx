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
  playBadmintonHit,
  playBadmintonNet,
  playBadmintonPoint,
  playGameLoseSound,
  playGameWinSound,
} from "@/lib/audio";
import { createArenaEnvironment } from "@/lib/arenaEnvironment3D";
import { createHuman, createRobot } from "@/lib/avatarModels3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  BAD_COURT_HALF_LENGTH,
  BAD_COURT_HALF_WIDTH,
  BAD_DRAG,
  BAD_GRAVITY,
  BAD_MAX_VX,
  BAD_NET_HEIGHT,
  BAD_RACKET_HALF,
  BAD_RACKET_MAX_X,
  BAD_RACKET_MAX_Y,
  BAD_RACKET_MIN_Y,
  BAD_RACKET_Z,
  BAD_SHUTTLE_FLOOR,
  BAD_WIN_SCORE,
  badOpponent,
  badmintonAiIntercept,
  computeBadmintonAiReturn,
  type BadColor,
  type BadRacket,
  type BadScores,
  type BadSnapshot,
} from "@/lib/badminton";
import type { GameResult } from "@/lib/puzzleProgress";

type OnlineInfo = {
  roomCode: string | null;
  color: BadColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  gameResult: GameResult | null;
  onLeave: () => void;
  onRematch: () => void;
  onStream: (stream: MediaStream | null) => void;
};

type BadmintonArenaProps = {
  role: "host" | "guest" | "practice";
  playerColor: BadColor;
  scores: BadScores;
  server: BadColor;
  winner: BadColor | null;
  rallyKey: number;
  remoteRacket: BadRacket;
  snapshot: BadSnapshot | null;
  onPoint: (winner: BadColor) => void;
  onLocalRacket: (racket: BadRacket) => void;
  onSnapshot: (snapshot: BadSnapshot) => void;
  onExit: () => void;
  onRematch: () => void;
  statusMessage: string;
  opponentName: string;
  online?: OnlineInfo;
};

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));

function makeRacket(color: number) {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.4,
    metalness: 0.35,
  });
  const head = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 10, 40), frameMat);
  head.castShadow = true;
  const strings = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 32),
    new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      wireframe: true,
    }),
  );
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.03, 0.55, 12),
    frameMat,
  );
  shaft.position.y = -0.62;
  shaft.castShadow = true;
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.045, 0.2, 12),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 }),
  );
  grip.position.y = -0.95;
  group.add(head, strings, shaft, grip);
  return group;
}

/**
 * 3D hand-controlled badminton.
 *
 * Host-authoritative shuttle physics with drag and gravity; the local racket
 * follows the hand in X/Y at the near service plane. Guest snapshots are
 * interpolated; Black sends its racket position. Practice uses a chasing AI.
 */
export default function BadmintonArena({
  role,
  playerColor,
  scores,
  server,
  winner,
  rallyKey,
  remoteRacket,
  snapshot,
  onPoint,
  onLocalRacket,
  onSnapshot,
  onExit,
  onRematch,
  statusMessage,
  opponentName,
  online,
}: BadmintonArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scoresRef = useRef(scores);
  const serverRef = useRef(server);
  const winnerRef = useRef(winner);
  const rallyKeyRef = useRef(rallyKey);
  const remoteRacketRef = useRef(remoteRacket);
  const snapshotRef = useRef(snapshot);
  const onPointRef = useRef(onPoint);
  const onLocalRacketRef = useRef(onLocalRacket);
  const onSnapshotRef = useRef(onSnapshot);

  const prevScoresRef = useRef(scores);
  const prevWinnerRef = useRef(winner);
  useEffect(() => {
    const prev = prevScoresRef.current;
    if (scores.w > prev.w || scores.b > prev.b) {
      const scorer: BadColor = scores.w > prev.w ? "w" : "b";
      playBadmintonPoint(scorer === playerColor);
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
  useEffect(() => { remoteRacketRef.current = remoteRacket; }, [remoteRacket]);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  useEffect(() => { onPointRef.current = onPoint; }, [onPoint]);
  useEffect(() => { onLocalRacketRef.current = onLocalRacket; }, [onLocalRacket]);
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
    const localSign = playerColor === "w" ? 1 : -1;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    const placeCamera = () => {
      const aspect = host.clientWidth / Math.max(1, host.clientHeight);
      const framing = Math.min(
        1.85,
        Math.max(1.08, 1.44 / Math.max(0.45, aspect)),
      );
      camera.position.set(0, 5.8 * framing, localSign * 10.6 * framing);
      camera.lookAt(0, 1.25, 0.2);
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

    const arenaEnv = createArenaEnvironment(scene, "badminton", {
      renderer,
      floorY: -0.05,
    });

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.45));
    const key = new THREE.DirectionalLight(0xfff4e0, 2.3);
    key.position.set(5, 10, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    scene.add(key);
    const rim = new THREE.PointLight(0x38bdf8, 20, 26, 2);
    rim.position.set(-5, 5, -5);
    scene.add(rim);

    const court = new THREE.Mesh(
      new THREE.BoxGeometry(
        BAD_COURT_HALF_WIDTH * 2 + 0.5,
        0.1,
        BAD_COURT_HALF_LENGTH * 2 + 0.8,
      ),
      new THREE.MeshStandardMaterial({ color: 0x155e75, roughness: 0.72 }),
    );
    court.position.y = -0.05;
    court.receiveShadow = true;
    scene.add(court);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    for (const x of [-BAD_COURT_HALF_WIDTH, 0, BAD_COURT_HALF_WIDTH]) {
      const line = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.008, BAD_COURT_HALF_LENGTH * 2),
        lineMat,
      );
      line.position.set(x, 0.005, 0);
      scene.add(line);
    }
    for (const z of [-BAD_COURT_HALF_LENGTH, 0, BAD_COURT_HALF_LENGTH]) {
      const line = new THREE.Mesh(
        new THREE.BoxGeometry(BAD_COURT_HALF_WIDTH * 2, 0.008, 0.025),
        lineMat,
      );
      line.position.set(0, 0.005, z);
      scene.add(line);
    }

    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(BAD_COURT_HALF_WIDTH * 2 + 0.4, BAD_NET_HEIGHT),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        wireframe: true,
      }),
    );
    net.position.set(0, BAD_NET_HEIGHT / 2, 0);
    scene.add(net);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, BAD_NET_HEIGHT, 12),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 }),
      );
      post.position.set(
        side * (BAD_COURT_HALF_WIDTH + 0.16),
        BAD_NET_HEIGHT / 2,
        0,
      );
      scene.add(post);
    }

    const localRacket = makeRacket(playerColor === "w" ? 0xef4444 : 0x38bdf8);
    const opponentRacket = makeRacket(playerColor === "w" ? 0x38bdf8 : 0xef4444);
    localRacket.position.set(0, 1.5, localSign * BAD_RACKET_Z);
    opponentRacket.position.set(0, 1.5, -localSign * BAD_RACKET_Z);
    opponentRacket.rotation.y = Math.PI;
    scene.add(localRacket, opponentRacket);

    // Animated 3D opponent avatar standing behind the far service line
    const opponentAvatar =
      role === "practice" ? createRobot("oracle") : createHuman("knight");
    const avatarScale = role === "practice" ? 0.76 : 0.88;
    opponentAvatar.scale.setScalar(avatarScale);
    opponentAvatar.position.set(0, 0, -localSign * (BAD_RACKET_Z + 1.15));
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
    const oppIdle = opponentAvatar.userData.idle as {
      head: THREE.Object3D;
      torso: THREE.Object3D;
    };
    const oppArmUp = new THREE.Vector3(0, 1, 0);
    const oppArmDir = new THREE.Vector3();
    const oppHandLocal = new THREE.Vector3();

    const shuttle = new THREE.Group();
    const cork = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 10),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
    );
    const skirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.3, 14, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.8,
        side: THREE.DoubleSide,
      }),
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.z = 0.17;
    shuttle.add(cork, skirt);
    shuttle.visible = false;
    scene.add(shuttle);
    const shuttleShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.1, 18),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );
    shuttleShadow.rotation.x = -Math.PI / 2;
    shuttleShadow.position.y = 0.012;
    shuttleShadow.visible = false;
    scene.add(shuttleShadow);

    const localRacketPos: BadRacket = { x: 0, y: 1.5 };
    let remoteRacketPos: BadRacket = { x: 0, y: 1.5 };
    let currentShuttle = { x: 0, y: 2.2, z: localSign * 2.6, vx: 0, vy: 0, vz: 0 };
    let phase: "serve" | "rally" | "over" = "serve";
    let serveAt = performance.now() + 1000;
    let lastHitter: BadColor = serverRef.current;
    let lastRallyKey = rallyKeyRef.current;
    let previousLocal = { ...localRacketPos };
    let previousRemote = { ...remoteRacketPos };
    const localVel = { x: 0, y: 0, z: 0 };
    const remoteVel = { x: 0, y: 0, z: 0 };
    let localDepthZ = 0;
    let manual: { x: number; y: number } | null = null;
    let lastSendAt = 0;
    let lastSent = { ...localRacketPos };
    let lastSnapshotAt = 0;
    const ai = { x: 0, y: 1.5 };
    let aiShotCount = 0;

    function resetRally() {
      const serving = serverRef.current;
      phase = "serve";
      serveAt = performance.now() + 1000;
      aiShotCount = 0;
      currentShuttle = {
        x: 0,
        y: 2.25,
        z: serving === "w" ? 2.65 : -2.65,
        vx: 0,
        vy: 0,
        vz: 0,
      };
      lastHitter = serving;
      shuttle.visible = true;
      shuttle.position.set(currentShuttle.x, currentShuttle.y, currentShuttle.z);
    }
    resetRally();

    function pointTo(color: BadColor) {
      if (phase === "over") return;
      phase = "over";
      shuttle.visible = false;
      onPointRef.current(color);
    }

    function hitRacket(
      racket: BadRacket,
      vel: { x: number; y: number; z?: number },
      side: 1 | -1,
      plane: number,
    ) {
      const hitterColor: BadColor = side === 1 ? "w" : "b";
      if (lastHitter === hitterColor) return;
      if (side === 1 && currentShuttle.vz <= 0) return;
      if (side === -1 && currentShuttle.vz >= 0) return;
      if (Math.abs(currentShuttle.z - plane) > 0.3) return;
      if (
        Math.abs(currentShuttle.x - racket.x) > BAD_RACKET_HALF ||
        Math.abs(currentShuttle.y - racket.y) > BAD_RACKET_HALF
      ) {
        return;
      }
      currentShuttle.z = plane - side * 0.12;
      let isSmash = false;
      if (role === "practice" && hitterColor !== playerColor) {
        const aiShot = computeBadmintonAiReturn(
          currentShuttle,
          racket,
          localRacketPos.x,
          hitterColor,
          localVel.x,
          aiShotCount,
        );
        aiShotCount += 1;
        isSmash = currentShuttle.y >= 1.78;
        currentShuttle.vx = aiShot.vx;
        currentShuttle.vy = aiShot.vy;
        currentShuttle.vz = aiShot.vz;
      } else {
        const smashBoost = clamp((vel.z ?? 0) * 0.45, 0, 1.8);
        isSmash = smashBoost > 0.7 || currentShuttle.y >= 1.85;
        currentShuttle.vz = -side * (Math.abs(currentShuttle.vz) * 1.05 + 0.35 + smashBoost);
        const liftFloor = clamp(
          2.15 + Math.max(0, 1.5 - currentShuttle.y) * 1.35 - smashBoost * 0.85,
          1.05,
          3.6,
        );
        currentShuttle.vy = clamp(
          Math.max(liftFloor, 1.5 + vel.y * 0.35 - smashBoost * 0.18),
          1.05,
          4.6,
        );
        const lateral =
          currentShuttle.vx * 0.35 +
          (currentShuttle.x - racket.x) * 1.9 +
          vel.x * 0.55;
        currentShuttle.vx = clamp(lateral, -BAD_MAX_VX, BAD_MAX_VX);
      }
      lastHitter = hitterColor;
      playBadmintonHit(isSmash);
    }

    function step(dt: number) {
      if (rallyKeyRef.current !== lastRallyKey) {
        lastRallyKey = rallyKeyRef.current;
        resetRally();
      }
      if (phase === "over" || winnerRef.current) return;
      if (phase === "serve") {
        if (performance.now() < serveAt) return;
        phase = "rally";
        const dir = serverRef.current === "w" ? -1 : 1;
        currentShuttle.vz = dir * 4.7;
        currentShuttle.vy = 4.3;
        currentShuttle.vx = (Math.random() - 0.5) * 0.5;
        playBadmintonHit(false);
      }

      const previousZ = currentShuttle.z;
      currentShuttle.vy -= BAD_GRAVITY * dt;
      const speed = Math.hypot(
        currentShuttle.vx,
        currentShuttle.vy,
        currentShuttle.vz,
      );
      const drag = 1 / (1 + BAD_DRAG * speed * dt);
      currentShuttle.vx *= drag;
      currentShuttle.vy *= drag;
      currentShuttle.vz *= drag;
      currentShuttle.x += currentShuttle.vx * dt;
      currentShuttle.y += currentShuttle.vy * dt;
      currentShuttle.z += currentShuttle.vz * dt;

      const crossedNet =
        (previousZ > 0 && currentShuttle.z <= 0) ||
        (previousZ < 0 && currentShuttle.z >= 0);
      if (
        crossedNet &&
        Math.abs(previousZ - currentShuttle.z) < 1.2 &&
        currentShuttle.y < BAD_NET_HEIGHT
      ) {
        playBadmintonNet();
        pointTo(badOpponent(lastHitter));
        return;
      }

      const whiteRacket = playerColor === "w" ? localRacketPos : remoteRacketPos;
      const whiteVel = playerColor === "w" ? localVel : remoteVel;
      const blackRacket = playerColor === "w" ? remoteRacketPos : localRacketPos;
      const blackVel = playerColor === "w" ? remoteVel : localVel;
      const whitePlane =
        BAD_RACKET_Z - (playerColor === "w" ? localDepthZ : 0);
      const blackPlane =
        -(BAD_RACKET_Z - (playerColor === "b" ? localDepthZ : 0));
      hitRacket(whiteRacket, whiteVel, 1, whitePlane);
      hitRacket(blackRacket, blackVel, -1, blackPlane);

      if (currentShuttle.y <= BAD_SHUTTLE_FLOOR) {
        if (
          Math.abs(currentShuttle.x) <= BAD_COURT_HALF_WIDTH + 0.2 &&
          Math.abs(currentShuttle.z) <= BAD_COURT_HALF_LENGTH + 0.2
        ) {
          pointTo(currentShuttle.z > 0 ? "b" : "w");
        } else {
          pointTo(badOpponent(lastHitter));
        }
        return;
      }
      if (
        Math.abs(currentShuttle.x) > BAD_COURT_HALF_WIDTH + 0.9 ||
        Math.abs(currentShuttle.z) > BAD_COURT_HALF_LENGTH + 1.2
      ) {
        pointTo(badOpponent(lastHitter));
        return;
      }

      shuttle.position.set(currentShuttle.x, currentShuttle.y, currentShuttle.z);
      shuttle.lookAt(
        shuttle.position.x + currentShuttle.vx,
        shuttle.position.y + currentShuttle.vy,
        shuttle.position.z + currentShuttle.vz,
      );
      shuttleShadow.position.set(currentShuttle.x, 0.012, currentShuttle.z);
      shuttleShadow.visible = shuttle.visible;
      const height = Math.max(0, currentShuttle.y - 1);
      shuttleShadow.scale.setScalar(1 + height * 0.28);
      (shuttleShadow.material as THREE.MeshBasicMaterial).opacity =
        0.32 * Math.max(0.2, 1 - height * 0.25);
    }

    function pointerNdc(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
      };
    }
    renderer.domElement.addEventListener("pointermove", (event) => {
      manual = pointerNdc(event);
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
      const dt = Math.min(0.04, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const frame = hand.frameRef.current;
      let tx = localRacketPos.x;
      let ty = localRacketPos.y;
      if (frame.active) {
        tx = clamp(
          frame.ndcX * localSign * BAD_RACKET_MAX_X,
          -BAD_RACKET_MAX_X,
          BAD_RACKET_MAX_X,
        );
        ty = clamp(1.6 + frame.ndcY * 1.0, BAD_RACKET_MIN_Y, BAD_RACKET_MAX_Y);
        const targetDepthZ = clamp((frame.depth - 0.5) * 0.55, -0.26, 0.3);
        localDepthZ +=
          (targetDepthZ - localDepthZ) * (1 - Math.exp(-12 * dt));
        localVel.z = frame.depthVelocity;
      } else if (manual) {
        tx = clamp(
          manual.x * localSign * BAD_RACKET_MAX_X,
          -BAD_RACKET_MAX_X,
          BAD_RACKET_MAX_X,
        );
        ty = clamp(1.6 + manual.y * 1.0, BAD_RACKET_MIN_Y, BAD_RACKET_MAX_Y);
        localDepthZ *= Math.exp(-8 * dt);
        localVel.z = 0;
      }
      const follow = 1 - Math.exp(-16 * dt);
      localRacketPos.x += (tx - localRacketPos.x) * follow;
      localRacketPos.y += (ty - localRacketPos.y) * follow;
      localVel.x = (localRacketPos.x - previousLocal.x) / Math.max(0.016, dt);
      localVel.y = (localRacketPos.y - previousLocal.y) / Math.max(0.016, dt);
      previousLocal = { ...localRacketPos };

      if (role === "practice") {
        const aiPlaneZ = playerColor === "w" ? -BAD_RACKET_Z : BAD_RACKET_Z;
        const intercept = badmintonAiIntercept(currentShuttle, aiPlaneZ);
        if (intercept) {
          // Move just fast enough to reach the interception point in time;
          // fast smashes get a burst, slow clears are tracked smoothly.
          const targetX = clamp(
            intercept.x,
            -BAD_RACKET_MAX_X,
            BAD_RACKET_MAX_X,
          );
          const targetY = clamp(
            intercept.y,
            BAD_RACKET_MIN_Y + 0.05,
            BAD_RACKET_MAX_Y - 0.05,
          );
          const dx = targetX - ai.x;
          const dy = targetY - ai.y;
          const eta = Math.max(0.08, intercept.eta);
          const needed = Math.hypot(dx, dy) / eta + 1.4;
          const aiSpeed = clamp(needed, 6.2, 12.8);
          ai.x += clamp(dx, -aiSpeed * dt, aiSpeed * dt);
          ai.y += clamp(dy, -aiSpeed * dt, aiSpeed * dt);
        } else {
          // Recover toward a ready stance shaded toward the shuttle instead of
          // standing still while the rally resets.
          const readyX = clamp(currentShuttle.x * 0.25, -0.9, 0.9);
          const readyY = clamp(
            1.45 + (currentShuttle.y - 1.5) * 0.08,
            BAD_RACKET_MIN_Y + 0.1,
            BAD_RACKET_MAX_Y - 0.25,
          );
          ai.x += clamp(readyX - ai.x, -4.8 * dt, 4.8 * dt);
          ai.y += clamp(readyY - ai.y, -3.2 * dt, 3.2 * dt);
        }
        remoteRacketPos = { ...ai };
      } else {
        remoteRacketPos = {
          x: clamp(remoteRacketRef.current.x, -BAD_RACKET_MAX_X, BAD_RACKET_MAX_X),
          y: clamp(remoteRacketRef.current.y, BAD_RACKET_MIN_Y, BAD_RACKET_MAX_Y),
        };
      }
      remoteVel.x = (remoteRacketPos.x - previousRemote.x) / Math.max(0.016, dt);
      remoteVel.y = (remoteRacketPos.y - previousRemote.y) / Math.max(0.016, dt);
      previousRemote = { ...remoteRacketPos };

      if (
        role === "guest" &&
        now - lastSendAt > 45 &&
        (Math.abs(localRacketPos.x - lastSent.x) > 0.002 ||
          Math.abs(localRacketPos.y - lastSent.y) > 0.002)
      ) {
        lastSendAt = now;
        lastSent = { ...localRacketPos };
        onLocalRacketRef.current({ ...localRacketPos });
      }

      if (role === "host" || role === "practice") {
        let remaining = dt;
        while (remaining > 1e-6) {
          const slice = Math.min(remaining, 1 / 120);
          step(slice);
          remaining -= slice;
        }
        if (now - lastSnapshotAt > 45) {
          lastSnapshotAt = now;
          onSnapshotRef.current({
            shuttle: { ...currentShuttle },
            rackets: {
              w:
                playerColor === "w"
                  ? { ...localRacketPos }
                  : { ...remoteRacketPos },
              b:
                playerColor === "w"
                  ? { ...remoteRacketPos }
                  : { ...localRacketPos },
            },
            scores: { ...scoresRef.current },
            server: serverRef.current,
            winner: winnerRef.current,
            rallyKey: rallyKeyRef.current,
          });
        }
      } else if (snapshotRef.current) {
        const snap = snapshotRef.current;
        const follow = 1 - Math.exp(-18 * dt);
        currentShuttle.x += (snap.shuttle.x - currentShuttle.x) * follow;
        currentShuttle.y += (snap.shuttle.y - currentShuttle.y) * follow;
        currentShuttle.z += (snap.shuttle.z - currentShuttle.z) * follow;
        shuttle.visible = !snap.winner;
        shuttle.position.set(currentShuttle.x, currentShuttle.y, currentShuttle.z);
        shuttleShadow.position.set(currentShuttle.x, 0.012, currentShuttle.z);
        shuttleShadow.visible = shuttle.visible;
        const guestHeight = Math.max(0, currentShuttle.y - 1);
        shuttleShadow.scale.setScalar(1 + guestHeight * 0.28);
        (shuttleShadow.material as THREE.MeshBasicMaterial).opacity =
          0.32 * Math.max(0.2, 1 - guestHeight * 0.25);
        remoteRacketPos.x +=
          (snap.rackets[badOpponent(playerColor)].x - remoteRacketPos.x) * follow;
        remoteRacketPos.y +=
          (snap.rackets[badOpponent(playerColor)].y - remoteRacketPos.y) * follow;
        if (snap.winner) phase = "over";
      }

      arenaEnv.update(dt, now * 0.001);
      localRacket.position.x = localRacketPos.x;
      localRacket.position.y = localRacketPos.y;
      localRacket.position.z = localSign * (BAD_RACKET_Z - localDepthZ);
      localRacket.rotation.x = clamp(-localVel.z * 0.16 * localSign, -0.4, 0.4);
      opponentRacket.position.x = remoteRacketPos.x;
      opponentRacket.position.y = remoteRacketPos.y;
      if (phase === "over") shuttle.visible = false;

      // Drive the 3D opponent avatar's stance, gaze, and racket arm
      opponentAvatar.position.x += (remoteRacketPos.x * 0.65 - opponentAvatar.position.x) * (1 - Math.exp(-8 * dt));
      oppIdle.head.rotation.y = clamp((currentShuttle.x - opponentAvatar.position.x) * 0.25 * localSign, -0.45, 0.45);
      oppIdle.torso.rotation.z = Math.sin(now * 0.0024) * 0.02;
      oppHandLocal.set(remoteRacketPos.x, remoteRacketPos.y - 0.55, -localSign * BAD_RACKET_Z);
      opponentAvatar.worldToLocal(oppHandLocal);
      oppHand.position.lerp(oppHandLocal, 1 - Math.exp(-14 * dt));
      oppArmDir.subVectors(oppHand.position, oppShoulder.position);
      const oppLen = oppArmDir.length();
      oppArm.position.copy(oppShoulder.position).add(oppHand.position).multiplyScalar(0.5);
      oppArm.scale.set(1, Math.max(oppLen, 0.01), 1);
      if (oppLen > 0.001) oppArm.quaternion.setFromUnitVectors(oppArmUp, oppArmDir.normalize());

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
          shuttle: { ...currentShuttle },
          rackets: {
            w: playerColor === "w" ? { ...localRacketPos } : { ...remoteRacketPos },
            b: playerColor === "w" ? { ...remoteRacketPos } : { ...localRacketPos },
          },
          scores: { ...scoresRef.current },
          server: serverRef.current,
          winner: winnerRef.current,
          rallyKey: rallyKeyRef.current,
        }),
        forcePoint: (color: "w" | "b") => pointTo(color),
        setShuttle: (next: {
          x: number;
          y: number;
          z: number;
          vx: number;
          vy: number;
          vz: number;
        }) => {
          currentShuttle = { ...currentShuttle, ...next };
          lastHitter = next.vz < 0 ? "w" : "b";
          phase = "rally";
          serveAt = 0;
          shuttle.visible = true;
        },
      };
      (window as unknown as { __badDebug?: typeof debug }).__badDebug = debug;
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
        delete (window as unknown as { __badDebug?: unknown }).__badDebug;
      }
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      arenaEnv.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      shuttleShadow.geometry.dispose();
      (shuttleShadow.material as THREE.Material).dispose();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerColor, role]);

  const myScore = scores[playerColor];
  const otherScore = scores[badOpponent(playerColor)];
  const winnerLabel =
    winner === null ? null : winner === playerColor ? "You win" : "You lose";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050b14] text-zinc-100 light:bg-[#e9e1d1] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />
      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>← All Games</Button>
        <Badge variant="info">Badminton · 3D hand arena</Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>Rematch</Button>
        <SoundToggleButton />
      </div>

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-xl border border-cyan-500/25 bg-black/55 px-5 py-2 backdrop-blur-md light:border-teal-300 light:bg-[#fffdf8]/90">
        <div className="flex items-center gap-4 text-lg font-semibold">
          <span className="text-cyan-300 light:text-teal-700">You {myScore}</span>
          <span className="text-xs text-zinc-500">—</span>
          <span className="text-rose-300 light:text-rose-700">{otherScore} {opponentName}</span>
        </div>
        <div className="text-center text-[10px] uppercase tracking-[0.16em] text-zinc-500">
          {winner ? "match over" : `First to ${BAD_WIN_SCORE}`}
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
        <div className="text-[10px] uppercase tracking-[0.18em] text-cyan-300 light:text-teal-700">Hand racket</div>
        <div className="mt-0.5 text-xs text-zinc-300 light:text-stone-700">Raise and sweep your hand to meet the shuttle; mouse movement works too.</div>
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
