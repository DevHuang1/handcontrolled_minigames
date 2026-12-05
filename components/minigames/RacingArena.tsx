"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SoundToggleButton from "@/components/SoundToggleButton";
import MobileGyroControls from "@/components/minigames/MobileGyroControls";
import NitroHud from "@/components/minigames/NitroHud";
import NitroSpeedOverlay from "@/components/minigames/NitroSpeedOverlay";
import RaceTelemetryBadge from "@/components/minigames/RaceTelemetryBadge";
import { useIsMobileDevice } from "@/lib/mobileDevice";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  getResolutionPreset,
  subscribeResolutionPreset,
  type ResolutionPreset,
} from "@/lib/racingSettings";
import RaceMiniMap from "@/components/minigames/RaceMiniMap";
import {
  createRaceEngineAudio,
  createRaceMusicPlayer,
  playRaceCountdown,
  playRaceFinish,
  playRaceLap,
  playRaceNitroPickup,
  playRaceWallScrape,
} from "@/lib/audio";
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
import { upgradeCarMeshWithGlb } from "@/lib/racingCarGlb";
import {
  interpolateRaceSnapshotFrames,
  type RaceSnapshotFrame,
} from "@/lib/raceInterpolation";
import {
  createRaceCarMesh,
  type RaceCarWheelRig,
} from "@/lib/racingCarMesh3D";
import {
  DEFAULT_PLAYER_CAR,
  DEFAULT_RIVAL_CAR,
  resolveRaceCar,
  type RaceCarId,
} from "@/lib/racingCars";
import {
  DEFAULT_RACE_ENV,
  resolveRaceEnv,
  type RaceEnvId,
} from "@/lib/racingEnvironments";
import {
  DEFAULT_RACE_TRACK,
  RACE_AI_MAX_SPEED,
  RACE_COUNTDOWN_MS,
  RACE_PRE_RACE_MS,
  RACE_LAPS,
  RACE_MAX_SPEED,
  RACE_TRACKS,
  aiRaceControl,
  carFromSnapshot,
  carToSnapshot,
  createRaceCars,
  freshRaceControl,
  raceWinner,
  stepRaceCar,
  stepRaceNitroPickups,
  trackCenter,
  type RaceCarState,
  type RaceColor,
  type RaceControl,
  type RaceSnapshot,
  type RaceTrackId,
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
  trackId?: RaceTrackId;
  envId?: RaceEnvId;
  carW?: RaceCarId;
  carB?: RaceCarId;
  targetLaps?: number;
  opponentName: string;
  onExit: () => void;
  onRematch: () => void;
  online?: {
    roomCode: string | null;
    connected: boolean;
    pingMs?: number | null;
    onLeave: () => void;
  };
  phone?: {
    roomCode: string | null;
    connected: boolean;
    qr?: string | null;
  };
  mobile?: {
    enabled: boolean;
    gyroGranted?: boolean;
    onControl?: (control: RaceControl) => void;
  };
};

type HudState = {
  wLaps: number;
  bLaps: number;
  wProgress: number;
  bProgress: number;
  wSpeed: number;
  bSpeed: number;
  wNitro: number;
  bNitro: number;
  wBoosting: boolean;
  bBoosting: boolean;
  wDrafting: boolean;
  bDrafting: boolean;
  countdownMs: number;
  winner: RaceColor | null;
  showGo: boolean;
  leader: RaceColor;
};

const EMPTY_HUD: HudState = {
  wLaps: 0,
  bLaps: 0,
  wProgress: 0,
  bProgress: 0,
  wSpeed: 0,
  bSpeed: 0,
  wNitro: 0,
  bNitro: 0,
  wBoosting: false,
  bBoosting: false,
  wDrafting: false,
  bDrafting: false,
  countdownMs: RACE_PRE_RACE_MS,
  winner: null,
  showGo: false,
  leader: "w",
};

type MiniCarState = {
  id: string;
  x: number;
  z: number;
  heading: number;
  color: string;
  label: string;
  player: boolean;
};

/**
 * Render the guest slightly behind the newest packet. The host sends at
 * 20–30 Hz, so interpolating between the two bracketing snapshots removes the
 * catch-up lurch that made remote cars look like they were glitching forward.
 */
const GUEST_INTERPOLATION_DELAY_MS = 56;

function lerpAngle(from: number, to: number, amount: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * amount;
}

function angleDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/** Rolls the tread and steers the front wheels to match the car's yaw rate. */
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
      wheel.pivot.rotation.y += (steer - wheel.pivot.rotation.y) * steerFollow;
    }
  }
}

export default function RacingArena({
  mode,
  role,
  playerColor,
  controlsRef,
  snapshot = null,
  onSnapshot,
  raceKey,
  trackId = DEFAULT_RACE_TRACK,
  envId = DEFAULT_RACE_ENV,
  carW = DEFAULT_PLAYER_CAR,
  carB = DEFAULT_RIVAL_CAR,
  targetLaps = RACE_LAPS,
  opponentName,
  onExit,
  onRematch,
  online,
  phone,
  mobile,
}: RacingArenaProps) {
  const detectedMobile = useIsMobileDevice();
  const mobileMode = (mobile ? mobile.enabled : detectedMobile) && mode !== "split";
  const effectiveTrackId =
    role === "guest" && snapshot?.trackId ? snapshot.trackId : trackId;
  const effectiveEnvId =
    role === "guest" && snapshot?.envId ? snapshot.envId : envId;
  const effectiveCarW =
    role === "guest" && snapshot?.carW ? snapshot.carW : carW;
  const effectiveCarB =
    role === "guest" && snapshot?.carB ? snapshot.carB : carB;
  const effectiveTargetLaps =
    role === "guest" && snapshot?.targetLaps ? snapshot.targetLaps : targetLaps;
  const carSpecW = resolveRaceCar(effectiveCarW, DEFAULT_PLAYER_CAR);
  const carSpecB = resolveRaceCar(effectiveCarB, DEFAULT_RIVAL_CAR);
  const trackMeta = RACE_TRACKS[effectiveTrackId];
  const envTheme = resolveRaceEnv(trackMeta.envId ?? effectiveEnvId);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const snapshotRef = useRef<RaceSnapshot | null>(snapshot);
  const snapshotReceivedAt = useRef(0);
  const snapshotBufferRef = useRef<RaceSnapshotFrame[]>([]);
  const lastSnapshotMetaRef = useRef<{
    raceKey: number;
    at: number;
  } | null>(null);
  const lastSnapshotReceivedAtRef = useRef(0);
  const snapshotIntervalRef = useRef(1000 / 60);
  const snapshotJitterRef = useRef(0);
  const hostOffsetRef = useRef(0);
  const hostOffsetInitRef = useRef(false);
  const onSnapshotRef = useRef(onSnapshot);
  const hudKeyRef = useRef("");
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [fps, setFps] = useState(0);
  const [resolution, setResolution] = useState<ResolutionPreset>(() =>
    getResolutionPreset(),
  );
  const resolutionRef = useRef<ResolutionPreset>(resolution);
  const [miniCars, setMiniCars] = useState<MiniCarState[]>([]);
  const [qrVisibleOverride, setQrVisibleOverride] = useState<boolean | null>(
    null,
  );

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
    onSnapshotRef.current = onSnapshot;
  }, [onSnapshot]);

  useEffect(() => {
    if (!snapshot) return;
    const last = lastSnapshotMetaRef.current;
    // WebRTC relay frames can be reordered; never let an older host snapshot
    // overwrite a newer one.
    if (last && snapshot.raceKey === last.raceKey && snapshot.at <= last.at) {
      return;
    }

    const receivedAt = performance.now();
    const sameRace = !last || snapshot.raceKey === last.raceKey;
    const hostInterval = last && sameRace ? snapshot.at - last.at : 0;
    if (hostInterval > 4 && hostInterval < 250) {
      snapshotIntervalRef.current =
        snapshotIntervalRef.current * 0.82 + hostInterval * 0.18;
      const arrivalInterval = receivedAt - lastSnapshotReceivedAtRef.current;
      if (lastSnapshotReceivedAtRef.current > 0 && arrivalInterval > 0) {
        const jitter = Math.min(180, Math.abs(arrivalInterval - hostInterval));
        snapshotJitterRef.current =
          snapshotJitterRef.current * 0.86 + jitter * 0.14;
      }
    }
    lastSnapshotReceivedAtRef.current = receivedAt;
    snapshotRef.current = snapshot;
    snapshotReceivedAt.current = receivedAt;
    lastSnapshotMetaRef.current = { raceKey: snapshot.raceKey, at: snapshot.at };

    // Map the host clock to this browser. Using the least-delayed packet keeps
    // bursts or jitter from dragging the interpolation timeline around.
    const offset = receivedAt - snapshot.at;
    if (!hostOffsetInitRef.current) {
      hostOffsetRef.current = offset;
      hostOffsetInitRef.current = true;
    } else {
      hostOffsetRef.current = Math.min(hostOffsetRef.current + 0.12, offset);
    }

    const buffer = snapshotBufferRef.current;
    if (!sameRace) {
      buffer.length = 0;
      snapshotIntervalRef.current = 1000 / 60;
      snapshotJitterRef.current = 0;
    }
    buffer.push({ snapshot, receivedAt });
    if (buffer.length > 90) buffer.splice(0, buffer.length - 90);
  }, [snapshot]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();

    let renderer: THREE.WebGLRenderer;
    let quality = getRenderQuality(1.5, resolutionRef.current);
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

    const splitting = mode === "split";
    const rawCameraFar = Math.max(560, trackMeta.maxExtent * 4.4);
    const cameraFar = mobileMode ? Math.min(rawCameraFar, 420) : rawCameraFar;
    const cameraW = new THREE.PerspectiveCamera(
      56,
      splitting ? width / 2 / height : width / height,
      0.1,
      cameraFar,
    );
    const cameraB = new THREE.PerspectiveCamera(
      56,
      splitting ? width / 2 / height : width / height,
      0.1,
      cameraFar,
    );

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const world = buildRacingWorld({
      scene,
      trackId: effectiveTrackId,
      envId: effectiveEnvId,
    });
    const nitroField = createRaceNitroPickupField({
      scene,
      trackId: effectiveTrackId,
    });
    const vfx = createRacingVfx({
      scene,
      envId: envTheme.id,
      lowPower: mobileMode || quality.lowPower || (splitting && quality.pixelRatio <= 1),
    });

    const carMeshes = {
      w: createRaceCarMesh(effectiveCarW),
      b: createRaceCarMesh(effectiveCarB, {
        rivalTint: effectiveCarW === effectiveCarB,
      }),
    };
    scene.add(carMeshes.w, carMeshes.b);
    const cancelGlbW = upgradeCarMeshWithGlb(carMeshes.w, effectiveCarW);
    const cancelGlbB = upgradeCarMeshWithGlb(carMeshes.b, effectiveCarB);

    const cars = createRaceCars(effectiveTrackId);
    const isSim = role !== "guest";
    const startAt = performance.now() + RACE_PRE_RACE_MS;
    let winner: RaceColor | null = null;
    let predictedPlayer: RaceCarState | null = null;
    let rivalSmoothInit = false;
    let countdownMs = RACE_PRE_RACE_MS;
    let goAt = 0;
    let lastSnapshotAt = 0;
    let cameraWInit = false;
    let cameraBInit = false;
    const cameraWPos = new THREE.Vector3();
    const cameraBPos = new THREE.Vector3();
    const cameraDesired = new THREE.Vector3();
    const cameraLookAt = new THREE.Vector3();
    const cameraAnchor = new THREE.Vector3();
    const cameraDirection = new THREE.Vector3();
    const cameraRaycaster = new THREE.Raycaster();
    let lastCameraObstructionAt = 0;
    let carYW = 0;
    let carYB = 0;
    let carPitchW = 0;
    let carPitchB = 0;
    let carRollW = 0;
    let carRollB = 0;
    let carYInit = false;
    let roadProfileApplied = false;
    let cameraWShake = 0;
    let cameraBShake = 0;
    let finishConfettiPlayed = false;
    let prevGuestPickupActive: Map<number, boolean> | null = null;
    carMeshes.w.rotation.order = "YXZ";
    carMeshes.b.rotation.order = "YXZ";
    const engineAudio = createRaceEngineAudio();
    const raceMusic = createRaceMusicPlayer({
      waitForTrack: role === "guest",
    });
    let lastCountdownTick = 4;
    let goSoundPlayed = false;
    let finishSoundPlayed = false;
    let lastPlayerLaps = 0;
    let lastRivalLaps = 0;
    let animationFrame = 0;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let lastMiniAt = 0;
    let lastMiniKey = "";
    let disposed = false;
    const viewport = { w: width, h: height };

    function updateCamera(
      camera: THREE.PerspectiveCamera,
      car: RaceCarState,
      position: THREE.Vector3,
      initialized: boolean,
      dt: number,
      groundY: number,
      checkObstruction: boolean,
      boosting: boolean,
      shake: number,
    ): boolean {
      const forwardX = Math.sin(car.heading);
      const forwardZ = Math.cos(car.heading);
      // Imported city sprints put low rail bridges and tunnels across the road,
      // so check the baked overhead ceiling height and duck underneath cleanly.
      const carCeiling = trackMeta.sprint
        ? getTrackCeilingHeightAt(effectiveTrackId, car.angle)
        : null;
      const backCeiling = trackMeta.sprint
        ? getTrackCeilingHeightAt(effectiveTrackId, car.angle - 0.018)
        : null;
      const ceilingY =
        carCeiling !== null && backCeiling !== null
          ? Math.min(carCeiling, backCeiling)
          : (carCeiling ?? backCeiling);
      const maxCameraY =
        ceilingY !== null ? Math.max(groundY + 1.35, ceilingY - 0.55) : undefined;
      const baseChase = (trackMeta.sprint ? 8.2 : 11.6) - (boosting ? 0.85 : 0);
      const baseHeight = trackMeta.sprint ? 2.35 : 5.3;
      const underLowDeck =
        maxCameraY !== undefined && groundY + baseHeight > maxCameraY;
      const chase = underLowDeck ? Math.min(baseChase, 6.0) : baseChase;
      const height = underLowDeck
        ? Math.max(1.35, maxCameraY - groundY)
        : baseHeight;
      const lookAhead = trackMeta.sprint ? 6.4 : 7.4;
      const inIntro = !winner && countdownMs > 0;
      if (inIntro) {
        computeIntroOrbitCameraPose({
          carX: car.x,
          carZ: car.z,
          heading: car.heading,
          groundY,
          countdownMs,
          totalPreRaceMs: RACE_PRE_RACE_MS,
          chaseDist: chase,
          chaseHeight: height,
          lookAhead,
          sprint: Boolean(trackMeta.sprint),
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
      const totalShake = shake + (boosting ? 0.045 : 0);
      const jx = totalShake > 0.005 ? (Math.random() - 0.5) * totalShake : 0;
      const jy = totalShake > 0.005 ? (Math.random() - 0.5) * totalShake * 0.7 : 0;
      camera.position.set(position.x + jx, position.y + jy, position.z);
      camera.lookAt(cameraLookAt);
      return true;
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
      const rawDt = Math.max(0.001, (now - lastFrame) / 1000);
      const dt = Math.min(0.05, rawDt);
      const cameraDt = Math.min(0.1, rawDt);
      lastFrame = now;

      if (isSim) {
        countdownMs = Math.max(0, startAt - now);
        if (countdownMs <= 0 && !winner) {
          if (goAt === 0) goAt = now;
          const controlW = freshRaceControl(controlsRef.current.w, now);
          let controlB: RaceControl;
          if (role === "practice") {
            controlB = aiRaceControl(
              cars.b,
              now,
              RACE_AI_MAX_SPEED,
              effectiveTrackId,
              cars.w,
            );
            controlsRef.current.b = controlB;
          } else {
            controlB = freshRaceControl(controlsRef.current.b, now);
          }
          let remaining = dt;
          let maxWallHit = 0;
          let maxWallHitW = 0;
          let maxWallHitB = 0;
          while (remaining > 1e-6) {
            const slice = Math.min(remaining, 1 / 120);
            const hitW = stepRaceCar(
              cars.w,
              controlW,
              slice,
              RACE_MAX_SPEED * carSpecW.speedMul,
              effectiveTrackId,
              {
                accelMul: carSpecW.accelMul,
                steerMul: carSpecW.steerMul,
                draftFrom: cars.b,
              },
              effectiveTargetLaps,
            );
            const hitB = stepRaceCar(
              cars.b,
              controlB,
              slice,
              (role === "practice" ? RACE_AI_MAX_SPEED : RACE_MAX_SPEED) *
                carSpecB.speedMul,
              effectiveTrackId,
              {
                accelMul: carSpecB.accelMul,
                steerMul: carSpecB.steerMul,
                draftFrom: cars.w,
              },
              effectiveTargetLaps,
            );
            const localWallHit = mode === "split" ? Math.max(hitW, hitB) : playerColor === "w" ? hitW : hitB;
            if (localWallHit > maxWallHit) maxWallHit = localWallHit;
            if (hitW > maxWallHitW) maxWallHitW = hitW;
            if (hitB > maxWallHitB) maxWallHitB = hitB;
            remaining -= slice;
          }
          if (maxWallHit > 0.15) playRaceWallScrape(maxWallHit);
          if (maxWallHitW > 0.14) {
            vfx.spawnSparks(cars.w.x, carYW, cars.w.z, maxWallHitW);
            cameraWShake = Math.max(cameraWShake, maxWallHitW * 0.42);
          }
          if (maxWallHitB > 0.14) {
            vfx.spawnSparks(cars.b.x, carYB, cars.b.z, maxWallHitB);
            cameraBShake = Math.max(cameraBShake, maxWallHitB * 0.42);
          }
          const collected = stepRaceNitroPickups(
            nitroField.pickups,
            [cars.w, cars.b],
            now,
            (pickup) => {
              vfx.spawnNitroPickupBurst(
                pickup.x,
                getTrackRoadHeightAt(effectiveTrackId, pickup.angle, pickup.x, pickup.z),
                pickup.z,
              );
            },
          );
          if (collected > 0) {
            playRaceNitroPickup();
          }
          winner = raceWinner(cars);
          if (winner) goAt = goAt || now;
        }

        if (onSnapshotRef.current && now - lastSnapshotAt > 15) {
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
            trackId: effectiveTrackId,
            envId: effectiveEnvId,
            carW: effectiveCarW,
            carB: effectiveCarB,
            targetLaps: effectiveTargetLaps,
            bgmId: raceMusic.track.id,
            nitroPickups: nitroField.pickups.map((pickup) => ({
              id: pickup.id,
              active: pickup.respawnAt <= now,
            })),
          });
        }
      } else {
        const snap = snapshotRef.current;
        if (snap) {
          if (snap.bgmId) raceMusic.setTrack(snap.bgmId);
          const hostNow = hostOffsetInitRef.current
            ? now - hostOffsetRef.current
            : now - snapshotReceivedAt.current + snap.at;
          countdownMs = Math.max(
            0,
            snap.countdownMs - Math.max(0, hostNow - snap.at),
          );
          if (countdownMs <= 0 && goAt === 0) goAt = now;

          const interpolationDelayMs = Math.max(
            GUEST_INTERPOLATION_DELAY_MS,
            Math.min(
              200,
              snapshotIntervalRef.current * 1.9 +
                snapshotJitterRef.current * 1.5 +
                20,
            ),
          );
          const sampled = interpolateRaceSnapshotFrames(
            snapshotBufferRef.current,
            hostNow - interpolationDelayMs,
            { extrapolateMs: 120, timeline: "host" },
          );
          if (sampled) {
            const rivalColor: RaceColor = playerColor === "w" ? "b" : "w";
            const rivalTarget = sampled[rivalColor];
            const rival = cars[rivalColor];
            if (!rivalSmoothInit) {
              Object.assign(rival, rivalTarget);
              rivalSmoothInit = true;
            } else {
              const dx = rivalTarget.x - rival.x;
              const dz = rivalTarget.z - rival.z;
              const error = Math.hypot(dx, dz);
              if (error > 6) {
                Object.assign(rival, rivalTarget);
              } else {
                // A final, very soft render spring on the opponent car. The
                // spline already removes network jitter; this removes the tiny
                // per-frame corrections that remain so the mesh never twitches.
                const alpha = 1 - Math.exp(-30 * dt);
                rival.x += dx * alpha;
                rival.z += dz * alpha;
                rival.heading = lerpAngle(
                  rival.heading,
                  rivalTarget.heading,
                  alpha,
                );
                rival.speed +=
                  (rivalTarget.speed - rival.speed) * alpha;
                rival.nitro =
                  rival.nitro +
                  ((rivalTarget.nitro ?? rival.nitro) - rival.nitro) * alpha;
                rival.angle = rivalTarget.angle;
                rival.laps = rivalTarget.laps;
                rival.progress = rivalTarget.progress;
                rival.finished = rivalTarget.finished;
                rival.finishAt = rivalTarget.finishAt;
              }
            }

            const hostPlayer = sampled[playerColor];
            if (!predictedPlayer || snap.winner || hostPlayer.finished) {
              predictedPlayer = carFromSnapshot(
                hostPlayer,
                playerColor,
                effectiveTrackId,
              );
            } else if (countdownMs <= 0) {
              // Local prediction: the guest's own car responds immediately to
              // their input, then eases back to the host's authoritative state.
              const spec = playerColor === "w" ? carSpecW : carSpecB;
              const control = freshRaceControl(
                controlsRef.current[playerColor],
                now,
              );
              let remaining = dt;
              while (remaining > 1e-6) {
                const slice = Math.min(remaining, 1 / 120);
                stepRaceCar(
                  predictedPlayer,
                  control,
                  slice,
                  RACE_MAX_SPEED * spec.speedMul,
                  effectiveTrackId,
                  {
                    accelMul: spec.accelMul,
                    steerMul: spec.steerMul,
                    draftFrom: cars[playerColor === "w" ? "b" : "w"],
                  },
                  effectiveTargetLaps,
                );
                remaining -= slice;
              }

              const error = Math.hypot(
                predictedPlayer.x - hostPlayer.x,
                predictedPlayer.z - hostPlayer.z,
              );
              if (error > 2.5 || predictedPlayer.laps !== hostPlayer.laps) {
                predictedPlayer = carFromSnapshot(
                  hostPlayer,
                  playerColor,
                  effectiveTrackId,
                );
              } else {
                const blend = 1 - Math.exp(-10 * dt);
                const deadzone = 0.2;
                if (error > deadzone) {
                  const strength =
                    blend * Math.min(1, (error - deadzone) / 1.2);
                  predictedPlayer.x +=
                    (hostPlayer.x - predictedPlayer.x) * strength;
                  predictedPlayer.z +=
                    (hostPlayer.z - predictedPlayer.z) * strength;
                  predictedPlayer.heading = lerpAngle(
                    predictedPlayer.heading,
                    hostPlayer.heading,
                    strength,
                  );
                  predictedPlayer.speed +=
                    (hostPlayer.speed - predictedPlayer.speed) * strength;
                }
                predictedPlayer.nitro =
                  hostPlayer.nitro ?? predictedPlayer.nitro;
                predictedPlayer.laps = hostPlayer.laps;
                predictedPlayer.progress = hostPlayer.progress;
                predictedPlayer.angle = hostPlayer.angle;
                predictedPlayer.finished = hostPlayer.finished;
                predictedPlayer.finishAt = hostPlayer.finishAt;
              }
            }
            Object.assign(cars[playerColor], predictedPlayer);
          } else {
            // First frame before the buffer fills: show the latest packet.
            for (const color of ["w", "b"] as const) {
              Object.assign(cars[color], snap.cars[color]);
            }
          }
          winner = snap.winner;
        }
      }

      if (isSim) {
        nitroField.setActive((pickup) => pickup.respawnAt <= now);
      } else {
        const pickupStates = snapshotRef.current?.nitroPickups;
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
                getTrackRoadHeightAt(effectiveTrackId, pickup.angle, pickup.x, pickup.z),
                pickup.z,
              );
            }
          }
        }
        if (pickupStates) prevGuestPickupActive = active;
        nitroField.setActive((pickup) =>
          pickupStates ? active.get(pickup.id) === true : true,
        );
      }
      nitroField.update(now);

      const poseW = getTrackRoadPoseAt(
        effectiveTrackId,
        cars.w.x,
        cars.w.z,
        cars.w.angle,
        cars.w.heading,
      );
      const poseB = getTrackRoadPoseAt(
        effectiveTrackId,
        cars.b.x,
        cars.b.z,
        cars.b.angle,
        cars.b.heading,
      );
      const profileReady = hasTrackRoadHeightProfile(effectiveTrackId);
      if (!carYInit || (profileReady && !roadProfileApplied)) {
        carYW = poseW.y;
        carYB = poseB.y;
        carPitchW = poseW.pitch;
        carPitchB = poseB.pitch;
        carRollW = poseW.roll;
        carRollB = poseB.roll;
        carYInit = true;
        if (profileReady) roadProfileApplied = true;
      } else {
        const dropFollow = 1 - Math.exp(-20 * dt);
        const tiltFollow = 1 - Math.exp(-14 * dt);
        const wrappedW =
          Math.hypot(cars.w.x - carMeshes.w.position.x, cars.w.z - carMeshes.w.position.z) > 30;
        const wrappedB =
          Math.hypot(cars.b.x - carMeshes.b.position.x, cars.b.z - carMeshes.b.position.z) > 30;
        if (wrappedW) {
          carYW = poseW.y;
          carPitchW = poseW.pitch;
          carRollW = poseW.roll;
        } else {
          carYW =
            poseW.y >= carYW
              ? poseW.y
              : carYW + (poseW.y - carYW) * dropFollow;
          carPitchW += (poseW.pitch - carPitchW) * tiltFollow;
          carRollW += (poseW.roll - carRollW) * tiltFollow;
        }
        if (wrappedB) {
          carYB = poseB.y;
          carPitchB = poseB.pitch;
          carRollB = poseB.roll;
        } else {
          carYB =
            poseB.y >= carYB
              ? poseB.y
              : carYB + (poseB.y - carYB) * dropFollow;
          carPitchB += (poseB.pitch - carPitchB) * tiltFollow;
          carRollB += (poseB.roll - carRollB) * tiltFollow;
        }
      }
      nitroField.setGroundHeight((angle, x, z) =>
        getTrackRoadHeightAt(effectiveTrackId, angle, x, z),
      );

      const yawRates: Record<RaceColor, number> = { w: 0, b: 0 };
      for (const color of ["w", "b"] as const) {
        const car = cars[color];
        const mesh = carMeshes[color];
        const carY = color === "w" ? carYW : carYB;
        const carPitch = color === "w" ? carPitchW : carPitchB;
        const carRoll = color === "w" ? carRollW : carRollB;
        const previousHeading = mesh.rotation.y;
        const yawRate =
          angleDelta(previousHeading, car.heading) / Math.max(dt, 1e-4);
        yawRates[color] = yawRate;
        mesh.position.set(car.x, carY + 0.08, car.z);
        mesh.rotation.y = car.heading;
        mesh.rotation.x = carPitch;
        mesh.rotation.z = carRoll;
        animateWheels(mesh, car.speed, dt, yawRate);
      }

      const controlNowW = freshRaceControl(controlsRef.current.w, now);
      const controlNowB = freshRaceControl(controlsRef.current.b, now);
      const boostingNowW =
        ((controlNowW.boost === true && cars.w.nitro > 0) ||
          cars.w.speed > RACE_MAX_SPEED * carSpecW.speedMul + 0.4) &&
        !cars.w.finished;
      const boostingNowB =
        ((controlNowB.boost === true && cars.b.nitro > 0) ||
          cars.b.speed > RACE_MAX_SPEED * carSpecB.speedMul + 0.4) &&
        !cars.b.finished;
      const centerW = trackCenter(cars.w.angle, effectiveTrackId);
      const centerB = trackCenter(cars.b.angle, effectiveTrackId);
      const wallLimit = Math.max(1, trackMeta.wallLimit);
      vfx.updateCars(
        [
          {
            id: "w",
            x: cars.w.x,
            y: carYW + 0.08,
            z: cars.w.z,
            heading: cars.w.heading,
            pitch: carPitchW,
            roll: carRollW,
            speed: cars.w.speed,
            yawRate: yawRates.w,
            boosting: boostingNowW,
            braking: controlNowW.brake === true,
            lateralRatio: Math.min(
              1,
              Math.hypot(cars.w.x - centerW.x, cars.w.z - centerW.z) / wallLimit,
            ),
          },
          {
            id: "b",
            x: cars.b.x,
            y: carYB + 0.08,
            z: cars.b.z,
            heading: cars.b.heading,
            pitch: carPitchB,
            roll: carRollB,
            speed: cars.b.speed,
            yawRate: yawRates.b,
            boosting: boostingNowB,
            braking: controlNowB.brake === true,
            lateralRatio: Math.min(
              1,
              Math.hypot(cars.b.x - centerB.x, cars.b.z - centerB.z) / wallLimit,
            ),
          },
        ],
        dt,
        now / 1000,
      );
      if (winner && !finishConfettiPlayed) {
        finishConfettiPlayed = true;
        const winCar = cars[winner];
        const winY = winner === "w" ? carYW : carYB;
        vfx.spawnFinishConfetti(winCar.x, winY, winCar.z);
      }
      vfx.update(dt, now / 1000);
      cameraWShake = Math.max(0, cameraWShake - dt * 1.8);
      cameraBShake = Math.max(0, cameraBShake - dt * 1.8);

      if (now - lastMiniAt > 80) {
        lastMiniAt = now;
        const next: MiniCarState[] = [
          {
            id: "w",
            x: cars.w.x,
            z: cars.w.z,
            heading: cars.w.heading,
            color: "#22d3ee",
            label: mode === "split" ? "P1" : "1",
            player: mode === "split" || playerColor === "w",
          },
          {
            id: "b",
            x: cars.b.x,
            z: cars.b.z,
            heading: cars.b.heading,
            color: "#fb7185",
            label: mode === "split" ? "P2" : "2",
            player: mode === "split" || playerColor === "b",
          },
        ];
        const key = next
          .map(
            (car) =>
              `${car.id}:${car.x.toFixed(1)}:${car.z.toFixed(1)}:${car.heading.toFixed(2)}`,
          )
          .join("|");
        if (key !== lastMiniKey) {
          lastMiniKey = key;
          setMiniCars(next);
        }
      }

      const targetColor =
        mode === "split" ? "w" : playerColor;
      const checkCameraObstruction = now - lastCameraObstructionAt > 90;
      if (checkCameraObstruction) lastCameraObstructionAt = now;
      if (splitting) {
        cameraWInit = updateCamera(
          cameraW,
          cars.w,
          cameraWPos,
          cameraWInit,
          cameraDt,
          carYW,
          checkCameraObstruction,
          boostingNowW,
          cameraWShake,
        );
        cameraBInit = updateCamera(
          cameraB,
          cars.b,
          cameraBPos,
          cameraBInit,
          cameraDt,
          carYB,
          checkCameraObstruction,
          boostingNowB,
          cameraBShake,
        );
      } else {
        const car = cars[targetColor];
        const camera = playerColor === "b" ? cameraB : cameraW;
        cameraWInit = updateCamera(
          camera,
          car,
          cameraWPos,
          cameraWInit,
          cameraDt,
          targetColor === "w" ? carYW : carYB,
          checkCameraObstruction,
          targetColor === "w" ? boostingNowW : boostingNowB,
          targetColor === "w" ? cameraWShake : cameraBShake,
        );
      }

      renderer.setScissorTest(false);
      renderer.clear();
      const hideIfNearCamera = (
        camera: THREE.PerspectiveCamera,
        mesh: THREE.Group,
      ): boolean => {
        if (countdownMs > 0) return false;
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

      // Trigger countdown beeps, GO tone, lap chimes, finish fanfare & engine synth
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
      const myLaps = playerColor === "w" ? cars.w.laps : cars.b.laps;
      const otherLaps = playerColor === "w" ? cars.b.laps : cars.w.laps;
      if (effectiveTargetLaps > 1) {
        if (myLaps > lastPlayerLaps && myLaps < effectiveTargetLaps) {
          playRaceLap(myLaps === effectiveTargetLaps - 1);
        } else if (
          mode === "split" &&
          otherLaps > lastRivalLaps &&
          otherLaps < effectiveTargetLaps
        ) {
          playRaceLap(otherLaps === effectiveTargetLaps - 1);
        }
      }
      lastPlayerLaps = myLaps;
      lastRivalLaps = otherLaps;
      if (winner && !finishSoundPlayed) {
        finishSoundPlayed = true;
        playRaceFinish(mode === "split" ? true : winner === playerColor);
        raceMusic.fadeOut();
      }
      const engineSpeed =
        mode === "split"
          ? Math.max(cars.w.speed, cars.b.speed)
          : cars[playerColor].speed;
      const engineBraking =
        mode === "split"
          ? Boolean(controlsRef.current.w.brake || controlsRef.current.b.brake)
          : Boolean(controlsRef.current[playerColor].brake);
      const engineBoosting =
        mode === "split"
          ? boostingNowW || boostingNowB
          : playerColor === "w"
            ? boostingNowW
            : boostingNowB;
      const driftFor = (c: RaceCarState, yaw: number, brk: boolean) => {
        if (c.speed < 12) return 0;
        const cornerSlip =
          Math.abs(yaw) > 0.58 ? Math.min(1, (Math.abs(yaw) - 0.55) / 1.05) : 0;
        const brakeSlip = brk ? Math.min(0.85, c.speed / RACE_MAX_SPEED) : 0;
        return Math.max(cornerSlip, brakeSlip);
      };
      const latW = Math.min(
        1,
        Math.hypot(cars.w.x - centerW.x, cars.w.z - centerW.z) / wallLimit,
      );
      const latB = Math.min(
        1,
        Math.hypot(cars.b.x - centerB.x, cars.b.z - centerB.z) / wallLimit,
      );
      const dirtFor = (c: RaceCarState, lat: number) => {
        if (c.speed < 6) return 0;
        const speedMul = Math.min(1, c.speed / RACE_MAX_SPEED);
        const verge = lat >= 0.66 ? Math.min(1, (lat - 0.66) / 0.34) : 0;
        return Math.min(1, (verge + (vfx.surface.wetSpray ? 0.45 : 0)) * speedMul);
      };
      const engineDrift =
        mode === "split"
          ? Math.max(
              driftFor(cars.w, yawRates.w, controlNowW.brake === true),
              driftFor(cars.b, yawRates.b, controlNowB.brake === true),
            )
          : playerColor === "w"
            ? driftFor(cars.w, yawRates.w, controlNowW.brake === true)
            : driftFor(cars.b, yawRates.b, controlNowB.brake === true);
      const engineDirt =
        mode === "split"
          ? Math.max(dirtFor(cars.w, latW), dirtFor(cars.b, latB))
          : playerColor === "w"
            ? dirtFor(cars.w, latW)
            : dirtFor(cars.b, latB);
      engineAudio.update(
        engineSpeed / RACE_MAX_SPEED,
        engineBraking,
        countdownMs <= 0 && !winner,
        {
          boosting: engineBoosting,
          driftIntensity: engineDrift,
          dirtIntensity: engineDirt,
          wetSurface: vfx.surface.wetSpray,
        },
      );

      const leader =
        cars.w.progress >= cars.b.progress ? ("w" as const) : ("b" as const);
      const showGo = !winner && goAt > 0 && now - goAt < 850;
      const controlW = freshRaceControl(controlsRef.current.w, now);
      const controlB = freshRaceControl(controlsRef.current.b, now);
      const boostingW =
        (controlW.boost === true && cars.w.nitro > 0) ||
        cars.w.speed > RACE_MAX_SPEED + 0.4;
      const boostingB =
        (controlB.boost === true && cars.b.nitro > 0) ||
        cars.b.speed > RACE_MAX_SPEED + 0.4;
      const nextHud: HudState = {
        wLaps: cars.w.laps,
        bLaps: cars.b.laps,
        wProgress: cars.w.progress,
        bProgress: cars.b.progress,
        wSpeed: cars.w.speed,
        bSpeed: cars.b.speed,
        wNitro: cars.w.nitro,
        bNitro: cars.b.nitro,
        wBoosting: boostingW,
        bBoosting: boostingB,
        wDrafting: cars.w.drafting === true,
        bDrafting: cars.b.drafting === true,
        countdownMs,
        winner,
        showGo,
        leader,
      };
      const key = `${nextHud.wLaps}|${nextHud.bLaps}|${Math.round(
        nextHud.wProgress * 100,
      )}|${Math.round(nextHud.bProgress * 100)}|${Math.round(
        nextHud.wSpeed,
      )}|${Math.round(nextHud.bSpeed)}|${Math.ceil(
        nextHud.countdownMs / 100,
      )}|${nextHud.winner}|${nextHud.showGo}|${nextHud.leader}|${Math.round(
        nextHud.wNitro,
      )}|${Math.round(nextHud.bNitro)}|${nextHud.wBoosting}|${nextHud.bBoosting}|${nextHud.wDrafting}|${nextHud.bDrafting}`;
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
        getNitroPickups: () => {
          const at = performance.now();
          return nitroField.pickups.map((pickup) => ({
            ...pickup,
            active: pickup.respawnAt <= at,
          }));
        },
        getRoadHeight: (angle: number) =>
          getTrackRoadHeightAt(effectiveTrackId, angle),
        setCar: (
          color: RaceColor,
          next: Partial<RaceCarState>,
        ) => {
          Object.assign(cars[color], next);
        },
        forceWinner: (color: RaceColor) => {
          cars[color].finished = true;
          cars[color].finishAt = performance.now();
          cars[color].laps = effectiveTargetLaps;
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
    const unsubscribeResolution = subscribeResolutionPreset((nextPreset) => {
      const nextQuality = getRenderQuality(1.5, nextPreset);
      quality = nextQuality;
      renderer.setPixelRatio(nextQuality.pixelRatio);
      renderer.setSize(viewport.w, viewport.h);
      if (renderer.shadowMap.enabled !== nextQuality.shadows) {
        renderer.shadowMap.enabled = nextQuality.shadows;
        renderer.shadowMap.needsUpdate = true;
      }
    });

    return () => {
      disposed = true;
      unsubscribeResolution();
      cancelGlbW();
      cancelGlbB();
      engineAudio.dispose();
      raceMusic.dispose();
      if (typeof window !== "undefined") {
        delete (window as unknown as { __raceDebug?: unknown }).__raceDebug;
      }
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      renderer.domElement.remove();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      vfx.dispose();
      world.disposeTextures();
      world.dispose();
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
    // Rebuild on a new race or when switching sides/modes/maps/environments/cars.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode,
    role,
    playerColor,
    raceKey,
    effectiveTrackId,
    effectiveEnvId,
    effectiveCarW,
    effectiveCarB,
    effectiveTargetLaps,
  ]);

  const leftLabel =
    mode === "split" ? "P1" : playerColor === "w" ? "You" : opponentName;
  const rightLabel =
    mode === "split" ? "P2" : playerColor === "w" ? opponentName : "You";
  const leftScore = hud.wLaps;
  const rightScore = hud.bLaps;
  const sprint = Boolean(trackMeta.sprint);
  const singleSprint = sprint && effectiveTargetLaps <= 1;
  const leftScoreLabel = singleSprint
    ? `${Math.round(hud.wProgress * 100)}%`
    : `${Math.min(leftScore + 1, effectiveTargetLaps)}/${effectiveTargetLaps}`;
  const rightScoreLabel = singleSprint
    ? `${Math.round(hud.bProgress * 100)}%`
    : `${Math.min(rightScore + 1, effectiveTargetLaps)}/${effectiveTargetLaps}`;
  const result =
    hud.winner === null
      ? null
      : hud.winner === playerColor
        ? "win"
        : "loss";
  const countdownSeconds = Math.ceil(hud.countdownMs / 1000);

  return (
    <div
      className="relative h-screen w-screen touch-none overflow-hidden text-white"
      style={{ backgroundColor: envTheme.skyTopCss }}
    >
      <div ref={containerRef} className="absolute inset-0" />

      {mode === "split" ? (
        <>
          <NitroSpeedOverlay
            active={hud.wBoosting && !hud.winner}
            accent="#22d3ee"
            className="absolute inset-y-0 left-0 z-10 w-1/2"
          />
          <NitroSpeedOverlay
            active={hud.bBoosting && !hud.winner}
            accent="#fb7185"
            className="absolute inset-y-0 right-0 z-10 w-1/2"
          />
        </>
      ) : (
        <NitroSpeedOverlay
          active={
            (playerColor === "w" ? hud.wBoosting : hud.bBoosting) &&
            !hud.winner
          }
          className="absolute inset-0 z-10"
        />
      )}

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>
          ← All Games
        </Button>
        <Badge variant="accent" className="font-mono text-[10px]">
          {trackMeta.name} · {trackMeta.sprint ? "Sprint" : envTheme.name}
        </Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
        <SoundToggleButton />
        {online && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {online.roomCode ?? "Room"} · {online.connected ? "connected" : "waiting"}
          </Badge>
        )}
        {phone && !mobileMode && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setQrVisibleOverride((current) =>
                current === null ? phone.connected : !current,
              )
            }
            className="font-mono text-[10px]"
          >
            📱 {phone.connected ? "Phone connected" : "Phone QR"}
          </Button>
        )}
      </div>

      <RaceTelemetryBadge
        fps={fps}
        pingMs={online?.pingMs ?? null}
        online={Boolean(online)}
        resolution={resolution}
        className="absolute right-4 top-4 z-20"
      />

      {(() => {
        const showPhoneQr =
          !mobileMode &&
          Boolean(phone?.qr) &&
          (qrVisibleOverride !== null ? qrVisibleOverride : !phone?.connected);
        return (
          <>
            {showPhoneQr && phone?.qr && (
              <div className="absolute bottom-5 left-4 z-20 rounded-xl border border-amber-300/35 bg-black/80 p-2.5 text-center shadow-2xl backdrop-blur-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={phone.qr}
                  alt="QR code for your phone steering wheel"
                  className="h-32 w-32 rounded-lg bg-white p-1"
                />
                <div className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-amber-200">
                  Scan for your wheel
                </div>
                <div className="font-mono text-[10px] text-white/60">
                  {phone.roomCode ?? "—"}
                </div>
              </div>
            )}

            <RaceMiniMap
              trackId={effectiveTrackId}
              cars={miniCars}
              className={`absolute right-4 z-20 ${mobileMode ? "bottom-44 w-24 sm:w-32" : "bottom-44 w-32 sm:w-36"}`}
            />

            <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(88vw,42rem)] -translate-x-1/2">
              <div className="mx-auto w-fit rounded-xl border border-cyan-400/20 bg-black/60 px-3 py-1.5 text-center backdrop-blur-md sm:px-5 sm:py-2">
                <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-zinc-400 sm:text-[10px]">
                  {singleSprint
                    ? "Point-to-point sprint"
                    : mode === "split"
                      ? `Split screen · ${effectiveTargetLaps} ${effectiveTargetLaps === 1 ? "lap" : "laps"}`
                      : `First to ${effectiveTargetLaps} ${effectiveTargetLaps === 1 ? "lap" : "laps"}`}
                </div>
                <div className="mt-0.5 flex items-center justify-center gap-3 text-sm font-bold sm:mt-1 sm:gap-4 sm:text-lg">
                  <span className="flex items-baseline gap-1.5 text-cyan-300">
                    <span>
                      {leftLabel} {leftScoreLabel}
                    </span>
                    <span className="hidden font-mono text-[10px] font-medium text-cyan-200/70 sm:inline">
                      {carSpecW.name}
                    </span>
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className="flex items-baseline gap-1.5 text-rose-300">
                    <span>
                      {rightLabel} {rightScoreLabel}
                    </span>
                    <span className="hidden font-mono text-[10px] font-medium text-rose-200/70 sm:inline">
                      {carSpecB.name}
                    </span>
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
              <div
                className={`pointer-events-none absolute right-4 z-20 rounded-lg border border-cyan-400/25 bg-black/50 px-3 py-2 font-mono text-[11px] text-cyan-200 backdrop-blur-sm ${
                  mobileMode ? "bottom-36" : "bottom-5"
                }`}
              >
                {Math.round((playerColor === "w" ? hud.wSpeed : hud.bSpeed) * 3.6)} km/h
                {(playerColor === "w" ? hud.wDrafting : hud.bDrafting) && (
                  <span className="ml-2 text-amber-300">DRAFT</span>
                )}
              </div>
            )}

            {mode === "split" ? (
              <div className="pointer-events-none absolute bottom-16 left-1/2 z-20 flex w-[min(90vw,34rem)] -translate-x-1/2 gap-2">
                <NitroHud
                  nitro={hud.wNitro}
                  boosting={hud.wBoosting}
                  label="P1 Nitro"
                  accent="#22d3ee"
                  className="min-w-0 flex-1"
                />
                <NitroHud
                  nitro={hud.bNitro}
                  boosting={hud.bBoosting}
                  label="P2 Nitro"
                  accent="#fb7185"
                  className="min-w-0 flex-1"
                />
              </div>
            ) : (
              <NitroHud
                nitro={playerColor === "w" ? hud.wNitro : hud.bNitro}
                boosting={
                  playerColor === "w" ? hud.wBoosting : hud.bBoosting
                }
                label="Nitro"
                className={`absolute left-1/2 z-20 w-[min(82vw,22rem)] -translate-x-1/2 ${
                  mobileMode ? "bottom-36" : "bottom-16"
                }`}
              />
            )}

            {mode !== "split" && !showPhoneQr && !mobileMode && (
              <div className="pointer-events-none absolute bottom-5 left-4 z-20 max-w-[min(82vw,26rem)] rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-[11px] leading-relaxed text-white/55 backdrop-blur-sm">
                W / ↑ accelerate · S / ↓ brake · A D / ← → steer · Shift /
                Space nitro
              </div>
            )}

            {mobileMode && (
              <MobileGyroControls
                initialGyroActive={Boolean(mobile?.gyroGranted)}
                disabled={Boolean(hud.winner)}
                onControl={(control) => {
                  if (mobile?.onControl) {
                    mobile.onControl(control);
                  } else {
                    controlsRef.current[playerColor] = control;
                  }
                }}
              />
            )}
          </>
        );
      })()}

      {hud.countdownMs > RACE_COUNTDOWN_MS && !hud.winner && (
        <div className="pointer-events-none absolute inset-x-0 bottom-28 z-30 flex justify-center">
          <div className="rounded-full border border-cyan-300/25 bg-black/60 px-5 py-2 text-center backdrop-blur-md">
            <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-200/90">
              Starting grid · {trackMeta.name}
            </div>
          </div>
        </div>
      )}

      {hud.countdownMs > 0 && hud.countdownMs <= RACE_COUNTDOWN_MS && !hud.winner && (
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
                  : trackMeta.sprint
                    ? "Better luck next run."
                    : "Better luck next lap."}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
