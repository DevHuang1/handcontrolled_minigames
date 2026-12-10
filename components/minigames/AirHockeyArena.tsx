"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SoundToggleButton from "@/components/SoundToggleButton";
import HandCamPreview from "@/components/HandCamPreview";
import {
  ArenaControlHint,
  ArenaScoreBug,
  ArenaStatusChip,
  ArenaVignette,
  ArenaWinnerOverlay,
} from "@/components/minigames/MinigameHud";
import OpponentCam from "@/components/OpponentCam";
import { useHandTracker } from "@/hooks/useHandTracker";
import {
  playAirHockeyGoal,
  playAirHockeyHit,
  playAirHockeyServe,
  playAirHockeyWall,
  playGameLoseSound,
  playGameWinSound,
} from "@/lib/audio";
import {
  createArenaEnvironment,
  createStudioFloorTexture,
  createSurfaceGrainTexture,
} from "@/lib/arenaEnvironment3D";
import { createHuman, createRobot, smoothLathe } from "@/lib/avatarModels3D";
import { createSpriteBurstPool } from "@/lib/arenaVfx3D";
import { createAvatarPresence } from "@/lib/avatarPresence3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  clamp as arenaClamp,
  createArenaCameraRig,
  createDampedValue,
} from "@/lib/arenaCamera3D";
import {
  AIR_GOAL_HALF_WIDTH,
  AIR_MALLET_MAX_X,
  AIR_MALLET_MAX_Z,
  AIR_MALLET_MIN_Z,
  AIR_MALLET_RADIUS,
  AIR_PUCK_RADIUS,
  AIR_TABLE_HALF_LENGTH,
  AIR_TABLE_HALF_WIDTH,
  AIR_WIN_SCORE,
  airHockeyAiTarget,
  airOpponent,
  type AirColor,
  type AirMallet,
  type AirScores,
  type AirSnapshot,
} from "@/lib/airHockey";
import type { GameResult } from "@/lib/puzzleProgress";

type OnlineInfo = {
  roomCode: string | null;
  color: AirColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  gameResult: GameResult | null;
  onLeave: () => void;
  onRematch: () => void;
  onStream: (stream: MediaStream | null) => void;
};

type AirHockeyArenaProps = {
  role: "host" | "guest" | "practice";
  playerColor: AirColor;
  scores: AirScores;
  server: AirColor;
  winner: AirColor | null;
  rallyKey: number;
  remoteMallet: AirMallet;
  snapshot: AirSnapshot | null;
  onPoint: (winner: AirColor) => void;
  onLocalMallet: (mallet: AirMallet) => void;
  onSnapshot: (snapshot: AirSnapshot) => void;
  onExit: () => void;
  onRematch: () => void;
  statusMessage: string;
  opponentName: string;
  online?: OnlineInfo;
};

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));

function makeMallet(color: number) {
  const group = new THREE.Group();
  // Lathe-turned mallet: rolled base lip, sloped body, tapered neck and a
  // domed knob with an accent ring — replacing two stacked cylinders.
  const body = new THREE.Mesh(
    smoothLathe(
      [
        [0.0, -0.06],
        [0.285, -0.06],
        [0.318, -0.045],
        [0.32, -0.01],
        [0.305, 0.02],
        [0.26, 0.045],
        [0.17, 0.06],
        [0.0, 0.06],
      ],
      44,
      36,
    ),
    new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.2 }),
  );
  body.castShadow = true;
  const knob = new THREE.Mesh(
    smoothLathe(
      [
        [0.0, 0.05],
        [0.12, 0.05],
        [0.135, 0.09],
        [0.115, 0.13],
        [0.12, 0.17],
        [0.095, 0.2],
        [0.05, 0.218],
        [0.0, 0.225],
      ],
      36,
      36,
    ),
    new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.42, metalness: 0.25 }),
  );
  knob.castShadow = true;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.126, 0.013, 10, 36),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.35,
      emissive: color,
      emissiveIntensity: 0.35,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.078;
  group.add(body, knob, ring);
  return group;
}

/**
 * 3D hand-controlled air hockey.
 *
 * Host-authoritative: White simulates the puck at 60 Hz and streams snapshots
 * at ~25 Hz; Black sends its mallet position and renders interpolated state.
 * The local mallet is always nearest the camera, with the opponent across the
 * table. Practice mode uses a simple puck-chasing AI.
 */
export default function AirHockeyArena({
  role,
  playerColor,
  scores,
  server,
  winner,
  rallyKey,
  remoteMallet,
  snapshot,
  onPoint,
  onLocalMallet,
  onSnapshot,
  onExit,
  onRematch,
  statusMessage,
  opponentName,
  online,
}: AirHockeyArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scoresRef = useRef(scores);
  const serverRef = useRef(server);
  const winnerRef = useRef(winner);
  const rallyKeyRef = useRef(rallyKey);
  const remoteMalletRef = useRef(remoteMallet);
  const snapshotRef = useRef(snapshot);
  const onPointRef = useRef(onPoint);
  const onLocalMalletRef = useRef(onLocalMallet);
  const onSnapshotRef = useRef(onSnapshot);

  const prevScoresRef = useRef(scores);
  const prevWinnerRef = useRef(winner);
  useEffect(() => {
    const prev = prevScoresRef.current;
    if (scores.w > prev.w || scores.b > prev.b) {
      const scorer: AirColor = scores.w > prev.w ? "w" : "b";
      playAirHockeyGoal(scorer === playerColor);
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
  useEffect(() => { remoteMalletRef.current = remoteMallet; }, [remoteMallet]);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  useEffect(() => { onPointRef.current = onPoint; }, [onPoint]);
  useEffect(() => { onLocalMalletRef.current = onLocalMallet; }, [onLocalMallet]);
  useEffect(() => { onSnapshotRef.current = onSnapshot; }, [onSnapshot]);

  const hand = useHandTracker({
    videoRef,
    enabled: true,
    onStream: online?.onStream,
    marginX: 0.12,
    marginY: 0.12,
    pointerLeadMs: 46,
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const host = containerRef.current as HTMLDivElement;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();
    const localSign = playerColor === "w" ? 1 : -1;
    const rig = createArenaCameraRig({
      fov: 44,
      aspect: width / height,
      target: [0, 0.4, 0],
      offset: [0, 6.8, localSign * 8.6],
      designAspect: 1.42,
      minScale: 1.06,
      maxScale: 1.8,
      far: 100,
    });
    const camera = rig.camera;
    const camFollowX = createDampedValue(0, 4.5);
    const camLookX = createDampedValue(0, 5);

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
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const arenaEnv = createArenaEnvironment(scene, "airHockey", {
      renderer,
      floorY: -0.05,
    });
    const floorTex = createStudioFloorTexture("#081020", "#1e3a5f");

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.2));
    const key = new THREE.DirectionalLight(0xfff4e0, 2.3);
    key.position.set(4, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(quality.lowPower ? 1024 : 2048, quality.lowPower ? 1024 : 2048);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    scene.add(key);
    const rim = new THREE.PointLight(0x38bdf8, 18, 26, 2);
    rim.position.set(-5, 4, -4);
    scene.add(rim);
    const neonRim = new THREE.PointLight(0xf43f5e, 14, 24, 2);
    neonRim.position.set(5, 4, 4);
    scene.add(neonRim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.MeshStandardMaterial({
        color: floorTex ? 0xffffff : 0x0b1220,
        ...(floorTex ? { map: floorTex } : {}),
        roughness: 0.5,
        metalness: 0.28,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    floor.receiveShadow = true;
    scene.add(floor);

    const tableY = 0.72;
    const tableTex = createSurfaceGrainTexture("#17324a", "#26507c", 2);
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(
        AIR_TABLE_HALF_WIDTH * 2 + 0.16,
        0.14,
        AIR_TABLE_HALF_LENGTH * 2 + 0.16,
      ),
      new THREE.MeshPhysicalMaterial({
        color: tableTex ? 0xffffff : 0x17324a,
        ...(tableTex ? { map: tableTex } : {}),
        roughness: 0.3,
        metalness: 0.12,
        clearcoat: 0.7,
        clearcoatRoughness: 0.22,
      }),
    );
    table.position.y = tableY - 0.07;
    table.receiveShadow = true;
    table.castShadow = true;
    scene.add(table);

    const lineMat = new THREE.MeshBasicMaterial({ color: 0xcfe8ff });
    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.008, AIR_TABLE_HALF_LENGTH * 2),
      lineMat,
    );
    centerLine.position.set(0, tableY + 0.008, 0);
    scene.add(centerLine);
    const centerCircle = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.44, 48),
      lineMat,
    );
    centerCircle.rotation.x = -Math.PI / 2;
    centerCircle.position.y = tableY + 0.009;
    scene.add(centerCircle);
    for (const sign of [-1, 1]) {
      const goalLine = new THREE.Mesh(
        new THREE.BoxGeometry(AIR_TABLE_HALF_WIDTH * 2, 0.008, 0.02),
        lineMat,
      );
      goalLine.position.set(0, tableY + 0.008, sign * (AIR_TABLE_HALF_LENGTH - 0.25));
      scene.add(goalLine);
    }

    // Rails with a gap for each goal.
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.65,
    });
    const railHeight = 0.16;
    for (const sign of [-1, 1]) {
      const sideRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, railHeight, AIR_TABLE_HALF_LENGTH * 2),
        railMat,
      );
      sideRail.position.set(sign * AIR_TABLE_HALF_WIDTH, tableY + 0.08, 0);
      sideRail.castShadow = true;
      scene.add(sideRail);
      for (const zsign of [-1, 1]) {
        const railWidth = AIR_TABLE_HALF_WIDTH - AIR_GOAL_HALF_WIDTH;
        const endRail = new THREE.Mesh(
          new THREE.BoxGeometry(railWidth, railHeight, 0.06),
          railMat,
        );
        endRail.position.set(
          zsign * (AIR_GOAL_HALF_WIDTH + railWidth / 2),
          tableY + 0.08,
          sign * AIR_TABLE_HALF_LENGTH,
        );
        endRail.castShadow = true;
        scene.add(endRail);
        const goalBack = new THREE.Mesh(
          new THREE.BoxGeometry(AIR_GOAL_HALF_WIDTH * 2, 0.22, 0.05),
          new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            emissive: 0x1d4ed8,
            emissiveIntensity: 0.35,
            roughness: 0.5,
          }),
        );
        goalBack.position.set(0, tableY + 0.11, sign * (AIR_TABLE_HALF_LENGTH + 0.12));
        scene.add(goalBack);
      }
    }

    const localMallet = makeMallet(
      playerColor === "w" ? 0xef4444 : 0x18181b,
    );
    const opponentMallet = makeMallet(
      playerColor === "w" ? 0x18181b : 0xef4444,
    );
    localMallet.position.set(0, tableY + 0.1, localSign * 1.4);
    opponentMallet.position.set(0, tableY + 0.1, -localSign * 1.4);
    scene.add(localMallet, opponentMallet);

    // Animated 3D opponent avatar standing behind the far goal
    const opponentAvatar =
      role === "practice" ? createRobot("sentio") : createHuman("cyber");
    const avatarScale = role === "practice" ? 0.7 : 0.82;
    opponentAvatar.scale.setScalar(avatarScale);
    opponentAvatar.position.set(0, 0, -localSign * (AIR_TABLE_HALF_LENGTH + 1.2));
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
      seed: role === "practice" ? 4 : 8,
      forward: role === "practice" ? 1 : -1,
    });
    const gaze = new THREE.Vector3();
    const oppArmUp = new THREE.Vector3(0, 1, 0);
    const oppArmDir = new THREE.Vector3();
    const oppHandLocal = new THREE.Vector3();

    const puck = new THREE.Mesh(
      smoothLathe(
        [
          [0.0, -0.03],
          [0.15, -0.03],
          [0.178, -0.018],
          [0.18, 0.0],
          [0.178, 0.018],
          [0.15, 0.03],
          [0.0, 0.03],
        ],
        36,
        24,
      ),
      new THREE.MeshStandardMaterial({
        color: 0x111827,
        roughness: 0.3,
        metalness: 0.55,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.25,
      }),
    );
    puck.position.set(0, tableY + 0.07, 0);
    puck.castShadow = true;
    scene.add(puck);

    const burstFx = createSpriteBurstPool(scene, {
      capacity: 72,
      lowPower: quality.lowPower,
    });
    const burstOrigin = new THREE.Vector3();
    let puckTrailAt = 0;

    const localPos: AirMallet = { x: 0, z: localSign * 1.4 };
    let remotePos: AirMallet = { x: 0, z: -localSign * 1.4 };
    let previousLocal = { ...localPos };
    let previousRemote = { ...remotePos };
    let manual: { x: number; y: number } | null = null;
    const localVel = { x: 0, z: 0 };
    const remoteVel = { x: 0, z: 0 };
    let lastSendAt = 0;
    let lastSent = { ...localPos };
    let lastSnapshotAt = 0;
    let lastRallyKey = rallyKeyRef.current;
    let phase: "serve" | "rally" | "over" = "serve";
    let serveAt = performance.now() + 900;
    let puckState = { x: 0, z: 0, vx: 0, vz: 0 };
    let aiX = 0;
    let aiZ = -1.4;

    function resetRally() {
      phase = "serve";
      serveAt = performance.now() + 900;
      puckState = { x: 0, z: 0, vx: 0, vz: 0 };
      puck.visible = true;
      puck.position.set(0, tableY + 0.07, 0);
      // Launch toward the player who conceded after the pause.
    }
    resetRally();

    function pointTo(color: AirColor) {
      if (phase === "over") return;
      phase = "over";
      burstOrigin.set(puckState.x, tableY + 0.18, puckState.z);
      burstFx.burst(burstOrigin, color === "w" ? 0x22d3ee : 0xf43f5e, {
        count: 26,
        speed: 3.2,
        life: 0.8,
        size: 0.5,
      });
      puck.visible = false;
      onPointRef.current(color);
    }

    function collideMallet(
      mx: number,
      mz: number,
      velX: number,
      velZ: number,
    ) {
      let dx = puckState.x - mx;
      let dz = puckState.z - mz;
      let dist = Math.hypot(dx, dz);
      const minDist = AIR_MALLET_RADIUS + AIR_PUCK_RADIUS + 0.02;
      if (dist >= minDist) return;
      if (dist < 0.0001) {
        dx = 0;
        dz = Math.sign(puckState.z - mz) || 1;
        dist = 1;
      }
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;
      puckState.x += nx * (overlap + 0.005);
      puckState.z += nz * (overlap + 0.005);

      // True 2D elastic collision using relative velocity (puck - mallet)
      const relVx = puckState.vx - velX;
      const relVz = puckState.vz - velZ;
      const relVn = relVx * nx + relVz * nz;
      if (relVn < 0) {
        const restitution = 0.92;
        const j = -(1 + restitution) * relVn;
        puckState.vx += j * nx + velX * 0.22;
        puckState.vz += j * nz + velZ * 0.22;

        // Guarantee a crisp minimum pop on light touches & cap extreme slap-shots
        const postSpeed = Math.hypot(puckState.vx, puckState.vz);
        const malletSpeed = Math.hypot(velX, velZ);
        const minPop = Math.min(4.2, 2.2 + malletSpeed * 0.35);
        const maxSpeed = 13.5;
        if (postSpeed > 0.001 && postSpeed < minPop) {
          const scale = minPop / postSpeed;
          puckState.vx *= scale;
          puckState.vz *= scale;
        } else if (postSpeed > maxSpeed) {
          const scale = maxSpeed / postSpeed;
          puckState.vx *= scale;
          puckState.vz *= scale;
        }
        playAirHockeyHit(clamp(postSpeed / maxSpeed, 0.12, 1));
        burstOrigin.set(puckState.x, tableY + 0.12, puckState.z);
        burstFx.burst(burstOrigin, 0x7dd3fc, {
          count: 5 + Math.round(clamp(postSpeed / maxSpeed, 0.12, 1) * 7),
          speed: 1.4 + postSpeed * 0.12,
          life: 0.4,
          size: 0.3,
        });
      }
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
        const dir = serverRef.current === "w" ? 1 : -1;
        puckState.vx = (Math.random() - 0.5) * 0.6;
        puckState.vz = dir * 1.85;
        playAirHockeyServe();
      }

      puckState.x += puckState.vx * dt;
      puckState.z += puckState.vz * dt;
      // Low air-cushion friction so pucks glide fast across the table
      puckState.vx *= Math.pow(0.996, dt * 60);
      puckState.vz *= Math.pow(0.996, dt * 60);
      if (Math.hypot(puckState.vx, puckState.vz) < 0.02) {
        puckState.vx = 0;
        puckState.vz = 0;
      }

      const sideLimit = AIR_TABLE_HALF_WIDTH - AIR_PUCK_RADIUS;
      if (puckState.x > sideLimit) {
        puckState.x = sideLimit;
        const impact = Math.abs(puckState.vx) / 10;
        puckState.vx = -Math.abs(puckState.vx) * 0.93;
        if (impact > 0.05) {
          playAirHockeyWall(clamp(impact, 0.1, 1));
          burstOrigin.set(puckState.x, tableY + 0.1, puckState.z);
          burstFx.burst(burstOrigin, 0x93c5fd, {
            count: 5,
            speed: 1.2,
            life: 0.32,
            size: 0.26,
          });
        }
      } else if (puckState.x < -sideLimit) {
        puckState.x = -sideLimit;
        const impact = Math.abs(puckState.vx) / 10;
        puckState.vx = Math.abs(puckState.vx) * 0.93;
        if (impact > 0.05) {
          playAirHockeyWall(clamp(impact, 0.1, 1));
          burstOrigin.set(puckState.x, tableY + 0.1, puckState.z);
          burstFx.burst(burstOrigin, 0x93c5fd, {
            count: 5,
            speed: 1.2,
            life: 0.32,
            size: 0.26,
          });
        }
      }

      const backLimit = AIR_TABLE_HALF_LENGTH - AIR_PUCK_RADIUS;
      if (Math.abs(puckState.z) > backLimit) {
        if (Math.abs(puckState.x) <= AIR_GOAL_HALF_WIDTH) {
          if (puckState.z > 0) pointTo("b");
          else pointTo("w");
          return;
        }
        puckState.z = Math.sign(puckState.z) * backLimit;
        const impact = Math.abs(puckState.vz) / 10;
        puckState.vz = -puckState.vz * 0.93;
        if (impact > 0.05) {
          playAirHockeyWall(clamp(impact, 0.1, 1));
          burstOrigin.set(puckState.x, tableY + 0.1, puckState.z);
          burstFx.burst(burstOrigin, 0x93c5fd, {
            count: 5,
            speed: 1.2,
            life: 0.32,
            size: 0.26,
          });
        }
      }

      collideMallet(
        localPos.x,
        localPos.z,
        localVel.x,
        localVel.z,
      );
      collideMallet(
        remotePos.x,
        remotePos.z,
        remoteVel.x,
        remoteVel.z,
      );

      if (puckState.x > sideLimit) {
        puckState.x = sideLimit;
      } else if (puckState.x < -sideLimit) {
        puckState.x = -sideLimit;
      }

      puck.position.set(puckState.x, tableY + 0.07, puckState.z);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdcVec = new THREE.Vector2();
    const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(tableY + 0.08));
    const tableHit = new THREE.Vector3();

    function pointerToTable(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdcVec.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdcVec, camera);
      if (raycaster.ray.intersectPlane(tablePlane, tableHit)) {
        return { x: tableHit.x, y: tableHit.z };
      }
      return null;
    }

    renderer.domElement.addEventListener("pointermove", (event) => {
      const pt = pointerToTable(event);
      if (pt) manual = pt;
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
      let targetX = localPos.x;
      let targetZ = localPos.z;
      if (frame.active) {
        targetX = clamp(
          frame.ndcX * 1.48 * localSign * AIR_MALLET_MAX_X,
          -AIR_MALLET_MAX_X,
          AIR_MALLET_MAX_X,
        );
        // Responsive hand push/pull depth + vertical screen Y assist
        const yDepth = clamp((1 - frame.ndcY * 1.35) / 2, 0, 1);
        const pushDepth = clamp(0.5 - (frame.depth - 0.5) * 1.55, 0, 1);
        const depth = clamp(pushDepth * 0.65 + yDepth * 0.35, 0, 1);
        targetZ =
          localSign * (AIR_MALLET_MIN_Z + depth * (AIR_MALLET_MAX_Z - AIR_MALLET_MIN_Z));
      } else if (manual) {
        targetX = clamp(
          manual.x * 1.1,
          -AIR_MALLET_MAX_X,
          AIR_MALLET_MAX_X,
        );
        const clampedAbsZ = clamp(
          manual.y * localSign,
          AIR_MALLET_MIN_Z,
          AIR_MALLET_MAX_Z,
        );
        targetZ = localSign * clampedAbsZ;
      }
      const follow = 1 - Math.exp(-44 * dt);
      localPos.x += (targetX - localPos.x) * follow;
      localPos.z += (targetZ - localPos.z) * follow;
      localVel.x = clamp((localPos.x - previousLocal.x) / Math.max(0.008, dt), -18, 18);
      localVel.z = clamp((localPos.z - previousLocal.z) / Math.max(0.008, dt), -18, 18);
      previousLocal = { ...localPos };

      if (role === "practice") {
        const aiColor = airOpponent(playerColor);
        const aiTarget = airHockeyAiTarget(
          puckState,
          { x: aiX, z: aiZ },
          localPos,
          aiColor,
          localVel,
        );
        aiX += clamp(aiTarget.x - aiX, -aiTarget.speed * dt, aiTarget.speed * dt);
        aiZ += clamp(aiTarget.z - aiZ, -aiTarget.speed * dt, aiTarget.speed * dt);
        remotePos = { x: aiX, z: aiZ };
      } else {
        remotePos = {
          x: clamp(remoteMalletRef.current.x, -AIR_MALLET_MAX_X, AIR_MALLET_MAX_X),
          z: clamp(
            remoteMalletRef.current.z,
            -AIR_MALLET_MAX_Z,
            -AIR_MALLET_MIN_Z,
          ),
        };
      }
      remoteVel.x = (remotePos.x - previousRemote.x) / Math.max(0.016, dt);
      remoteVel.z = (remotePos.z - previousRemote.z) / Math.max(0.016, dt);
      previousRemote = { ...remotePos };

      if (
        role === "guest" &&
        now - lastSendAt > 45 &&
        (Math.abs(localPos.x - lastSent.x) > 0.002 ||
          Math.abs(localPos.z - lastSent.z) > 0.002)
      ) {
        lastSendAt = now;
        lastSent = { ...localPos };
        onLocalMalletRef.current({ ...localPos });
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
            puck: { ...puckState },
            mallets: {
              w:
                playerColor === "w"
                  ? { ...localPos }
                  : { ...remotePos },
              b:
                playerColor === "w"
                  ? { ...remotePos }
                  : { ...localPos },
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
        puckState.x += (snap.puck.x - puckState.x) * follow;
        puckState.z += (snap.puck.z - puckState.z) * follow;
        puck.position.set(puckState.x, tableY + 0.07, puckState.z);
        puck.visible = !snap.winner;
        remotePos.x +=
          (snap.mallets[airOpponent(playerColor)].x - remotePos.x) * follow;
        remotePos.z +=
          (snap.mallets[airOpponent(playerColor)].z - remotePos.z) * follow;
        if (snap.winner) phase = "over";
      }

      arenaEnv.update(dt, now * 0.001);
      localMallet.position.x = localPos.x;
      localMallet.position.z = localPos.z;
      opponentMallet.position.x = remotePos.x;
      opponentMallet.position.z = remotePos.z;
      puck.visible = phase !== "over";

      // Drive the 3D opponent avatar's stance, gaze, and mallet arm
      opponentAvatar.position.x += (remotePos.x * 0.55 - opponentAvatar.position.x) * (1 - Math.exp(-8 * dt));
      gaze.set(puckState.x, tableY + 0.1, puckState.z);
      opponentPresence.update(now * 0.001, dt, { lookAt: gaze });
      oppHandLocal.set(remotePos.x, tableY + 0.24, remotePos.z);
      opponentAvatar.worldToLocal(oppHandLocal);
      oppHand.position.lerp(oppHandLocal, 1 - Math.exp(-14 * dt));
      oppArmDir.subVectors(oppHand.position, oppShoulder.position);
      const oppLen = oppArmDir.length();
      oppArm.position.copy(oppShoulder.position).add(oppHand.position).multiplyScalar(0.5);
      oppArm.scale.set(1, Math.max(oppLen, 0.01), 1);
      if (oppLen > 0.001) oppArm.quaternion.setFromUnitVectors(oppArmUp, oppArmDir.normalize());

      // Puck speed trail + impact glow pool
      const puckSpeed = Math.hypot(puckState.vx, puckState.vz);
      if (puckSpeed > 2.2 && phase !== "over" && now - puckTrailAt > 28) {
        puckTrailAt = now;
        burstOrigin.set(puckState.x, tableY + 0.09, puckState.z);
        burstFx.burst(burstOrigin, puckSpeed > 7 ? 0xf9a8d4 : 0x7dd3fc, {
          count: 1,
          speed: 0.25,
          life: 0.34,
          size: 0.3,
          gravity: 0.1,
          spreadY: 0.1,
        });
      }
      burstFx.update(dt);

      // Subtle puck tracking: lean the broadcast camera toward the puck so
      // fast rallies feel alive, while the framing headroom from the rig
      // keeps both goals in view.
      camFollowX.update(arenaClamp(puckState.x * 0.16, -0.5, 0.5), dt);
      camLookX.update(arenaClamp(puckState.x * 0.1, -0.38, 0.38), dt);
      camera.position.set(
        rig.basePosition.x + camFollowX.value,
        rig.basePosition.y,
        rig.basePosition.z,
      );
      camera.lookAt(camLookX.value, rig.target.y, rig.target.z);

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
          puck: { ...puckState },
          mallets: {
            w: playerColor === "w" ? { ...localPos } : { ...remotePos },
            b: playerColor === "w" ? { ...remotePos } : { ...localPos },
          },
          scores: { ...scoresRef.current },
          server: serverRef.current,
          winner: winnerRef.current,
          rallyKey: rallyKeyRef.current,
        }),
        forcePoint: (color: "w" | "b") => pointTo(color),
        setPuck: (next: {
          x: number;
          z: number;
          vx: number;
          vz: number;
        }) => {
          puckState = { ...puckState, ...next };
          phase = "rally";
          serveAt = 0;
          puck.visible = true;
        },
      };
      (window as unknown as { __airDebug?: typeof debug }).__airDebug = debug;
    }

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      rig.resize(w, h);
      camFollowX.snap(0);
      camLookX.snap(0);
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      disposed = true;
      if (typeof window !== "undefined") {
        delete (window as unknown as { __airDebug?: unknown }).__airDebug;
      }
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      arenaEnv.dispose();
      burstFx.dispose();
      floorTex?.dispose();
      tableTex?.dispose();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerColor, role]);

  const myScore = scores[playerColor];
  const otherScore = scores[airOpponent(playerColor)];
  const winnerLabel =
    winner === null ? null : winner === playerColor ? "You win" : "You lose";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#060a12] text-zinc-100 light:bg-[#e9e1d1] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />
      <ArenaVignette />
      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>← All Games</Button>
        <Badge variant="info">Air Hockey · 3D hand arena</Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>Rematch</Button>
        <SoundToggleButton />
      </div>

      <ArenaScoreBug
        leftLabel="You"
        leftScore={myScore}
        rightLabel={opponentName}
        rightScore={otherScore}
        winScore={AIR_WIN_SCORE}
        sublabel={winner ? "Match over" : undefined}
        leftAccent="#f472b6"
      />

      <div className="absolute right-4 top-4 z-20 hidden w-44 lg:block">
        <HandCamPreview
          videoRef={videoRef}
          frameRef={hand.frameRef}
          status={hand.status}
          handActive={hand.handActive}
          gesture={hand.gesture}
          marginX={0.12}
          marginY={0.12}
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
          subtitle={`Final score — You ${myScore} · ${opponentName} ${otherScore}`}
          accent="#f472b6"
          onRematch={onRematch}
          onExit={onExit}
        />
      )}

      <ArenaControlHint
        eyebrow="Hand mallet"
        accent="#f472b6"
        statusMessage={statusMessage}
      >
        Move your hand across your half of the table; the mallet follows. Mouse movement works too.
      </ArenaControlHint>

      <ArenaStatusChip
        label={playerColor === "w" ? "You are White" : "You are Black"}
        detail={
          hand.handActive
            ? "hand tracking"
            : hand.status === "ready"
              ? "show your hand"
              : "mouse fallback"
        }
        live={hand.handActive}
      />
    </div>
  );
}
