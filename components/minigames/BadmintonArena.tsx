"use client";

import { useEffect, useRef, useState } from "react";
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
  playBadmintonHit,
  playBadmintonNet,
  playBadmintonPoint,
  playGameLoseSound,
  playGameWinSound,
} from "@/lib/audio";
import {
  createArenaEnvironment,
  createSurfaceGrainTexture,
} from "@/lib/arenaEnvironment3D";
import { createHuman, createRobot, smoothLathe } from "@/lib/avatarModels3D";
import {
  createNetMeshTexture,
  createRacketArenaVfx,
  type ShotVisualStyle,
} from "@/lib/racketArenaVfx3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  clamp as arenaClamp,
  createArenaCameraRig,
  createDampedValue,
  dampFactor,
} from "@/lib/arenaCamera3D";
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
  predictBadmintonLanding,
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

/**
 * Detailed carbon-fiber badminton racket with isometric head, inner neon bevel,
 * crisscrossed taut string bed, V-throat joint, tapered graphite shaft, and
 * ribbed overgrip. Exposes `userData.flashMat` for hit-flash feedback.
 */
function makeRacket(accentColor: number) {
  const group = new THREE.Group();
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.32,
    metalness: 0.65,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.25,
    roughness: 0.28,
    metalness: 0.45,
  });
  const stringMat = new THREE.MeshBasicMaterial({
    color: 0xf1f5f9,
    transparent: true,
    opacity: 0.42,
  });

  // Isometric oval head
  const headGroup = new THREE.Group();
  headGroup.scale.set(0.92, 1.14, 1);

  const outerRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.41, 0.026, 12, 44),
    carbonMat,
  );
  outerRim.castShadow = true;

  const innerAccent = new THREE.Mesh(
    new THREE.TorusGeometry(0.386, 0.011, 8, 44),
    accentMat,
  );

  // Real crisscrossed string bed (vertical & horizontal strings)
  const stringGeo = new THREE.CylinderGeometry(0.0032, 0.0032, 1, 4);
  for (let i = -5; i <= 5; i += 1) {
    const offset = i * 0.064;
    const halfSpan = Math.sqrt(Math.max(0.01, 0.375 * 0.375 - offset * offset));
    const vStr = new THREE.Mesh(stringGeo, stringMat);
    vStr.position.set(offset, 0, 0);
    vStr.scale.set(1, halfSpan * 2, 1);
    headGroup.add(vStr);

    const hStr = new THREE.Mesh(stringGeo, stringMat);
    hStr.rotation.z = Math.PI / 2;
    hStr.position.set(0, offset, 0);
    hStr.scale.set(1, halfSpan * 2, 1);
    headGroup.add(hStr);
  }
  headGroup.add(outerRim, innerAccent);

  // V-throat joint connecting head to shaft
  const throatGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.2, 8);
  const throatL = new THREE.Mesh(throatGeo, accentMat);
  throatL.position.set(-0.075, -0.49, 0);
  throatL.rotation.z = -0.38;
  const throatR = new THREE.Mesh(throatGeo, accentMat);
  throatR.position.set(0.075, -0.49, 0);
  throatR.rotation.z = 0.38;

  const tJoint = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.06, 10),
    carbonMat,
  );
  tJoint.position.y = -0.57;

  // Tapered graphite shaft
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.021, 0.44, 12),
    carbonMat,
  );
  shaft.position.y = -0.78;
  shaft.castShadow = true;

  // Flared cone & ribbed overgrip
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.036, 0.08, 12),
    accentMat,
  );
  cone.position.y = -1.0;

  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
  });
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.04, 0.26, 14),
    gripMat,
  );
  grip.position.y = -1.16;

  // Ribbed grip rings
  for (let i = 0; i < 5; i += 1) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.0385, 0.0045, 6, 16),
      accentMat,
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = -1.06 - i * 0.048;
    group.add(band);
  }

  const buttCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.028, 14),
    accentMat,
  );
  buttCap.position.y = -1.3;

  group.add(headGroup, throatL, throatR, tJoint, shaft, cone, grip, buttCap);
  group.userData.flashMat = accentMat;
  return group;
}

/**
 * Detailed tournament shuttlecock with cork nose, red/gold collar, 16 individual
 * translucent goose feathers arranged in a flared skirt, and glowing smash core.
 */
function makeShuttlecock() {
  const group = new THREE.Group();

  const corkMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 0.18,
    roughness: 0.35,
  });
  // Lathe-turned cork: domed nose toward local -Z (the flight direction),
  // flat back where the feather stems bind in.
  const cork = new THREE.Mesh(
    smoothLathe(
      [
        [0.0, -0.055],
        [0.055, -0.055],
        [0.066, -0.03],
        [0.068, 0.005],
        [0.06, 0.04],
        [0.04, 0.062],
        [0.0, 0.075],
      ],
      28,
      28,
    ),
    corkMat,
  );
  cork.rotation.x = -Math.PI / 2;
  cork.castShadow = true;

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.066, 0.026, 16),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.3,
      roughness: 0.4,
    }),
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.z = 0.035;

  // 16 individual overlapping feathers around the conical skirt
  const featherMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.12,
    roughness: 0.55,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const stemMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.5,
  });
  const featherGeo = new THREE.PlaneGeometry(0.042, 0.24);
  const stemGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.25, 5);
  const featherCount = 16;
  for (let i = 0; i < featherCount; i += 1) {
    const theta = (i / featherCount) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = theta;

    const plume = new THREE.Mesh(featherGeo, featherMat);
    plume.position.set(0, 0.095, 0.16);
    plume.rotation.x = Math.PI / 2 - 0.34;
    plume.rotation.y = 0.22;

    const stem = new THREE.Mesh(stemGeo, stemMat);
    stem.position.set(0, 0.09, 0.15);
    stem.rotation.x = Math.PI / 2 - 0.34;

    holder.add(plume, stem);
    group.add(holder);
  }

  // Twin woven binding rings around the feather stems
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.004, 6, 20), ringMat);
  ring1.position.z = 0.08;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.004, 6, 20), ringMat);
  ring2.position.z = 0.14;

  group.add(cork, collar, ring1, ring2);
  group.userData.corkMat = corkMat;
  group.userData.featherMat = featherMat;
  return group;
}

/**
 * 3D hand-controlled badminton.
 *
 * Host-authoritative shuttle physics with drag and gravity; the local racket
 * follows the hand in X/Y at the near service plane. Click / Spacebar triggers
 * an active power smash; Right-Click / Shift triggers a soft drop shot.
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
    }, 950);
  };
  const triggerCalloutRef = useRef(triggerCallout);
  triggerCalloutRef.current = triggerCallout;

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
    marginX: 0.12,
    marginY: 0.08,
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
      fov: 54,
      aspect: width / height,
      target: [0, 1.12, -localSign * 0.25],
      offset: [0, 4.98, localSign * 12.35],
      designAspect: 1.32,
      minScale: 0.98,
      maxScale: 1.78,
      far: 120,
    });
    const camera = rig.camera;
    const baseCamPos = rig.basePosition;
    const camLookAt = rig.target;
    const camFollowX = createDampedValue(0, 4.5);
    const camLookX = createDampedValue(0, 5.5);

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

    const arenaEnv = createArenaEnvironment(scene, "badminton", {
      renderer,
      floorY: -0.05,
    });
    const vfx = createRacketArenaVfx(scene, {
      trailLength: 22,
      trailRadius: 0.052,
      markerRadius: 0.34,
      lowPower: quality.lowPower,
    });

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.24));
    const key = new THREE.DirectionalLight(0xfff5e4, 2.5);
    key.position.set(5, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(quality.lowPower ? 1024 : 2048, quality.lowPower ? 1024 : 2048);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    scene.add(key);
    const rimCyan = new THREE.PointLight(0x38bdf8, 26, 30, 1.8);
    rimCyan.position.set(-6, 5.5, -5);
    scene.add(rimCyan);
    const rimAmber = new THREE.PointLight(0xf97316, 18, 28, 1.8);
    rimAmber.position.set(6, 5.5, 5);
    scene.add(rimAmber);

    // Pro tournament court mat + dark arena surround apron
    const surround = new THREE.Mesh(
      new THREE.BoxGeometry(
        BAD_COURT_HALF_WIDTH * 2 + 3.4,
        0.08,
        BAD_COURT_HALF_LENGTH * 2 + 3.6,
      ),
      new THREE.MeshStandardMaterial({
        color: 0x0b1623,
        roughness: 0.5,
        metalness: 0.25,
      }),
    );
    surround.position.y = -0.09;
    surround.receiveShadow = true;
    scene.add(surround);

    const courtTex = createSurfaceGrainTexture("#0f766e", "#17a394", 3);
    const court = new THREE.Mesh(
      new THREE.BoxGeometry(
        BAD_COURT_HALF_WIDTH * 2 + 0.55,
        0.1,
        BAD_COURT_HALF_LENGTH * 2 + 0.75,
      ),
      new THREE.MeshPhysicalMaterial({
        color: courtTex ? 0xffffff : 0x0f766e,
        ...(courtTex ? { map: courtTex } : {}),
        roughness: 0.38,
        metalness: 0.1,
        clearcoat: 0.35,
        clearcoatRoughness: 0.4,
      }),
    );
    court.position.y = -0.05;
    court.receiveShadow = true;
    scene.add(court);

    // Crisp court markings: sidelines, doubles alleys, service boxes, baselines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const addCourtLine = (w: number, l: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.008, l), lineMat);
      m.position.set(x, 0.005, z);
      scene.add(m);
    };
    const innerSideX = BAD_COURT_HALF_WIDTH - 0.36;
    for (const x of [-BAD_COURT_HALF_WIDTH, -innerSideX, innerSideX, BAD_COURT_HALF_WIDTH]) {
      addCourtLine(0.032, BAD_COURT_HALF_LENGTH * 2, x, 0);
    }
    for (const z of [-BAD_COURT_HALF_LENGTH, -BAD_COURT_HALF_LENGTH + 0.48, -1.05, 0, 1.05, BAD_COURT_HALF_LENGTH - 0.48, BAD_COURT_HALF_LENGTH]) {
      addCourtLine(BAD_COURT_HALF_WIDTH * 2, 0.032, 0, z);
    }
    // Center service line between short service line and back line on each half
    const serviceSpan = BAD_COURT_HALF_LENGTH - 1.05;
    addCourtLine(0.028, serviceSpan, 0, -(1.05 + serviceSpan / 2));
    addCourtLine(0.028, serviceSpan, 0, 1.05 + serviceSpan / 2);

    // Pro woven net + crisp white top tape + metallic tension posts with weighted bases
    const netTex = createNetMeshTexture(44, 10);
    const netWidth = BAD_COURT_HALF_WIDTH * 2 + 0.4;
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      ...(netTex ? { map: netTex, alphaTest: 0.05 } : { wireframe: true }),
      transparent: true,
      opacity: netTex ? 0.78 : 0.3,
      side: THREE.DoubleSide,
      roughness: 0.7,
    });
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(netWidth, BAD_NET_HEIGHT * 0.78, 16, 4),
      netMat,
    );
    net.position.set(0, BAD_NET_HEIGHT * 0.61, 0);
    scene.add(net);

    const netTopTape = new THREE.Mesh(
      new THREE.BoxGeometry(netWidth + 0.04, 0.06, 0.026),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.12,
        roughness: 0.45,
      }),
    );
    netTopTape.position.set(0, BAD_NET_HEIGHT, 0);
    scene.add(netTopTape);

    const postMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.82,
      roughness: 0.25,
    });
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.5,
      roughness: 0.45,
    });
    for (const side of [-1, 1]) {
      const px = side * (BAD_COURT_HALF_WIDTH + 0.22);
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.036, BAD_NET_HEIGHT + 0.06, 14),
        postMat,
      );
      post.position.set(px, (BAD_NET_HEIGHT + 0.06) / 2, 0);
      post.castShadow = true;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.3), baseMat);
      base.position.set(px, 0.045, 0);
      scene.add(post, base);
    }

    const localRacket = makeRacket(playerColor === "w" ? 0xf43f5e : 0x38bdf8);
    const opponentRacket = makeRacket(playerColor === "w" ? 0x38bdf8 : 0xf43f5e);
    localRacket.position.set(0, 1.5, localSign * BAD_RACKET_Z);
    opponentRacket.position.set(0, 1.5, -localSign * BAD_RACKET_Z);
    opponentRacket.rotation.y = Math.PI;
    scene.add(localRacket, opponentRacket);

    // Animated 3D opponent avatar standing behind the far service line
    const opponentAvatar =
      role === "practice" ? createRobot("oracle") : createHuman("knight");
    const avatarScale = role === "practice" ? 0.78 : 0.9;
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

    const shuttle = makeShuttlecock();
    shuttle.visible = false;
    scene.add(shuttle);
    // Feather skirt sits at local +Z, so orienting +Z opposite the velocity
    // keeps the cork nose leading the flight at all times.
    const shuttleVelDir = new THREE.Vector3();
    const shuttleTargetQuat = new THREE.Quaternion();
    const shuttleZAxis = new THREE.Vector3(0, 0, 1);
    function orientShuttleToVelocity(dt: number) {
      const speed = Math.hypot(
        currentShuttle.vx,
        currentShuttle.vy,
        currentShuttle.vz,
      );
      if (speed < 0.4 || !shuttle.visible) return;
      shuttleVelDir
        .set(
          currentShuttle.vx / speed,
          currentShuttle.vy / speed,
          currentShuttle.vz / speed,
        )
        .negate();
      shuttleTargetQuat.setFromUnitVectors(shuttleZAxis, shuttleVelDir);
      shuttle.quaternion.slerp(shuttleTargetQuat, dampFactor(14, dt));
    }

    const shuttleShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.13, 20),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.36,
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
    let serveAt = performance.now() + 950;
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
    let currentRallyHits = 0;
    let shotStyle: ShotVisualStyle = "normal";

    // Active swing / smash / drop state + visual feedback timers
    let smashQueuedUntil = 0;
    let dropQueuedUntil = 0;
    let localSwingAnim = 0;
    let oppSwingAnim = 0;
    let localHitFlash = 0;
    let oppHitFlash = 0;
    let cameraShake = 0;
    let netRipple = 0;

    function resetRally() {
      const serving = serverRef.current;
      phase = "serve";
      serveAt = performance.now() + 950;
      aiShotCount = 0;
      currentRallyHits = 0;
      setRallyCount(0);
      shotStyle = "normal";
      vfx.clearTrail();
      vfx.setLandingMarker(false);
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

    function pointTo(color: BadColor, reason?: "net" | "out" | "floor") {
      if (phase === "over") return;
      phase = "over";
      shuttle.visible = false;
      vfx.setLandingMarker(false);
      if (reason === "net") {
        netRipple = 1;
        vfx.spawnHitBurst(currentShuttle.x, currentShuttle.y, 0, {
          color: 0xf43f5e,
          count: 14,
          scale: 0.9,
        });
        triggerCalloutRef.current("NET FAULT", "rose");
      } else if (reason === "out") {
        triggerCalloutRef.current("OUT!", "amber");
      } else if (reason === "floor") {
        vfx.spawnHitBurst(currentShuttle.x, 0.04, currentShuttle.z, {
          color: color === playerColor ? 0x34d399 : 0xf43f5e,
          flat: true,
          count: 18,
          scale: 1.15,
        });
        if (color === playerColor) {
          vfx.spawnCelebration(currentShuttle.x, 0.4, currentShuttle.z, 0x34d399);
          triggerCalloutRef.current(
            shotStyle === "smash" ? "SMASH WINNER!" : "POINT!",
            "emerald",
          );
        }
      }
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
      if (Math.abs(currentShuttle.z - plane) > 0.46) return;
      if (
        Math.abs(currentShuttle.x - racket.x) > BAD_RACKET_HALF + 0.14 ||
        Math.abs(currentShuttle.y - racket.y) > BAD_RACKET_HALF + 0.14
      ) {
        return;
      }
      currentShuttle.z = plane - side * 0.12;
      const nowMs = performance.now();
      const isLocalHitter = hitterColor === playerColor;
      let isSmash = false;
      let isDrop = false;

      if (role === "practice" && !isLocalHitter) {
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
        isDrop = !isSmash && aiShot.vy < 3.0 && Math.abs(aiShot.vz) < 4.5;
        currentShuttle.vx = aiShot.vx;
        currentShuttle.vy = aiShot.vy;
        currentShuttle.vz = aiShot.vz;
      } else {
        const queuedSmash = isLocalHitter && nowMs < smashQueuedUntil;
        const queuedDrop = isLocalHitter && nowMs < dropQueuedUntil;
        const rawPush = clamp((vel.z ?? 0) * 0.6, 0, 2.0);
        const smashBoost = queuedSmash ? Math.max(rawPush, 1.7) : rawPush;
        isDrop = queuedDrop && !queuedSmash;
        isSmash = !isDrop && (smashBoost > 0.9 || (currentShuttle.y >= 1.85 && smashBoost > 0.4));

        // Compute crisp, net-clearing shuttlecock velocities with authentic
        // aerodynamic drag compensation so smashes fire steeply, drops kiss
        // the tape, and low digs lift cleanly into deep clears.
        const distToNet = Math.max(0.5, Math.abs(currentShuttle.z));
        let vzMag: number;
        let vy: number;
        if (isDrop) {
          vzMag = 4.25;
          const tNet = distToNet / (vzMag * 0.86);
          const neededVy = (BAD_NET_HEIGHT + 0.18 - currentShuttle.y) / tNet + 0.5 * BAD_GRAVITY * tNet;
          vy = clamp(Math.max(2.3, neededVy), 2.1, 4.4);
        } else if (isSmash && currentShuttle.y >= 1.58) {
          vzMag = clamp(7.8 + smashBoost * 0.9, 7.6, 9.8);
          const tNet = distToNet / (vzMag * 0.85);
          const neededVy = (BAD_NET_HEIGHT + 0.12 - currentShuttle.y) / tNet + 0.5 * BAD_GRAVITY * tNet;
          vy = clamp(neededVy, -0.4, 2.4);
        } else {
          // Crisp drive or high defensive clear depending on contact height
          const lowDig = currentShuttle.y < 1.35;
          vzMag = lowDig
            ? 6.1
            : clamp(6.2 + smashBoost * 0.85, 5.8, 8.2);
          const tNet = distToNet / (vzMag * 0.86);
          const clearance = lowDig ? 0.55 : 0.24;
          const neededVy =
            (BAD_NET_HEIGHT + clearance - currentShuttle.y) / tNet +
            0.5 * BAD_GRAVITY * tNet;
          vy = clamp(
            Math.max(neededVy, lowDig ? 4.4 : 2.35 + clamp(vel.y * 0.25, -0.5, 0.9)),
            1.35,
            6.2,
          );
        }
        currentShuttle.vz = -side * vzMag;
        currentShuttle.vy = vy;

        const clampedSwipe = clamp(vel.x, -4.5, 4.5);
        const rawVx =
          currentShuttle.vx * 0.22 +
          (currentShuttle.x - racket.x) * 2.0 +
          clampedSwipe * 0.52;
        const estFlight = Math.max(0.45, (distToNet + 2.2) / (vzMag * 0.72));
        const maxVx = (BAD_COURT_HALF_WIDTH - 0.18 - currentShuttle.x) / estFlight;
        const minVx = (-BAD_COURT_HALF_WIDTH + 0.18 - currentShuttle.x) / estFlight;
        currentShuttle.vx = clamp(clamp(rawVx, minVx, maxVx), -BAD_MAX_VX, BAD_MAX_VX);

        smashQueuedUntil = 0;
        dropQueuedUntil = 0;
      }

      lastHitter = hitterColor;
      currentRallyHits += 1;
      setRallyCount(currentRallyHits);

      if (isSmash) {
        shotStyle = "smash";
        cameraShake = 0.22;
        if (isLocalHitter) triggerCalloutRef.current("SMASH!", "rose");
      } else if (isDrop) {
        shotStyle = "drop";
        if (isLocalHitter) triggerCalloutRef.current("DROP SHOT", "emerald");
      } else if (Math.abs(currentShuttle.vz) > 5.8) {
        shotStyle = "drive";
        if (isLocalHitter) triggerCalloutRef.current("POWER DRIVE", "amber");
      } else {
        shotStyle = "normal";
      }

      if (isLocalHitter) {
        localSwingAnim = 1;
        localHitFlash = 1;
      } else {
        oppSwingAnim = 1;
        oppHitFlash = 1;
      }

      vfx.spawnHitBurst(currentShuttle.x, currentShuttle.y, currentShuttle.z, {
        color: isSmash ? 0xf43f5e : isDrop ? 0x34d399 : 0x38bdf8,
        count: isSmash ? 22 : 12,
        scale: isSmash ? 1.45 : 0.92,
        speed: isSmash ? 4.8 : 3.0,
      });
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
        pointTo(badOpponent(lastHitter), "net");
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
          pointTo(currentShuttle.z > 0 ? "b" : "w", "floor");
        } else {
          pointTo(badOpponent(lastHitter), "out");
        }
        return;
      }
      if (
        Math.abs(currentShuttle.x) > BAD_COURT_HALF_WIDTH + 0.9 ||
        Math.abs(currentShuttle.z) > BAD_COURT_HALF_LENGTH + 1.2
      ) {
        pointTo(badOpponent(lastHitter), "out");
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
      const height = Math.max(0, currentShuttle.y - 0.5);
      shuttleShadow.scale.setScalar(1 + height * 0.24);
      (shuttleShadow.material as THREE.MeshBasicMaterial).opacity =
        0.36 * Math.max(0.18, 1 - height * 0.22);
    }

    function pointerNdc(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
      };
    }
    const onPointerMove = (event: PointerEvent) => {
      manual = pointerNdc(event);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 2) {
        dropQueuedUntil = performance.now() + 420;
      } else {
        smashQueuedUntil = performance.now() + 380;
        localSwingAnim = Math.max(localSwingAnim, 0.65);
      }
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        event.preventDefault();
        smashQueuedUntil = performance.now() + 380;
        localSwingAnim = Math.max(localSwingAnim, 0.65);
      } else if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        dropQueuedUntil = performance.now() + 420;
      }
    };
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("contextmenu", onContextMenu);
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
      const dt = Math.min(0.04, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const frame = hand.frameRef.current;
      let tx = localRacketPos.x;
      let ty = localRacketPos.y;
      if (frame.active) {
        tx = clamp(
          frame.ndcX * 1.48 * localSign * BAD_RACKET_MAX_X,
          -BAD_RACKET_MAX_X,
          BAD_RACKET_MAX_X,
        );
        ty = clamp(1.68 + frame.ndcY * 1.45, BAD_RACKET_MIN_Y, BAD_RACKET_MAX_Y);
        const targetDepthZ = clamp((frame.depth - 0.45) * 0.85, -0.32, 0.42);
        localDepthZ +=
          (targetDepthZ - localDepthZ) * (1 - Math.exp(-28 * dt));
        localVel.z = frame.depthVelocity * 1.35;
      } else if (manual) {
        tx = clamp(
          manual.x * 1.2 * localSign * BAD_RACKET_MAX_X,
          -BAD_RACKET_MAX_X,
          BAD_RACKET_MAX_X,
        );
        ty = clamp(1.68 + manual.y * 1.25, BAD_RACKET_MIN_Y, BAD_RACKET_MAX_Y);
        const lungeTarget = now < smashQueuedUntil ? 0.28 : 0;
        localDepthZ += (lungeTarget - localDepthZ) * (1 - Math.exp(-28 * dt));
        localVel.z = now < smashQueuedUntil ? 3.6 : 0;
      }
      // Ultra-snappy racket tracking
      const follow = 1 - Math.exp(-44 * dt);
      localRacketPos.x += (tx - localRacketPos.x) * follow;
      localRacketPos.y += (ty - localRacketPos.y) * follow;
      localVel.x = (localRacketPos.x - previousLocal.x) / Math.max(0.012, dt);
      localVel.y = (localRacketPos.y - previousLocal.y) / Math.max(0.012, dt);
      previousLocal = { ...localRacketPos };

      if (role === "practice") {
        const aiPlaneZ = playerColor === "w" ? -BAD_RACKET_Z : BAD_RACKET_Z;
        const intercept = badmintonAiIntercept(currentShuttle, aiPlaneZ);
        if (intercept) {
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
        now - lastSendAt > 40 &&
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
        if (now - lastSnapshotAt > 42) {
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
        const guestFollow = 1 - Math.exp(-20 * dt);
        currentShuttle.x += (snap.shuttle.x - currentShuttle.x) * guestFollow;
        currentShuttle.y += (snap.shuttle.y - currentShuttle.y) * guestFollow;
        currentShuttle.z += (snap.shuttle.z - currentShuttle.z) * guestFollow;
        currentShuttle.vx = snap.shuttle.vx;
        currentShuttle.vy = snap.shuttle.vy;
        currentShuttle.vz = snap.shuttle.vz;
        shuttle.visible = !snap.winner;
        shuttle.position.set(currentShuttle.x, currentShuttle.y, currentShuttle.z);
        if (Math.hypot(currentShuttle.vx, currentShuttle.vy, currentShuttle.vz) > 0.1) {
          shuttle.lookAt(
            shuttle.position.x + currentShuttle.vx,
            shuttle.position.y + currentShuttle.vy,
            shuttle.position.z + currentShuttle.vz,
          );
        }
        shuttleShadow.position.set(currentShuttle.x, 0.012, currentShuttle.z);
        shuttleShadow.visible = shuttle.visible;
        const guestHeight = Math.max(0, currentShuttle.y - 0.5);
        shuttleShadow.scale.setScalar(1 + guestHeight * 0.24);
        (shuttleShadow.material as THREE.MeshBasicMaterial).opacity =
          0.36 * Math.max(0.18, 1 - guestHeight * 0.22);
        remoteRacketPos.x +=
          (snap.rackets[badOpponent(playerColor)].x - remoteRacketPos.x) * guestFollow;
        remoteRacketPos.y +=
          (snap.rackets[badOpponent(playerColor)].y - remoteRacketPos.y) * guestFollow;
        if (snap.winner) phase = "over";
      }

      // Update VFX trail, landing predictor reticle, and shuttle emissive glow
      const shuttleMoving =
        shuttle.visible &&
        phase === "rally" &&
        Math.hypot(currentShuttle.vx, currentShuttle.vy, currentShuttle.vz) > 0.4;
      vfx.pushTrail(
        currentShuttle.x,
        currentShuttle.y,
        currentShuttle.z,
        shotStyle,
        shuttleMoving,
      );

      if (shuttleMoving && currentShuttle.vz * localSign > 0.1) {
        const landing = predictBadmintonLanding(currentShuttle);
        if (landing && landing.z * localSign > 0) {
          vfx.setLandingMarker(
            true,
            landing.x,
            0.018,
            landing.z,
            clamp(1 - landing.eta / 1.1, 0, 1),
          );
        } else {
          vfx.setLandingMarker(false);
        }
      } else {
        vfx.setLandingMarker(false);
      }

      const shuttleCorkMat = shuttle.userData.corkMat as THREE.MeshStandardMaterial | undefined;
      const shuttleFeatherMat = shuttle.userData.featherMat as THREE.MeshStandardMaterial | undefined;
      if (shuttleCorkMat && shuttleFeatherMat) {
        const glow = shotStyle === "smash" ? 0.85 : shotStyle === "drive" ? 0.45 : 0.18;
        shuttleCorkMat.emissiveIntensity = glow;
        shuttleFeatherMat.emissive.setHex(
          shotStyle === "smash" ? 0xf43f5e : shotStyle === "drop" ? 0x34d399 : 0x38bdf8,
        );
        shuttleFeatherMat.emissiveIntensity = glow * 0.55;
      }

      // Decay swing, hit-flash, net ripple, and camera shake
      localSwingAnim = Math.max(0, localSwingAnim - dt * 5.2);
      oppSwingAnim = Math.max(0, oppSwingAnim - dt * 5.2);
      localHitFlash = Math.max(0, localHitFlash - dt * 4.5);
      oppHitFlash = Math.max(0, oppHitFlash - dt * 4.5);
      cameraShake = Math.max(0, cameraShake - dt * 1.4);
      netRipple = Math.max(0, netRipple - dt * 2.2);

      const localFlashMat = localRacket.userData.flashMat as THREE.MeshStandardMaterial | undefined;
      if (localFlashMat) localFlashMat.emissiveIntensity = 0.25 + localHitFlash * 1.6;
      const oppFlashMat = opponentRacket.userData.flashMat as THREE.MeshStandardMaterial | undefined;
      if (oppFlashMat) oppFlashMat.emissiveIntensity = 0.25 + oppHitFlash * 1.6;

      if (netRipple > 0.001) {
        net.position.z = Math.sin(now * 0.055) * 0.06 * netRipple;
        netTopTape.position.z = Math.sin(now * 0.055) * 0.04 * netRipple;
      } else {
        net.position.z = 0;
        netTopTape.position.z = 0;
      }

      arenaEnv.update(dt, now * 0.001);
      vfx.update(dt, now * 0.001);

      // Animate rackets with wrist-snap swing and lateral tilt
      const localSwingAngle = Math.sin(localSwingAnim * Math.PI) * 0.55 * localSign;
      localRacket.position.x = localRacketPos.x;
      localRacket.position.y = localRacketPos.y;
      localRacket.position.z = localSign * (BAD_RACKET_Z - localDepthZ);
      localRacket.rotation.x =
        clamp(-localVel.z * 0.16 * localSign, -0.35, 0.35) - localSwingAngle;
      localRacket.rotation.z = clamp(-localVel.x * 0.055 * localSign, -0.32, 0.32);

      const oppSwingAngle = Math.sin(oppSwingAnim * Math.PI) * 0.55 * localSign;
      opponentRacket.position.x = remoteRacketPos.x;
      opponentRacket.position.y = remoteRacketPos.y;
      opponentRacket.rotation.x = oppSwingAngle;
      opponentRacket.rotation.z = clamp(remoteVel.x * 0.05 * localSign, -0.28, 0.28);
      if (phase === "over") shuttle.visible = false;
      orientShuttleToVelocity(dt);

      // Subtle dynamic camera tracking + smash impact shake. Follow/look
      // values are smoothed separately so per-frame shake never pollutes
      // the tracking state and makes the camera wander.
      camFollowX.update(arenaClamp(currentShuttle.x * 0.18, -0.5, 0.5), dt);
      camLookX.update(arenaClamp(currentShuttle.x * 0.12, -0.35, 0.35), dt);
      const shakeX = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.45 : 0;
      const shakeY = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.35 : 0;
      camera.position.set(
        baseCamPos.x + camFollowX.value + shakeX,
        baseCamPos.y + shakeY,
        baseCamPos.z,
      );
      camera.lookAt(camLookX.value, camLookAt.y, camLookAt.z);

      // Drive the 3D opponent avatar's stance, gaze, and racket arm
      opponentAvatar.position.x +=
        (remoteRacketPos.x * 0.65 - opponentAvatar.position.x) * (1 - Math.exp(-8 * dt));
      oppIdle.head.rotation.y = clamp(
        (currentShuttle.x - opponentAvatar.position.x) * 0.25 * localSign,
        -0.45,
        0.45,
      );
      oppIdle.torso.rotation.z = Math.sin(now * 0.0024) * 0.02;
      oppHandLocal.set(remoteRacketPos.x, remoteRacketPos.y - 0.6, -localSign * BAD_RACKET_Z);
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
        delete (window as unknown as { __badDebug?: unknown }).__badDebug;
      }
      cancelAnimationFrame(animationFrame);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
      vfx.dispose();
      arenaEnv.dispose();
      courtTex?.dispose();
      netTex?.dispose();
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
      <ArenaVignette />
      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>← All Games</Button>
        <Badge variant="info">Badminton · 3D Pro Arena</Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>Rematch</Button>
        <SoundToggleButton />
      </div>

      <ArenaScoreBug
        leftLabel="You"
        leftScore={myScore}
        rightLabel={opponentName}
        rightScore={otherScore}
        winScore={BAD_WIN_SCORE}
        sublabel={winner ? "Match over" : undefined}
        rallyCount={winner ? 0 : rallyCount}
        leftAccent="#5eead4"
      />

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

      <div className="absolute right-4 top-4 z-20 hidden w-44 lg:block">
        <HandCamPreview
          videoRef={videoRef}
          frameRef={hand.frameRef}
          status={hand.status}
          handActive={hand.handActive}
          gesture={hand.gesture}
          marginX={0.12}
          marginY={0.08}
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
          accent="#5eead4"
          onRematch={onRematch}
          onExit={onExit}
        />
      )}

      <ArenaControlHint
        eyebrow="Hand racket · Pro controls"
        accent="#5eead4"
        statusMessage={statusMessage}
      >
        Push forward or Left-Click / Space to <strong className="text-rose-300">Smash</strong> · Right-Click / Shift for <strong className="text-emerald-300">Drop Shot</strong>.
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
