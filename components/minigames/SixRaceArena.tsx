"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SoundToggleButton from "@/components/SoundToggleButton";
import MobileGyroControls from "@/components/minigames/MobileGyroControls";
import NitroHud from "@/components/minigames/NitroHud";
import NitroSpeedOverlay from "@/components/minigames/NitroSpeedOverlay";
import RaceMiniMap from "@/components/minigames/RaceMiniMap";
import RaceTelemetryBadge from "@/components/minigames/RaceTelemetryBadge";
import { useIsMobileDevice } from "@/lib/mobileDevice";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  getResolutionPreset,
  subscribeResolutionPreset,
  type ResolutionPreset,
} from "@/lib/racingSettings";
import { buildRacingWorld } from "@/lib/racingScene3D";
import {
  computeIntroOrbitCameraPose,
  resolveRaceCameraObstruction,
} from "@/lib/racingCamera3D";
import {
  getTrackCeilingHeightAt,
  getTrackRoadHeightAt,
  getTrackRoadPoseAt,
  hasTrackRoadHeightProfile,
} from "@/lib/racingMapGlb";
import { createRaceNitroPickupField } from "@/lib/racingNitro3D";
import { createRacingVfx } from "@/lib/racingVfx3D";
import { createRaceCarMesh, type RaceCarWheelRig } from "@/lib/racingCarMesh3D";
import { upgradeCarMeshWithGlb } from "@/lib/racingCarGlb";
import {
  createRaceEngineAudio,
  createRaceMusicPlayer,
  playRaceCountdown,
  playRaceFinish,
  playRaceLap,
  playRaceNitroPickup,
} from "@/lib/audio";
import {
  RACE_AI_MAX_SPEED,
  RACE_COUNTDOWN_MS,
  RACE_PRE_RACE_MS,
  RACE_MAX_SPEED,
  RACE_TRACKS,
  aiRaceControl,
  carToSnapshot,
  emptyRaceControl,
  freshRaceControl,
  stepRaceNitroPickups,
  trackCenter,
  type RaceControl,
  type RaceTrackId,
} from "@/lib/racing";
import {
  resolveRaceCar,
  type RaceCarId,
} from "@/lib/racingCars";
import type { RaceEnvId } from "@/lib/racingEnvironments";
import {
  SIX_RACE_CAR_IDS,
  SIX_RACE_PALETTE,
  SIX_RACE_PLAYER_COUNT,
  createSixRaceEntrants,
  sixRaceOrder,
  sixRaceWinner,
  stepSixRace,
  type SixRaceEntrant,
  type SixRaceSnapshot,
} from "@/lib/sixRace";

type SixRaceArenaProps = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  carIds: readonly RaceCarId[];
  controlsRef: MutableRefObject<Record<number, RaceControl>>;
  /** True when that seat is driven by a connected human (phone or online guest). */
  remoteSeats: readonly boolean[];
  /** Optional online room mode: renders a single full-screen chase view for localSeat. */
  onlineMode?: "host" | "guest";
  localSeat?: number;
  playerNames?: readonly string[];
  roomCode?: string | null;
  pingMs?: number | null;
  snapshot?: SixRaceSnapshot | null;
  onSnapshot?: (snapshot: SixRaceSnapshot) => void;
  onLocalInput?: (control: RaceControl) => void;
  onExit: () => void;
  onRematch: () => void;
};

type SixHud = {
  countdownMs: number;
  showGo: boolean;
  winner: { seat: number; name: string; carName: string } | null;
  order: {
    seat: number;
    name: string;
    carName: string;
    laps: number;
    progress: number;
    colorHex: string;
  }[];
  cars: {
    seat: number;
    x: number;
    z: number;
    heading: number;
    speed: number;
    colorHex: string;
    nitro: number;
    boosting: boolean;
  }[];
};

const EMPTY_HUD: SixHud = {
  countdownMs: RACE_PRE_RACE_MS,
  showGo: false,
  winner: null,
  order: [],
  cars: [],
};

function angleDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function lerpAngle(from: number, to: number, amount: number): number {
  return from + angleDelta(from, to) * amount;
}

function animateWheels(
  mesh: THREE.Group,
  speed: number,
  dt: number,
  yawRate: number,
): void {
  const wheels = mesh.userData.wheels as RaceCarWheelRig[] | undefined;
  if (!wheels) return;
  const steer =
    Math.abs(speed) > 1
      ? THREE.MathUtils.clamp(
          Math.atan((2.6 * yawRate) / Math.abs(speed)),
          -0.5,
          0.5,
        )
      : 0;
  const steerFollow = Math.min(1, dt * 14);
  for (const wheel of wheels) {
    wheel.spin.rotation.x =
      (wheel.spin.rotation.x + (speed * dt) / wheel.radius) % (Math.PI * 2);
    if (wheel.front) {
      wheel.pivot.rotation.y +=
        (steer - wheel.pivot.rotation.y) * steerFollow;
    }
  }
}

export default function SixRaceArena({
  trackId,
  envId,
  targetLaps,
  carIds,
  controlsRef,
  remoteSeats,
  onlineMode,
  localSeat = 0,
  playerNames,
  roomCode = null,
  pingMs = null,
  snapshot = null,
  onSnapshot,
  onLocalInput,
  onExit,
  onRematch,
}: SixRaceArenaProps) {
  const isOnline = onlineMode === "host" || onlineMode === "guest";
  const isGuest = onlineMode === "guest";
  const isMobile = useIsMobileDevice();
  const activeSeat = Math.max(
    0,
    Math.min(SIX_RACE_PLAYER_COUNT - 1, localSeat),
  );
  const sprint = Boolean(RACE_TRACKS[trackId]?.sprint);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const remoteSeatsRef = useRef(remoteSeats);
  const snapshotRef = useRef<SixRaceSnapshot | null>(snapshot);
  const onSnapshotRef = useRef(onSnapshot);
  const onLocalInputRef = useRef(onLocalInput);
  const playerNamesRef = useRef(playerNames);
  const [hud, setHud] = useState<SixHud>(EMPTY_HUD);
  const [fps, setFps] = useState(0);
  const [resolution, setResolution] = useState<ResolutionPreset>(() =>
    getResolutionPreset(),
  );
  const resolutionRef = useRef<ResolutionPreset>(resolution);
  const hudKeyRef = useRef("");

  useEffect(() => {
    resolutionRef.current = resolution;
  }, [resolution]);

  useEffect(() => {
    return subscribeResolutionPreset((next) => {
      resolutionRef.current = next;
      setResolution(next);
    });
  }, []);

  useEffect(() => {
    remoteSeatsRef.current = remoteSeats;
  }, [remoteSeats]);
  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);
  useEffect(() => {
    onSnapshotRef.current = onSnapshot;
  }, [onSnapshot]);
  useEffect(() => {
    onLocalInputRef.current = onLocalInput;
  }, [onLocalInput]);
  useEffect(() => {
    playerNamesRef.current = playerNames;
  }, [playerNames]);

  const seatSpecs = useMemo(
    () =>
      Array.from({ length: SIX_RACE_PLAYER_COUNT }, (_, seat) =>
        resolveRaceCar(
          carIds[seat] ?? SIX_RACE_CAR_IDS[seat],
          SIX_RACE_CAR_IDS[seat],
        ),
      ),
    [carIds],
  );

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();
    const computeQuality = (preset: ResolutionPreset) => {
      const baseQuality = getRenderQuality(1.5, preset);
      // Six simultaneous split views stay capped at 30 fps without shadows;
      // single-viewport online mode runs at full quality.
      if (isOnline) return baseQuality;
      return {
        ...baseQuality,
        pixelRatio: preset === "auto" ? 1 : baseQuality.pixelRatio,
        frameIntervalMs: Math.max(baseQuality.frameIntervalMs, 1000 / 30),
        shadows: false,
        antialias: false,
      };
    };
    let quality = computeQuality(resolutionRef.current);

    let renderer: THREE.WebGLRenderer;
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
    renderer.shadowMap.enabled = quality.shadows;
    if (quality.shadows) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.autoClear = false;
    host.appendChild(renderer.domElement);

    const trackMeta = RACE_TRACKS[trackId];
    const rawCameraFar = Math.max(560, trackMeta.maxExtent * 4.4);
    const cameraFar = isMobile ? Math.min(rawCameraFar, 420) : rawCameraFar;
    const cameraAspect = isOnline ? width / height : width / 3 / (height / 2);
    const cameras = Array.from(
      { length: SIX_RACE_PLAYER_COUNT },
      () => new THREE.PerspectiveCamera(56, cameraAspect, 0.1, cameraFar),
    );
    const cameraPositions = cameras.map(() => new THREE.Vector3());
    const cameraInit = cameras.map(() => false);
    const cameraDesired = new THREE.Vector3();
    const cameraLookAt = new THREE.Vector3();
    const cameraAnchor = new THREE.Vector3();
    const cameraDirection = new THREE.Vector3();
    const cameraRaycaster = new THREE.Raycaster();
    let lastCameraObstructionAt = 0;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const world = buildRacingWorld({ scene, trackId, envId });
    const nitroField = createRaceNitroPickupField({ scene, trackId });
    const vfx = createRacingVfx({ scene, envId, lowPower: !isOnline || isMobile || quality.lowPower });
    const entrants = createSixRaceEntrants(trackId, carIds);
    let finishConfettiPlayed = false;
    let guestInit = false;
    let prevGuestPickupActive: Map<number, boolean> | null = null;
    const meshes = entrants.map((entrant) => {
      const mesh = createRaceCarMesh(entrant.carId);
      mesh.rotation.order = "YXZ";
      mesh.position.set(entrant.car.x, 0.08, entrant.car.z);
      mesh.rotation.y = entrant.car.heading;
      scene.add(mesh);
      return mesh;
    });
    const cancelGlb = meshes.map((mesh, seat) =>
      upgradeCarMeshWithGlb(mesh, entrants[seat].carId),
    );
    const carHeights = entrants.map(() => 0);
    const carPitches = entrants.map(() => 0);
    const carRolls = entrants.map(() => 0);
    let carYInit = false;
    let roadProfileApplied = false;

    const controls = controlsRef.current;
    const startAt = performance.now() + RACE_PRE_RACE_MS;
    let winner: SixRaceEntrant | null = null;
    let goAt = 0;
    let lastSnapshotAt = 0;
    const engineAudio = createRaceEngineAudio();
    const raceMusic = createRaceMusicPlayer({
      waitForTrack: isGuest,
    });
    let lastCountdownTick = 4;
    let goSoundPlayed = false;
    let finishSoundPlayed = false;
    let lastLocalLaps = 0;
    let lastHudAt = 0;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let animationFrame = 0;
    let disposed = false;
    const keys = new Set<string>();
    const keyboardEnabled = () =>
      isOnline ? true : !remoteSeatsRef.current[0];
    let viewportW = width;
    let viewportH = height;

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Space",
          "ShiftLeft",
          "ShiftRight",
        ].includes(event.code)
      ) {
        event.preventDefault();
      }
      keys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => keys.delete(event.code);
    const onBlur = () => keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    function updateCamera(
      camera: THREE.PerspectiveCamera,
      car: SixRaceEntrant["car"],
      position: THREE.Vector3,
      initialized: boolean,
      dt: number,
      groundY: number,
      checkObstruction: boolean,
      boosting: boolean,
      countdownMsNow: number,
    ): boolean {
      const forwardX = Math.sin(car.heading);
      const forwardZ = Math.cos(car.heading);
      const carCeiling = sprint ? getTrackCeilingHeightAt(trackId, car.angle) : null;
      const backCeiling = sprint
        ? getTrackCeilingHeightAt(trackId, car.angle - 0.018)
        : null;
      const ceilingY =
        carCeiling !== null && backCeiling !== null
          ? Math.min(carCeiling, backCeiling)
          : (carCeiling ?? backCeiling);
      const maxCameraY =
        ceilingY !== null ? Math.max(groundY + 1.35, ceilingY - 0.55) : undefined;
      const baseChase = (sprint ? 8.2 : 11.6) - (boosting ? 0.75 : 0);
      const baseHeight = sprint ? 2.35 : 5.3;
      const underLowDeck =
        maxCameraY !== undefined && groundY + baseHeight > maxCameraY;
      const chase = underLowDeck ? Math.min(baseChase, 6.0) : baseChase;
      const height = underLowDeck
        ? Math.max(1.35, maxCameraY - groundY)
        : baseHeight;
      const lookAhead = sprint ? 6.4 : 7.4;
      const inIntro = !winner && countdownMsNow > 0;
      if (inIntro) {
        computeIntroOrbitCameraPose({
          carX: car.x,
          carZ: car.z,
          heading: car.heading,
          groundY,
          countdownMs: countdownMsNow,
          totalPreRaceMs: RACE_PRE_RACE_MS,
          chaseDist: chase,
          chaseHeight: height,
          lookAhead,
          sprint,
          outPosition: cameraDesired,
          outLookAt: cameraLookAt,
        });
      } else {
        cameraDesired.set(
          car.x - forwardX * chase,
          groundY + height,
          car.z - forwardZ * chase,
        );
        cameraLookAt.set(
          car.x + forwardX * lookAhead,
          groundY + (underLowDeck ? 0.95 : 1.15),
          car.z + forwardZ * lookAhead,
        );
      }
      if (maxCameraY !== undefined) {
        cameraDesired.y = Math.min(cameraDesired.y, maxCameraY);
      }
      cameraAnchor.set(car.x, groundY + 1.05, car.z);
      if (checkObstruction) {
        resolveRaceCameraObstruction({
          desired: cameraDesired,
          anchor: cameraAnchor,
          mapRoot: trackMeta.mapUrl ? world.getMapRoot() : null,
          raycaster: cameraRaycaster,
          direction: cameraDirection,
          maxCameraY,
        });
      }
      if (!initialized || position.distanceToSquared(cameraDesired) > 45 * 45) {
        position.copy(cameraDesired);
      } else {
        const follow = 1 - Math.exp(-(inIntro ? 12 : 14.5) * dt);
        position.x += (cameraDesired.x - position.x) * follow;
        position.y += (cameraDesired.y - position.y) * follow;
        position.z += (cameraDesired.z - position.z) * follow;
      }
      const targetFov = boosting ? 65 : 56;
      const nextFov = camera.fov + (targetFov - camera.fov) * Math.min(1, dt * 8);
      if (Math.abs(nextFov - camera.fov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(position);
      camera.lookAt(cameraLookAt);
      return true;
    }

    let lastKeyboardWriteAt = -1;

    function hasKeyboardInput(): boolean {
      return (
        keys.has("KeyW") ||
        keys.has("ArrowUp") ||
        keys.has("KeyS") ||
        keys.has("ArrowDown") ||
        keys.has("KeyA") ||
        keys.has("ArrowLeft") ||
        keys.has("KeyD") ||
        keys.has("ArrowRight") ||
        keys.has("Space") ||
        keys.has("ShiftLeft") ||
        keys.has("ShiftRight")
      );
    }

    function readKeyboardControl(seat: number, now: number): RaceControl {
      const hasUp = keys.has("KeyW") || keys.has("ArrowUp");
      const hasDown = keys.has("KeyS") || keys.has("ArrowDown");
      const hasLeft = keys.has("KeyA") || keys.has("ArrowLeft");
      const hasRight = keys.has("KeyD") || keys.has("ArrowRight");
      const current = controls[seat] ?? emptyRaceControl(now);
      const desiredSteer = (hasRight ? 1 : 0) - (hasLeft ? 1 : 0);
      const steer =
        desiredSteer === 0
          ? current.steer * 0.62
          : current.steer +
            Math.max(-0.34, Math.min(0.34, desiredSteer - current.steer));
      return {
        steer,
        throttle: hasUp ? 1 : 0,
        brake: hasDown,
        boost:
          keys.has("Space") ||
          keys.has("ShiftLeft") ||
          keys.has("ShiftRight"),
        at: now,
      };
    }

    function readLocalControl(seat: number, now: number): RaceControl {
      const existing = controls[seat];
      if (
        !hasKeyboardInput() &&
        existing &&
        existing.at !== lastKeyboardWriteAt &&
        now - existing.at < 600
      ) {
        return existing;
      }
      const next = readKeyboardControl(seat, now);
      lastKeyboardWriteAt = next.at;
      return next;
    }

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      fpsFrames += 1;
      const fpsElapsed = now - fpsWindowStart;
      if (fpsElapsed >= 500) {
        setFps(Math.round((fpsFrames * 1000) / fpsElapsed));
        fpsFrames = 0;
        fpsWindowStart = now;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      let countdownMs = Math.max(0, startAt - now);

      if (isGuest) {
        // Guest uses personal phone gyro/wheel if active, otherwise keyboard
        const localControl = readLocalControl(activeSeat, now);
        controls[activeSeat] = localControl;
        onLocalInputRef.current?.(localControl);

        const snap = snapshotRef.current;
        if (snap) {
          if (snap.bgmId) raceMusic.setTrack(snap.bgmId);
          countdownMs = snap.countdownMs;
          if (countdownMs <= 0 && goAt === 0) goAt = now;
          const alpha = 1 - Math.exp(-18 * dt);
          for (const entrant of entrants) {
            const target = snap.cars[entrant.seat];
            if (!target) continue;
            if (!guestInit || Math.hypot(target.x - entrant.car.x, target.z - entrant.car.z) > 12) {
              entrant.car.x = target.x;
              entrant.car.z = target.z;
              entrant.car.heading = target.heading;
              entrant.car.speed = target.speed;
              entrant.car.nitro = target.nitro ?? entrant.car.nitro;
            } else {
              entrant.car.x += (target.x - entrant.car.x) * alpha;
              entrant.car.z += (target.z - entrant.car.z) * alpha;
              entrant.car.heading = lerpAngle(entrant.car.heading, target.heading, alpha);
              entrant.car.speed += (target.speed - entrant.car.speed) * alpha;
              if (target.nitro !== undefined) {
                entrant.car.nitro += (target.nitro - entrant.car.nitro) * alpha;
              }
            }
            entrant.car.angle = target.angle;
            entrant.car.laps = target.laps;
            entrant.car.progress = target.progress;
            entrant.car.finished = target.finished;
            entrant.car.finishAt = target.finishAt;
          }
          guestInit = true;
          winner =
            snap.winnerSeat !== null ? (entrants[snap.winnerSeat] ?? null) : null;
          if (winner) goAt = goAt || now;

          const pickupStates = snap.nitroPickups;
          const active = new Map(
            (pickupStates ?? []).map((pickup) => [pickup.id, pickup.active]),
          );
          if (pickupStates && prevGuestPickupActive) {
            for (const pickup of nitroField.pickups) {
              if (
                prevGuestPickupActive.get(pickup.id) === true &&
                active.get(pickup.id) === false
              ) {
                vfx.spawnNitroPickupBurst(
                  pickup.x,
                  getTrackRoadHeightAt(trackId, pickup.angle, pickup.x, pickup.z),
                  pickup.z,
                );
              }
            }
          }
          if (pickupStates) prevGuestPickupActive = active;
          nitroField.setActive((pickup) =>
            pickupStates ? active.get(pickup.id) === true : true,
          );
        } else {
          countdownMs = RACE_PRE_RACE_MS;
        }
      } else {
        if (countdownMs <= 0 && !winner) {
          if (goAt === 0) goAt = now;

          if (keyboardEnabled()) {
            controls[0] = readLocalControl(0, now);
          }

          for (const entrant of entrants) {
            const seat = entrant.seat;
            if (seat === 0 && keyboardEnabled()) continue;
            if (remoteSeatsRef.current[seat]) {
              controls[seat] = freshRaceControl(controls[seat], now);
            } else {
              controls[seat] = aiRaceControl(
                entrant.car,
                now,
                RACE_AI_MAX_SPEED,
                trackId,
              );
            }
          }

          let remaining = dt;
          while (remaining > 1e-6) {
            const slice = Math.min(remaining, 1 / 120);
            stepSixRace(entrants, controls, slice, trackId, targetLaps);
            remaining -= slice;
          }
          const collected = stepRaceNitroPickups(
            nitroField.pickups,
            entrants.map((entrant) => entrant.car),
            now,
            (pickup) => {
              vfx.spawnNitroPickupBurst(
                pickup.x,
                getTrackRoadHeightAt(trackId, pickup.angle, pickup.x, pickup.z),
                pickup.z,
              );
            },
          );
          if (collected > 0) {
            playRaceNitroPickup();
          }
          winner = sixRaceWinner(entrants);
          if (winner) goAt = goAt || now;
        }

        nitroField.setActive((pickup) => pickup.respawnAt <= now);

        if (onlineMode === "host" && onSnapshotRef.current && now - lastSnapshotAt > 35) {
          lastSnapshotAt = now;
          onSnapshotRef.current({
            cars: entrants.map((entrant) => carToSnapshot(entrant.car)),
            carIds: entrants.map((entrant) => entrant.carId),
            names: playerNamesRef.current ? [...playerNamesRef.current] : undefined,
            winnerSeat: winner ? winner.seat : null,
            countdownMs,
            raceKey: 0,
            at: now,
            trackId,
            envId,
            targetLaps,
            bgmId: raceMusic.track.id,
            nitroPickups: nitroField.pickups.map((pickup) => ({
              id: pickup.id,
              active: pickup.respawnAt <= now,
            })),
          });
        }
      }

      nitroField.update(now);

      const profileReady = hasTrackRoadHeightProfile(trackId);
      const snapHeights = !carYInit || (profileReady && !roadProfileApplied);
      const dropFollow = 1 - Math.exp(-20 * dt);
      const tiltFollow = 1 - Math.exp(-14 * dt);
      entrants.forEach((entrant, index) => {
        const pose = getTrackRoadPoseAt(
          trackId,
          entrant.car.x,
          entrant.car.z,
          entrant.car.angle,
          entrant.car.heading,
        );
        const mesh = meshes[index];
        const wrapped =
          Math.hypot(entrant.car.x - mesh.position.x, entrant.car.z - mesh.position.z) > 30;
        if (snapHeights || wrapped) {
          carHeights[index] = pose.y;
          carPitches[index] = pose.pitch;
          carRolls[index] = pose.roll;
        } else {
          carHeights[index] =
            pose.y >= carHeights[index]
              ? pose.y
              : carHeights[index] + (pose.y - carHeights[index]) * dropFollow;
          carPitches[index] += (pose.pitch - carPitches[index]) * tiltFollow;
          carRolls[index] += (pose.roll - carRolls[index]) * tiltFollow;
        }
      });
      carYInit = true;
      if (profileReady) roadProfileApplied = true;
      nitroField.setGroundHeight((angle, x, z) =>
        getTrackRoadHeightAt(trackId, angle, x, z),
      );

      const wallLimit = Math.max(1, trackMeta.wallLimit);
      const vfxCars = entrants.map((entrant) => {
        const mesh = meshes[entrant.seat];
        const previousHeading = mesh.rotation.y;
        const yawRate =
          angleDelta(previousHeading, entrant.car.heading) /
          Math.max(dt, 1e-4);
        mesh.position.set(
          entrant.car.x,
          carHeights[entrant.seat] + 0.08,
          entrant.car.z,
        );
        mesh.rotation.y = entrant.car.heading;
        mesh.rotation.x = carPitches[entrant.seat];
        mesh.rotation.z = carRolls[entrant.seat];
        animateWheels(mesh, entrant.car.speed, dt, yawRate);
        const ctrl = controls[entrant.seat];
        const center = trackCenter(entrant.car.angle, trackId);
        const speedBoosting =
          entrant.car.speed > RACE_MAX_SPEED * entrant.spec.speedMul + 0.4;
        return {
          id: `seat-${entrant.seat}`,
          x: entrant.car.x,
          y: carHeights[entrant.seat] + 0.08,
          z: entrant.car.z,
          heading: entrant.car.heading,
          pitch: carPitches[entrant.seat],
          roll: carRolls[entrant.seat],
          speed: entrant.car.speed,
          yawRate,
          boosting:
            ((ctrl?.boost === true && entrant.car.nitro > 0) || speedBoosting) &&
            !entrant.car.finished,
          braking: ctrl?.brake === true,
          lateralRatio: Math.min(
            1,
            Math.hypot(entrant.car.x - center.x, entrant.car.z - center.z) /
              wallLimit,
          ),
        };
      });
      vfx.updateCars(vfxCars, dt, now / 1000);
      if (winner && !finishConfettiPlayed) {
        finishConfettiPlayed = true;
        vfx.spawnFinishConfetti(
          winner.car.x,
          carHeights[winner.seat],
          winner.car.z,
        );
      }
      vfx.update(dt, now / 1000);

      renderer.setScissorTest(false);
      renderer.clear();
      const checkCameraObstruction = now - lastCameraObstructionAt > 90;
      if (checkCameraObstruction) lastCameraObstructionAt = now;

      if (isOnline) {
        const camera = cameras[activeSeat];
        camera.aspect = viewportW / Math.max(1, viewportH);
        camera.updateProjectionMatrix();
        cameraInit[activeSeat] = updateCamera(
          camera,
          entrants[activeSeat].car,
          cameraPositions[activeSeat],
          cameraInit[activeSeat],
          dt,
          carHeights[activeSeat],
          checkCameraObstruction,
          vfxCars[activeSeat]?.boosting === true,
          countdownMs,
        );
        renderer.setViewport(0, 0, viewportW, viewportH);
        renderer.render(scene, camera);
      } else {
        const cellW = Math.floor(viewportW / 3);
        const cellH = Math.floor(viewportH / 2);
        renderer.setScissorTest(true);
        for (const entrant of entrants) {
          const seat = entrant.seat;
          const col = seat % 3;
          const row = Math.floor(seat / 3);
          const x = col * cellW;
          const y = (1 - row) * cellH;
          const camera = cameras[seat];
          camera.aspect = cellW / cellH;
          camera.updateProjectionMatrix();
          cameraInit[seat] = updateCamera(
            camera,
            entrant.car,
            cameraPositions[seat],
            cameraInit[seat],
            dt,
            carHeights[seat],
            checkCameraObstruction,
            vfxCars[seat]?.boosting === true,
            countdownMs,
          );
          renderer.setViewport(x, y, cellW, cellH);
          renderer.setScissor(x, y, cellW, cellH);
          renderer.render(scene, camera);
        }
        renderer.setScissorTest(false);
      }

      if (!winner) {
        if (countdownMs > 0) {
          if (countdownMs <= RACE_COUNTDOWN_MS) {
            const sec = Math.ceil(countdownMs / 1000);
            if ((sec === 3 || sec === 2 || sec === 1) && sec < lastCountdownTick) {
              lastCountdownTick = sec;
              playRaceCountdown(sec);
              raceMusic.start();
            }
          }
        } else if (!goSoundPlayed) {
          goSoundPlayed = true;
          playRaceCountdown("go");
          raceMusic.start();
        }
      }
      const localLaps = entrants[activeSeat]?.car.laps ?? 0;
      if (targetLaps > 1 && localLaps > lastLocalLaps && localLaps < targetLaps) {
        playRaceLap(localLaps === targetLaps - 1);
      }
      lastLocalLaps = localLaps;
      if (winner && !finishSoundPlayed) {
        finishSoundPlayed = true;
        playRaceFinish(winner.seat === activeSeat);
        raceMusic.fadeOut();
      }
      const localVfx = vfxCars[activeSeat];
      if (localVfx) {
        const speedRatio = localVfx.speed / RACE_MAX_SPEED;
        const drift =
          localVfx.speed >= 12
            ? Math.max(
                Math.abs(localVfx.yawRate) > 0.58
                  ? Math.min(1, (Math.abs(localVfx.yawRate) - 0.55) / 1.05)
                  : 0,
                localVfx.braking ? Math.min(0.85, speedRatio) : 0,
              )
            : 0;
        const verge =
          localVfx.lateralRatio >= 0.66
            ? Math.min(1, (localVfx.lateralRatio - 0.66) / 0.34)
            : 0;
        const dirt =
          localVfx.speed >= 6
            ? Math.min(
                1,
                (verge + (vfx.surface.wetSpray ? 0.45 : 0)) *
                  Math.min(1, speedRatio),
              )
            : 0;
        engineAudio.update(speedRatio, localVfx.braking, countdownMs <= 0 && !winner, {
          boosting: localVfx.boosting,
          driftIntensity: drift,
          dirtIntensity: dirt,
          wetSurface: vfx.surface.wetSpray,
        });
      }

      if (now - lastHudAt > 50 || winner) {
        lastHudAt = now;
        const names = playerNamesRef.current;
        const labelFor = (seat: number) =>
          names?.[seat]?.trim() || `P${seat + 1}`;
        const order = sixRaceOrder(entrants).map((entrant) => ({
          seat: entrant.seat,
          name: labelFor(entrant.seat),
          carName: seatSpecs[entrant.seat].name,
          laps: entrant.car.laps,
          progress: entrant.car.progress,
          colorHex: SIX_RACE_PALETTE[entrant.seat],
        }));
        const carPositions = entrants.map((entrant) => ({
          seat: entrant.seat,
          x: entrant.car.x,
          z: entrant.car.z,
          heading: entrant.car.heading,
          speed: entrant.car.speed,
          colorHex: SIX_RACE_PALETTE[entrant.seat],
          nitro: entrant.car.nitro,
          boosting: vfxCars[entrant.seat]?.boosting === true,
        }));
        const next: SixHud = {
          countdownMs,
          showGo: !winner && goAt > 0 && now - goAt < 850,
          winner: winner
            ? {
                seat: winner.seat,
                name: labelFor(winner.seat),
                carName: seatSpecs[winner.seat].name,
              }
            : null,
          order,
          cars: carPositions,
        };
        const key = `${Math.ceil(next.countdownMs / 100)}|${next.winner?.seat ?? ""}|${next.order
          .map((entry) => `${entry.seat}:${entry.laps}`)
          .join(",")}|${next.showGo}|${next.cars
          .map(
            (entry) =>
              `${entry.seat}:${entry.x.toFixed(1)}:${entry.z.toFixed(1)}:${Math.round(
                entry.speed,
              )}:${Math.round(entry.nitro)}:${entry.boosting ? 1 : 0}`,
          )
          .join(",")}`;
        if (key !== hudKeyRef.current) {
          hudKeyRef.current = key;
          setHud(next);
        }
      }
    }
    animate();

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      viewportW = w;
      viewportH = h;
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    const unsubscribeResolution = subscribeResolutionPreset((nextPreset) => {
      const nextQuality = computeQuality(nextPreset);
      quality = nextQuality;
      renderer.setPixelRatio(nextQuality.pixelRatio);
      renderer.setSize(viewportW, viewportH);
      if (renderer.shadowMap.enabled !== nextQuality.shadows) {
        renderer.shadowMap.enabled = nextQuality.shadows;
        renderer.shadowMap.needsUpdate = true;
      }
    });

    return () => {
      disposed = true;
      unsubscribeResolution();
      engineAudio.dispose();
      raceMusic.dispose();
      cancelAnimationFrame(animationFrame);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      observer.disconnect();
      cancelGlb.forEach((cancel) => cancel());
      renderer.domElement.remove();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      vfx.dispose();
      const insideGlb = (object: THREE.Object3D): boolean => {
        let node: THREE.Object3D | null = object;
        while (node) {
          if (node.userData?.isGlbCar) return true;
          node = node.parent;
        }
        return false;
      };
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh && !insideGlb(object)) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          for (const material of materials) material.dispose();
        }
      });
      world.disposeTextures();
      world.dispose();
      scene.clear();
    };
    // Rebuild on a new race or when the selected track/cars/mode change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, envId, targetLaps, carIds, onlineMode, activeSeat]);

  const winner = hud.winner;
  const localHudCar = hud.cars.find((entry) => entry.seat === activeSeat);

  return (
    <div className="relative h-screen w-screen touch-none overflow-hidden bg-[#04060d] text-white">
      <div ref={containerRef} className="absolute inset-0" />

      {isOnline ? (
        <NitroSpeedOverlay
          active={Boolean(localHudCar?.boosting) && !winner}
          accent={SIX_RACE_PALETTE[activeSeat]}
          className="absolute inset-0 z-10"
        />
      ) : (
        /* Six viewport labels for local 6-way split screen */
        <div className="pointer-events-none absolute inset-0 z-10 grid grid-cols-3 grid-rows-2">
          {seatSpecs.map((spec, seat) => (
            <div key={spec.id} className="relative p-3">
              <div
                className="inline-flex items-center gap-2 rounded-full border bg-black/55 px-2.5 py-1 font-mono text-[10px] backdrop-blur-md"
                style={{ borderColor: `${SIX_RACE_PALETTE[seat]}66` }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: SIX_RACE_PALETTE[seat] }}
                />
                <span className="text-white/85">P{seat + 1}</span>
                <span className="text-white/45">
                  {seat === 0 && !remoteSeats[0]
                    ? "Keyboard"
                    : remoteSeats[seat]
                      ? "Phone"
                      : "AI"}
                </span>
              </div>
              {(() => {
                const car = hud.cars.find((entry) => entry.seat === seat);
                return (
                  <>
                    <NitroSpeedOverlay
                      active={Boolean(car?.boosting) && !winner}
                      accent={SIX_RACE_PALETTE[seat]}
                      className="absolute inset-0"
                    />
                    <NitroHud
                      compact
                      nitro={car?.nitro ?? 0}
                      boosting={car?.boosting ?? false}
                      label={`P${seat + 1}`}
                      accent={SIX_RACE_PALETTE[seat]}
                      className="absolute inset-x-3 top-12"
                    />
                  </>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onExit}>
          ← Racing Modes
        </Button>
        <Badge variant="accent" className="font-mono text-[10px]">
          {isOnline ? "6P Online" : "6-Player"} · {RACE_TRACKS[trackId].name}
        </Badge>
        {isOnline && roomCode && (
          <Badge variant="outline" className="font-mono text-[10px]">
            Room {roomCode} · P{activeSeat + 1}
          </Badge>
        )}
        {(!isOnline || onlineMode === "host") && (
          <Button variant="outline" size="sm" onClick={onRematch}>
            Rematch
          </Button>
        )}
        <SoundToggleButton />
      </div>

      <RaceTelemetryBadge
        fps={fps}
        pingMs={pingMs}
        online={isOnline}
        resolution={resolution}
        className="absolute right-4 top-4 z-20"
      />

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2">
        <div className="rounded-xl border border-cyan-400/20 bg-black/60 px-5 py-2 text-center backdrop-blur-md">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
            {sprint && targetLaps <= 1
              ? "Point-to-point sprint"
              : `First to ${targetLaps} ${targetLaps === 1 ? "lap" : "laps"}`}
          </div>
          <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-xs">
            {hud.order.slice(0, 3).map((entry) => (
              <span
                key={entry.seat}
                className={
                  entry.seat === activeSeat && isOnline
                    ? "font-bold text-cyan-300"
                    : "text-white/80"
                }
              >
                {entry.name}{" "}
                {sprint && targetLaps <= 1
                  ? `${Math.round(entry.progress * 100)}%`
                  : `${Math.min(entry.laps + 1, targetLaps)}/${targetLaps}`}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute right-4 top-20 z-20 hidden w-52 rounded-xl border border-white/10 bg-black/55 p-3 backdrop-blur-md md:block">
        <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-white/40">
          Leaderboard
        </div>
        <div className="mt-2 space-y-1">
          {hud.order.map((entry, index) => (
            <div
              key={entry.seat}
              className={`flex items-center justify-between gap-2 font-mono text-[10px] ${
                entry.seat === activeSeat && isOnline ? "text-white font-bold" : ""
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="text-white/35">{index + 1}</span>
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.colorHex }}
                />
                <span className="truncate text-white/80">
                  {entry.name}
                  {entry.seat === activeSeat && isOnline ? " (You)" : ""}
                </span>
              </span>
              <span className="text-white/45">
                {sprint && targetLaps <= 1
                  ? `${Math.round(entry.progress * 100)}%`
                  : `${Math.min(entry.laps + 1, targetLaps)}/${targetLaps}`}
              </span>
            </div>
          ))}
        </div>
      </div>

      <RaceMiniMap
        trackId={trackId}
        cars={hud.cars.map((car) => ({
          id: `seat-${car.seat}`,
          x: car.x,
          z: car.z,
          heading: car.heading,
          color: car.colorHex,
          label: String(car.seat + 1),
          player: car.seat === activeSeat,
        }))}
        className={`absolute right-4 z-20 ${
          isMobile ? "bottom-44 w-24 sm:w-36" : isOnline ? "bottom-20 w-36 sm:w-40" : "bottom-4 w-36 sm:w-40"
        }`}
      />

      {isOnline && (
        <>
          <div className={`pointer-events-none absolute right-4 z-20 rounded-lg border border-cyan-400/25 bg-black/55 px-3 py-2 font-mono text-[11px] text-cyan-200 backdrop-blur-sm ${isMobile ? "bottom-36" : "bottom-5"}`}>
            {Math.round((localHudCar?.speed ?? 0) * 3.6)} km/h
          </div>
          <NitroHud
            nitro={localHudCar?.nitro ?? 0}
            boosting={localHudCar?.boosting ?? false}
            label={`P${activeSeat + 1} Nitro`}
            accent={SIX_RACE_PALETTE[activeSeat]}
            className={`absolute left-1/2 z-20 w-[min(82vw,22rem)] -translate-x-1/2 ${isMobile ? "bottom-36" : "bottom-14"}`}
          />
        </>
      )}

      {hud.countdownMs > RACE_COUNTDOWN_MS && !winner && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center">
          <div className="rounded-full border border-cyan-300/25 bg-black/60 px-5 py-2 text-center backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-200/90">
              Starting grid · {RACE_TRACKS[trackId].name}
            </div>
          </div>
        </div>
      )}
      {hud.countdownMs > 0 && hud.countdownMs <= RACE_COUNTDOWN_MS && !winner && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <div className="rounded-2xl border border-cyan-300/25 bg-black/65 px-8 py-4 text-center backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-200/70">
              Get ready
            </div>
            <div className="mt-1 text-5xl font-black text-cyan-300">
              {Math.ceil(hud.countdownMs / 1000)}
            </div>
          </div>
        </div>
      )}
      {hud.showGo && !winner && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <div className="text-7xl font-black text-cyan-300 drop-shadow-[0_0_30px_rgba(34,211,238,0.65)]">
            GO
          </div>
        </div>
      )}

      {winner && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/45 backdrop-blur-sm">
          <div className="rounded-2xl border border-cyan-300/30 bg-[#080d17]/95 p-7 text-center shadow-2xl">
            <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-200/70">
              Race complete
            </div>
            <h2 className="mt-2 text-3xl font-black text-white">
              {winner.seat === activeSeat && isOnline
                ? "You win!"
                : `${winner.name} wins`}
            </h2>
            <p className="mt-1 text-sm text-white/55">{winner.carName}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {(!isOnline || onlineMode === "host") ? (
                <Button variant="accent" onClick={onRematch}>
                  Rematch
                </Button>
              ) : (
                <span className="self-center font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-200/70">
                  Waiting for host to rematch…
                </span>
              )}
              <Button variant="outline" onClick={onExit}>
                Exit
              </Button>
            </div>
          </div>
        </div>
      )}

      {!isMobile && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-20 rounded-lg border border-white/10 bg-black/55 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-white/45 backdrop-blur-md">
          {isOnline
            ? "W/S/A/D or arrows · Space/Shift nitro · empty seats race as AI"
            : "P1: W/S/A/D or arrows · Space/Shift nitro · empty seats race as AI"}
        </div>
      )}

      {isMobile && (
        <MobileGyroControls
          disabled={Boolean(winner)}
          onControl={(control) => {
            controlsRef.current[activeSeat] = control;
            onLocalInputRef.current?.(control);
          }}
        />
      )}
    </div>
  );
}
