"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { createStudioFloorTexture } from "@/lib/arenaEnvironment3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  RACE_AI_MAX_SPEED,
  RACE_COUNTDOWN_MS,
  RACE_LAPS,
  RACE_MAX_SPEED,
  RACE_TRACK_HALF_WIDTH,
  aiRaceControl,
  carToSnapshot,
  createRaceCars,
  freshRaceControl,
  raceWinner,
  resolveCarCollision,
  stepRaceCar,
  trackCenter,
  trackTangent,
  type RaceCarState,
  type RaceColor,
  type RaceControl,
  type RaceSnapshot,
} from "@/lib/racing";

type RaceMode = "practice" | "split" | "online";
type RaceRole = "practice" | "host" | "guest";

type ControlsRef = {
  current: Record<RaceColor, RaceControl>;
};

type RacingArenaProps = {
  mode: RaceMode;
  role: RaceRole;
  playerColor: RaceColor;
  controlsRef: ControlsRef;
  snapshot?: RaceSnapshot | null;
  onSnapshot?: (snapshot: RaceSnapshot) => void;
  raceKey: number;
  opponentName: string;
  onExit: () => void;
  onRematch: () => void;
  online?: {
    roomCode: string | null;
    connected: boolean;
    onLeave: () => void;
  };
  phone?: {
    roomCode: string | null;
    connected: boolean;
    qr?: string | null;
  };
};

type HudState = {
  wLaps: number;
  bLaps: number;
  wSpeed: number;
  bSpeed: number;
  countdownMs: number;
  winner: RaceColor | null;
  showGo: boolean;
  leader: RaceColor;
};

const EMPTY_HUD: HudState = {
  wLaps: 0,
  bLaps: 0,
  wSpeed: 0,
  bSpeed: 0,
  countdownMs: RACE_COUNTDOWN_MS,
  winner: null,
  showGo: false,
  leader: "w",
};

function createTrackBand(
  offset: number,
  width: number,
  y: number,
  material: THREE.Material,
  segments = 220,
): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    const center = trackCenter(angle);
    const tangent = trackTangent(angle);
    const nx = tangent.z;
    const nz = -tangent.x;
    for (const side of [-1, 1]) {
      const lateral = offset + side * width * 0.5;
      positions.push(center.x + nx * lateral, y, center.z + nz * lateral);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function createStartLine(): THREE.Group {
  const group = new THREE.Group();
  const tangent = trackTangent(0);
  const center = trackCenter(0);
  group.position.set(center.x, 0.055, center.z);
  group.rotation.y = Math.atan2(tangent.x, tangent.z);
  const cell = (RACE_TRACK_HALF_WIDTH * 2) / 12;
  const white = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const dark = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < 12; i += 1) {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(cell, 0.018, 0.52),
        (i + row) % 2 === 0 ? white : dark,
      );
      tile.position.set(
        -RACE_TRACK_HALF_WIDTH + cell * (i + 0.5),
        0,
        (row - 0.5) * 0.52,
      );
      group.add(tile);
    }
  }
  return group;
}

function createCarMesh(color: number): THREE.Group {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.55,
    roughness: 0.28,
    emissive: color,
    emissiveIntensity: 0.16,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    metalness: 0.5,
    roughness: 0.35,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9ad7ff,
    metalness: 0.2,
    roughness: 0.08,
    transparent: true,
    opacity: 0.72,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.36, 2.35), paint);
  body.position.y = 0.36;
  group.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.24, 0.82), paint);
  nose.position.set(0, 0.29, 1.5);
  group.add(nose);
  const frontWing = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 0.07, 0.42),
    dark,
  );
  frontWing.position.set(0, 0.16, 1.92);
  group.add(frontWing);
  for (const x of [-1.02, 1.02]) {
    const endplate = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.2, 0.46),
      paint,
    );
    endplate.position.set(x, 0.24, 1.92);
    group.add(endplate);
  }
  for (const x of [-0.62, 0.62]) {
    const sidepod = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.26, 1.1),
      paint,
    );
    sidepod.position.set(x, 0.34, -0.12);
    group.add(sidepod);
  }
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.85), glass);
  cockpit.position.set(0, 0.57, 0.08);
  group.add(cockpit);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 14, 10),
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      metalness: 0.15,
      roughness: 0.35,
    }),
  );
  helmet.position.set(0, 0.73, 0.1);
  group.add(helmet);
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.09, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x0f172a }),
  );
  visor.position.set(0, 0.74, 0.28);
  group.add(visor);
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.3, 0.72), dark);
  engine.position.set(0, 0.47, -0.92);
  group.add(engine);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.36), dark);
  wing.position.set(0, 0.77, -1.28);
  group.add(wing);
  for (const x of [-0.82, 0.82]) {
    const wingPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.26, 0.42),
      paint,
    );
    wingPlate.position.set(x, 0.68, -1.28);
    group.add(wingPlate);
  }
  const wingPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.08), dark);
  wingPost.position.set(0, 0.6, -1.18);
  group.add(wingPost);
  const tailLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.06, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xff2d55 }),
  );
  tailLight.position.set(0, 0.46, -1.34);
  group.add(tailLight);

  const wheelGeometry = new THREE.CylinderGeometry(0.3, 0.3, 0.24, 14);
  for (const x of [-0.73, 0.73]) {
    for (const z of [-0.72, 0.82]) {
      const wheel = new THREE.Mesh(wheelGeometry, dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.27, z);
      group.add(wheel);
    }
  }

  const lightMaterial = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  for (const x of [-0.34, 0.34]) {
    const light = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.09, 0.06),
      lightMaterial,
    );
    light.position.set(x, 0.35, 1.9);
    group.add(light);
  }
  return group;
}

function lerpAngle(from: number, to: number, amount: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * amount;
}

export default function RacingArena({
  mode,
  role,
  playerColor,
  controlsRef,
  snapshot = null,
  onSnapshot,
  raceKey,
  opponentName,
  onExit,
  onRematch,
  online,
  phone,
}: RacingArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const snapshotRef = useRef<RaceSnapshot | null>(snapshot);
  const snapshotReceivedAt = useRef(0);
  const onSnapshotRef = useRef(onSnapshot);
  const hudKeyRef = useRef("");
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);

  useEffect(() => {
    onSnapshotRef.current = onSnapshot;
  }, [onSnapshot]);

  useEffect(() => {
    snapshotRef.current = snapshot;
    if (snapshot) snapshotReceivedAt.current = performance.now();
  }, [snapshot]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04060d);
    scene.fog = new THREE.Fog(0x04060d, 42, 115);

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.5);
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }
    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.autoClear = false;
    host.appendChild(renderer.domElement);

    const splitting = mode === "split";
    const cameraW = new THREE.PerspectiveCamera(
      56,
      splitting ? width / 2 / height : width / height,
      0.1,
      180,
    );
    const cameraB = new THREE.PerspectiveCamera(
      56,
      splitting ? width / 2 / height : width / height,
      0.1,
      180,
    );

    scene.add(new THREE.HemisphereLight(0x9ddcff, 0x07120d, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-18, 30, 12);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xf43f5e, 1.1);
    rim.position.set(24, 14, -26);
    scene.add(rim);

    const groundTexture = createStudioFloorTexture("#07110f", "#14352b");
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({
        color: groundTexture ? 0xffffff : 0x07110f,
        map: groundTexture,
        roughness: 0.95,
        metalness: 0.05,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.06;
    scene.add(ground);

    const asphalt = new THREE.MeshStandardMaterial({
      color: 0x141b2b,
      roughness: 0.82,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    const track = createTrackBand(
      0,
      RACE_TRACK_HALF_WIDTH * 2,
      0.02,
      asphalt,
    );
    scene.add(track);

    const curbMaterial = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.7,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    const cyanRailMaterial = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const roseRailMaterial = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    scene.add(
      createTrackBand(
        RACE_TRACK_HALF_WIDTH - 0.55,
        0.5,
        0.035,
        curbMaterial,
      ),
    );
    scene.add(
      createTrackBand(
        -(RACE_TRACK_HALF_WIDTH - 0.55),
        0.5,
        0.035,
        curbMaterial,
      ),
    );
    const outerRail = createTrackBand(
      RACE_TRACK_HALF_WIDTH - 0.1,
      0.15,
      0.13,
      cyanRailMaterial,
    );
    const innerRail = createTrackBand(
      -(RACE_TRACK_HALF_WIDTH - 0.1),
      0.15,
      0.13,
      roseRailMaterial,
    );
    scene.add(outerRail, innerRail);

    const dashMaterial = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    for (let i = 0; i < 70; i += 1) {
      if (i % 2 === 1) continue;
      const angle = (i / 70) * Math.PI * 2;
      const center = trackCenter(angle);
      const tangent = trackTangent(angle);
      const dash = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.012, 0.95),
        dashMaterial,
      );
      dash.position.set(center.x, 0.045, center.z);
      dash.rotation.y = Math.atan2(tangent.x, tangent.z);
      scene.add(dash);
    }

    // Low glowing barriers along the outside and infield.
    for (let i = 0; i < 64; i += 1) {
      const angle = (i / 64) * Math.PI * 2;
      const center = trackCenter(angle);
      const tangent = trackTangent(angle);
      const nx = tangent.z;
      const nz = -tangent.x;
      for (const side of [-1, 1]) {
        const lateral = side * (RACE_TRACK_HALF_WIDTH + 0.5);
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.5, 0.12),
          side > 0 ? cyanRailMaterial : roseRailMaterial,
        );
        post.position.set(
          center.x + nx * lateral,
          0.25,
          center.z + nz * lateral,
        );
        scene.add(post);
      }
    }
    scene.add(createStartLine());

    // Floodlight towers and distant stands give the ring a sense of speed.
    const mastMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.7,
      roughness: 0.35,
    });
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xbef264 });
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const radius = 33;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius * 0.72;
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.25, 11, 8),
        mastMaterial,
      );
      mast.position.set(x, 5.5, z);
      scene.add(mast);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 12, 10),
        lampMaterial,
      );
      lamp.position.set(x, 11.2, z);
      scene.add(lamp);

      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(7, 2.2, 2.4),
        new THREE.MeshStandardMaterial({
          color: 0x0b1220,
          roughness: 0.8,
          metalness: 0.2,
        }),
      );
      stand.position.set(x * 1.02, 1.1, z * 1.06);
      stand.rotation.y = -angle + Math.PI / 2;
      scene.add(stand);
      const trimColor = i % 2 === 0 ? 0x22d3ee : 0xf43f5e;
      for (const side of [-1, 1]) {
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(7.06, 0.1, 0.08),
          new THREE.MeshBasicMaterial({
            color: trimColor,
            transparent: true,
            opacity: 0.65,
          }),
        );
        trim.position.set(0, 1.16, side * 1.24);
        stand.add(trim);
      }
    }

    const stars = new THREE.BufferGeometry();
    const starPositions: number[] = [];
    for (let i = 0; i < 260; i += 1) {
      const angle = (i / 260) * Math.PI * 2;
      const radius = 55 + ((i * 37) % 55);
      starPositions.push(
        Math.cos(angle) * radius,
        12 + ((i * 53) % 35),
        Math.sin(angle) * radius * 0.75,
      );
    }
    stars.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(starPositions, 3),
    );
    scene.add(
      new THREE.Points(
        stars,
        new THREE.PointsMaterial({
          color: 0x93c5fd,
          size: 0.3,
          transparent: true,
          opacity: 0.65,
        }),
      ),
    );

    const carMeshes = {
      w: createCarMesh(0x22d3ee),
      b: createCarMesh(0xfb7185),
    };
    scene.add(carMeshes.w, carMeshes.b);

    const cars = createRaceCars();
    const isSim = role !== "guest";
    const startAt = performance.now() + RACE_COUNTDOWN_MS;
    let winner: RaceColor | null = null;
    let countdownMs = RACE_COUNTDOWN_MS;
    let goAt = 0;
    let lastSnapshotAt = 0;
    let cameraWInit = false;
    let cameraBInit = false;
    const cameraWPos = new THREE.Vector3();
    const cameraBPos = new THREE.Vector3();
    let animationFrame = 0;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let disposed = false;
    const viewport = { w: width, h: height };

    function updateCamera(
      camera: THREE.PerspectiveCamera,
      car: RaceCarState,
      position: THREE.Vector3,
      initialized: boolean,
      dt: number,
    ): boolean {
      const forwardX = Math.sin(car.heading);
      const forwardZ = Math.cos(car.heading);
      const desiredX = car.x - forwardX * 9.4;
      const desiredY = 4.6;
      const desiredZ = car.z - forwardZ * 9.4;
      if (!initialized) {
        position.set(desiredX, desiredY, desiredZ);
      } else {
        const follow = 1 - Math.exp(-7.5 * dt);
        position.x += (desiredX - position.x) * follow;
        position.y += (desiredY - position.y) * follow;
        position.z += (desiredZ - position.z) * follow;
      }
      camera.position.copy(position);
      camera.lookAt(
        car.x + forwardX * 6,
        1.15,
        car.z + forwardZ * 6,
      );
      return true;
    }

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      if (isSim) {
        countdownMs = Math.max(0, startAt - now);
        if (countdownMs <= 0 && !winner) {
          if (goAt === 0) goAt = now;
          const controlW = freshRaceControl(controlsRef.current.w, now);
          let controlB: RaceControl;
          if (role === "practice") {
            controlB = aiRaceControl(cars.b, now);
            controlsRef.current.b = controlB;
          } else {
            controlB = freshRaceControl(controlsRef.current.b, now);
          }
          let remaining = dt;
          while (remaining > 1e-6) {
            const slice = Math.min(remaining, 1 / 120);
            stepRaceCar(cars.w, controlW, slice, RACE_MAX_SPEED);
            stepRaceCar(
              cars.b,
              controlB,
              slice,
              role === "practice" ? RACE_AI_MAX_SPEED : RACE_MAX_SPEED,
            );
            resolveCarCollision(cars.w, cars.b);
            remaining -= slice;
          }
          winner = raceWinner(cars);
          if (winner) goAt = goAt || now;
        }

        if (onSnapshotRef.current && now - lastSnapshotAt > 50) {
          lastSnapshotAt = now;
          onSnapshotRef.current({
            cars: {
              w: carToSnapshot(cars.w),
              b: carToSnapshot(cars.b),
            },
            winner,
            countdownMs,
            raceKey,
            at: now,
          });
        }
      } else {
        const snap = snapshotRef.current;
        if (snap) {
          const received = snapshotReceivedAt.current;
          countdownMs = Math.max(
            0,
            snap.countdownMs - Math.max(0, now - received),
          );
          if (countdownMs <= 0 && goAt === 0) goAt = now;
          const follow = 1 - Math.exp(-16 * dt);
          for (const color of ["w", "b"] as const) {
            const target = snap.cars[color];
            const car = cars[color];
            car.x += (target.x - car.x) * follow;
            car.z += (target.z - car.z) * follow;
            car.heading = lerpAngle(car.heading, target.heading, follow);
            car.speed += (target.speed - car.speed) * follow;
            car.laps = target.laps;
            car.progress = target.progress;
            car.finished = target.finished;
            car.finishAt = target.finishAt;
          }
          winner = snap.winner;
        }
      }

      for (const color of ["w", "b"] as const) {
        const car = cars[color];
        const mesh = carMeshes[color];
        mesh.position.set(car.x, 0.05, car.z);
        mesh.rotation.y = car.heading;
      }

      const targetColor =
        mode === "split" ? "w" : playerColor;
      if (splitting) {
        cameraWInit = updateCamera(
          cameraW,
          cars.w,
          cameraWPos,
          cameraWInit,
          dt,
        );
        cameraBInit = updateCamera(
          cameraB,
          cars.b,
          cameraBPos,
          cameraBInit,
          dt,
        );
      } else {
        const car = cars[targetColor];
        const camera = playerColor === "b" ? cameraB : cameraW;
        cameraWInit = updateCamera(
          camera,
          car,
          cameraWPos,
          cameraWInit,
          dt,
        );
      }

      renderer.setScissorTest(false);
      renderer.clear();
      const hideIfNearCamera = (
        camera: THREE.PerspectiveCamera,
        mesh: THREE.Group,
      ): boolean => {
        const near = Math.hypot(
          camera.position.x - mesh.position.x,
          camera.position.z - mesh.position.z,
        );
        if (near < 9.2) {
          mesh.visible = false;
          return true;
        }
        return false;
      };
      if (splitting) {
        renderer.setScissorTest(true);
        renderer.setViewport(
          0,
          0,
          Math.floor(viewport.w / 2),
          viewport.h,
        );
        renderer.setScissor(0, 0, Math.floor(viewport.w / 2), viewport.h);
        const hiddenB = hideIfNearCamera(cameraW, carMeshes.b);
        renderer.render(scene, cameraW);
        if (hiddenB) carMeshes.b.visible = true;

        renderer.setViewport(
          Math.floor(viewport.w / 2),
          0,
          Math.ceil(viewport.w / 2),
          viewport.h,
        );
        renderer.setScissor(
          Math.floor(viewport.w / 2),
          0,
          Math.ceil(viewport.w / 2),
          viewport.h,
        );
        const hiddenW = hideIfNearCamera(cameraB, carMeshes.w);
        renderer.render(scene, cameraB);
        if (hiddenW) carMeshes.w.visible = true;
        renderer.setScissorTest(false);
      } else {
        renderer.setViewport(0, 0, viewport.w, viewport.h);
        const camera = playerColor === "b" ? cameraB : cameraW;
        const otherMesh =
          playerColor === "b" ? carMeshes.w : carMeshes.b;
        const hidden = hideIfNearCamera(camera, otherMesh);
        renderer.render(scene, camera);
        if (hidden) otherMesh.visible = true;
      }

      const leader =
        cars.w.progress >= cars.b.progress ? ("w" as const) : ("b" as const);
      const showGo = !winner && goAt > 0 && now - goAt < 850;
      const nextHud: HudState = {
        wLaps: cars.w.laps,
        bLaps: cars.b.laps,
        wSpeed: cars.w.speed,
        bSpeed: cars.b.speed,
        countdownMs,
        winner,
        showGo,
        leader,
      };
      const key = `${nextHud.wLaps}|${nextHud.bLaps}|${Math.round(
        nextHud.wSpeed,
      )}|${Math.round(nextHud.bSpeed)}|${Math.ceil(
        nextHud.countdownMs / 100,
      )}|${nextHud.winner}|${nextHud.showGo}|${nextHud.leader}`;
      if (key !== hudKeyRef.current) {
        hudKeyRef.current = key;
        setHud(nextHud);
      }
    }
    animate();

    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("e2e")
    ) {
      const debug = {
        getState: () => ({
          cars: {
            w: carToSnapshot(cars.w),
            b: carToSnapshot(cars.b),
          },
          winner,
          countdownMs,
        }),
        setCar: (
          color: RaceColor,
          next: Partial<RaceCarState>,
        ) => {
          Object.assign(cars[color], next);
        },
        forceWinner: (color: RaceColor) => {
          cars[color].finished = true;
          cars[color].finishAt = performance.now();
          cars[color].laps = RACE_LAPS;
          winner = color;
        },
      };
      (window as unknown as { __raceDebug?: typeof debug }).__raceDebug = debug;
    }

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      cameraW.aspect = splitting ? w / 2 / h : w / h;
      cameraB.aspect = splitting ? w / 2 / h : w / h;
      cameraW.updateProjectionMatrix();
      cameraB.updateProjectionMatrix();
      viewport.w = w;
      viewport.h = h;
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      disposed = true;
      if (typeof window !== "undefined") {
        delete (window as unknown as { __raceDebug?: unknown }).__raceDebug;
      }
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      groundTexture?.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          for (const material of materials) material.dispose();
        }
      });
      scene.clear();
    };
    // Rebuild on a new race or when switching sides/modes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, role, playerColor, raceKey]);

  const leftLabel =
    mode === "split" ? "P1" : playerColor === "w" ? "You" : opponentName;
  const rightLabel =
    mode === "split" ? "P2" : playerColor === "w" ? opponentName : "You";
  const leftScore = hud.wLaps;
  const rightScore = hud.bLaps;
  const result =
    hud.winner === null
      ? null
      : hud.winner === playerColor
        ? "win"
        : "loss";
  const countdownSeconds = Math.ceil(hud.countdownMs / 1000);

  return (
    <div className="relative h-screen w-screen touch-none overflow-hidden bg-[#04060d] text-white">
      <div ref={containerRef} className="absolute inset-0" />

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>
          ← All Games
        </Button>
        <Badge variant="accent" className="font-mono text-[10px]">
          Racing · 1v1 {mode === "split" ? "Split Screen" : mode === "practice" ? "Practice" : "Online"}
        </Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
        {online && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {online.roomCode ?? "Room"} · {online.connected ? "connected" : "waiting"}
          </Badge>
        )}
        {phone && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {phone.roomCode ?? "Phone room"} ·{" "}
            {phone.connected ? "phone connected" : "phone waiting"}
          </Badge>
        )}
      </div>

      {phone && !phone.connected && phone.qr && (
        <div className="pointer-events-none absolute bottom-5 left-4 z-20 rounded-xl border border-amber-300/30 bg-black/70 p-2 text-center backdrop-blur-md">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={phone.qr}
            alt="QR code for the phone steering wheel"
            className="h-28 w-28 rounded-lg bg-white p-1"
          />
          <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.18em] text-amber-200">
            Scan to drive
          </div>
          <div className="font-mono text-[10px] text-white/60">
            {phone.roomCode ?? "—"}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(88vw,42rem)] -translate-x-1/2">
        <div className="mx-auto w-fit rounded-xl border border-cyan-400/20 bg-black/60 px-5 py-2 text-center backdrop-blur-md">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
            {mode === "split" ? "Split screen · two wheel controllers" : "First to 3 laps"}
          </div>
          <div className="mt-1 flex items-center justify-center gap-4 text-lg font-bold">
            <span className="text-cyan-300">
              {leftLabel} {Math.min(leftScore + 1, RACE_LAPS)}/{RACE_LAPS}
            </span>
            <span className="text-zinc-600">·</span>
            <span className="text-rose-300">
              {rightLabel} {Math.min(rightScore + 1, RACE_LAPS)}/{RACE_LAPS}
            </span>
          </div>
        </div>
      </div>

      {mode === "split" && (
        <>
          <div className="pointer-events-none absolute bottom-5 left-[clamp(1rem,12vw,8rem)] z-20 rounded-lg border border-cyan-400/25 bg-black/50 px-3 py-2 font-mono text-[11px] text-cyan-200 backdrop-blur-sm">
            P1 · {Math.round(hud.wSpeed * 3.6)} km/h
          </div>
          <div className="pointer-events-none absolute bottom-5 right-[clamp(1rem,12vw,8rem)] z-20 rounded-lg border border-rose-400/25 bg-black/50 px-3 py-2 font-mono text-[11px] text-rose-200 backdrop-blur-sm">
            P2 · {Math.round(hud.bSpeed * 3.6)} km/h
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-px bg-white/10" />
        </>
      )}

      {mode !== "split" && (
        <div className="pointer-events-none absolute bottom-5 right-4 z-20 rounded-lg border border-cyan-400/25 bg-black/50 px-3 py-2 font-mono text-[11px] text-cyan-200 backdrop-blur-sm">
          {Math.round((playerColor === "w" ? hud.wSpeed : hud.bSpeed) * 3.6)} km/h
        </div>
      )}

      {mode !== "split" && (
        <div className="pointer-events-none absolute bottom-5 left-4 z-20 max-w-[min(82vw,26rem)] rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-[11px] leading-relaxed text-white/55 backdrop-blur-sm">
          W / ↑ accelerate · S / ↓ brake · A D / ← → steer
        </div>
      )}

      {hud.countdownMs > 0 && !hud.winner && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="text-center">
            <div className="text-[10px] uppercase tracking-[0.5em] text-cyan-300/70">
              Get ready
            </div>
            <div className="mt-2 text-8xl font-black tabular-nums text-white drop-shadow-[0_10px_40px_rgba(34,211,238,0.45)]">
              {countdownSeconds > 0 ? countdownSeconds : 1}
            </div>
          </div>
        </div>
      )}

      {hud.showGo && !hud.winner && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="text-7xl font-black uppercase tracking-tight text-cyan-300 drop-shadow-[0_12px_50px_rgba(34,211,238,0.7)]">
            Go
          </div>
        </div>
      )}

      {hud.winner && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/35">
          <div className="rounded-2xl border border-white/15 bg-black/80 px-10 py-7 text-center shadow-2xl backdrop-blur-md">
            <div className="text-[10px] uppercase tracking-[0.35em] text-white/45">
              Race finished
            </div>
            <div className="mt-2 text-4xl font-black">
              {(() => {
                const winnerName =
                  mode === "split"
                    ? hud.winner === "w"
                      ? "Player 1"
                      : "Player 2"
                    : hud.winner === playerColor
                      ? "You"
                      : opponentName;
                return winnerName === "You" ? "You win" : `${winnerName} wins`;
              })()}
            </div>
            <div className="mt-2 font-mono text-xs text-white/50">
              {mode === "split"
                ? "Split-screen race complete."
                : result === "win"
                  ? "You took the checkered flag."
                  : "Better luck next lap."}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
