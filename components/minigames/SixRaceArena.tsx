"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import NitroHud from "@/components/minigames/NitroHud";
import NitroSpeedOverlay from "@/components/minigames/NitroSpeedOverlay";
import RaceMiniMap from "@/components/minigames/RaceMiniMap";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import { buildRacingWorld } from "@/lib/racingScene3D";
import { resolveRaceCameraObstruction } from "@/lib/racingCamera3D";
import {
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
  playRaceCountdown,
  playRaceFinish,
  playRaceLap,
  playRaceNitroPickup,
} from "@/lib/audio";
import {
  RACE_AI_MAX_SPEED,
  RACE_COUNTDOWN_MS,
  RACE_MAX_SPEED,
  RACE_TRACKS,
  aiRaceControl,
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
} from "@/lib/sixRace";

type SixRaceArenaProps = {
  trackId: RaceTrackId;
  envId: RaceEnvId;
  targetLaps: number;
  carIds: readonly RaceCarId[];
  controlsRef: MutableRefObject<Record<number, RaceControl>>;
  /** True when that seat's phone is connected and ready to drive. */
  remoteSeats: readonly boolean[];
  onExit: () => void;
  onRematch: () => void;
};

type SixHud = {
  countdownMs: number;
  showGo: boolean;
  winner: { seat: number; name: string } | null;
  order: {
    seat: number;
    name: string;
    laps: number;
    progress: number;
    colorHex: string;
  }[];
  cars: {
    seat: number;
    x: number;
    z: number;
    heading: number;
    colorHex: string;
    nitro: number;
    boosting: boolean;
  }[];
};

const EMPTY_HUD: SixHud = {
  countdownMs: RACE_COUNTDOWN_MS,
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
  onExit,
  onRematch,
}: SixRaceArenaProps) {
  const sprint = Boolean(RACE_TRACKS[trackId]?.sprint);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const remoteSeatsRef = useRef(remoteSeats);
  const [hud, setHud] = useState<SixHud>(EMPTY_HUD);
  const hudKeyRef = useRef("");

  useEffect(() => {
    remoteSeatsRef.current = remoteSeats;
  }, [remoteSeats]);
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
    const baseQuality = getRenderQuality(1);
    // Six simultaneous views: keep shadows off and cap at 30 fps to protect
    // the same laptop that cannot afford a dev compile.
    const quality = {
      ...baseQuality,
      pixelRatio: 1,
      frameIntervalMs: Math.max(baseQuality.frameIntervalMs, 1000 / 30),
      shadows: false,
      antialias: false,
    };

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
    renderer.autoClear = false;
    host.appendChild(renderer.domElement);

    const trackMeta = RACE_TRACKS[trackId];
    const cameraFar = Math.max(560, trackMeta.maxExtent * 4.4);
    const cameraAspect = width / 3 / (height / 2);
    const cameras = Array.from(
      { length: SIX_RACE_PLAYER_COUNT },
      () => new THREE.PerspectiveCamera(56, cameraAspect, 0.1, cameraFar),
    );
    const cameraPositions = cameras.map(() => new THREE.Vector3());
    const cameraInit = cameras.map(() => false);
    const cameraDesired = new THREE.Vector3();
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
    const vfx = createRacingVfx({ scene, envId, lowPower: true });
    const entrants = createSixRaceEntrants(trackId, carIds);
    let finishConfettiPlayed = false;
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
    const startAt = performance.now() + RACE_COUNTDOWN_MS;
    let winner: SixRaceEntrant | null = null;
    let goAt = 0;
    const engineAudio = createRaceEngineAudio();
    let lastCountdownTick = 4;
    let goSoundPlayed = false;
    let finishSoundPlayed = false;
    let lastP1Laps = 0;
    let lastHudAt = 0;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let animationFrame = 0;
    let disposed = false;
    const keys = new Set<string>();
    const keyboardEnabled = () => !remoteSeatsRef.current[0];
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
    ): boolean {
      const forwardX = Math.sin(car.heading);
      const forwardZ = Math.cos(car.heading);
      // Match the 1v1 arena: city sprints have low overhead bridges, so the
      // six-player chase camera must stay below the deck as well.
      const chase = (sprint ? 8.2 : 11.6) - (boosting ? 0.7 : 0);
      const height = sprint ? 2.35 : 5.3;
      const lookAhead = sprint ? 6.4 : 7.4;
      const desiredX = car.x - forwardX * chase;
      const desiredY = groundY + height;
      const desiredZ = car.z - forwardZ * chase;
      cameraDesired.set(desiredX, desiredY, desiredZ);
      cameraAnchor.set(car.x, groundY + 1.05, car.z);
      if (checkObstruction) {
        resolveRaceCameraObstruction({
          desired: cameraDesired,
          anchor: cameraAnchor,
          mapRoot: trackMeta.mapUrl ? world.getMapRoot() : null,
          raycaster: cameraRaycaster,
          direction: cameraDirection,
        });
      }
      if (!initialized) {
        position.copy(cameraDesired);
      } else {
        const follow = 1 - Math.exp(-7.5 * dt);
        position.x += (cameraDesired.x - position.x) * follow;
        position.y += (cameraDesired.y - position.y) * follow;
        position.z += (cameraDesired.z - position.z) * follow;
      }
      const targetFov = boosting ? 64 : 56;
      const nextFov = camera.fov + (targetFov - camera.fov) * Math.min(1, dt * 8);
      if (Math.abs(nextFov - camera.fov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(position);
      camera.lookAt(
        car.x + forwardX * lookAhead,
        groundY + 1.15,
        car.z + forwardZ * lookAhead,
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

      const countdownMs = Math.max(0, startAt - now);
      if (countdownMs <= 0 && !winner) {
        if (goAt === 0) goAt = now;

        if (keyboardEnabled()) {
          const hasUp = keys.has("KeyW") || keys.has("ArrowUp");
          const hasDown = keys.has("KeyS") || keys.has("ArrowDown");
          const hasLeft = keys.has("KeyA") || keys.has("ArrowLeft");
          const hasRight = keys.has("KeyD") || keys.has("ArrowRight");
          const current = controls[0] ?? emptyRaceControl(now);
          const desiredSteer = (hasRight ? 1 : 0) - (hasLeft ? 1 : 0);
          const steer =
            desiredSteer === 0
              ? current.steer * 0.62
              : current.steer +
                Math.max(
                  -0.34,
                  Math.min(0.34, desiredSteer - current.steer),
                );
          controls[0] = {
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

        for (const entrant of entrants) {
          const seat = entrant.seat;
          if (seat === 0 && keyboardEnabled()) continue;
          if (remoteSeatsRef.current[seat]) {
            controls[seat] = freshRaceControl(controls[seat], now);
          } else {
            const ai = aiRaceControl(
              entrant.car,
              now,
              RACE_AI_MAX_SPEED,
              trackId,
            );
            controls[seat] = ai;
          }
        }

        let remaining = dt;
        while (remaining > 1e-6) {
          const slice = Math.min(remaining, 1 / 120);
          stepSixRace(entrants, controls, slice, trackId, targetLaps);
          remaining -= slice;
        }
        const pickupsActiveBefore = nitroField.pickups.map(
          (pickup) => pickup.respawnAt <= now,
        );
        const collected = stepRaceNitroPickups(
          nitroField.pickups,
          entrants.map((entrant) => entrant.car),
          now,
        );
        if (collected > 0) {
          playRaceNitroPickup();
          nitroField.pickups.forEach((pickup, idx) => {
            if (pickupsActiveBefore[idx] && pickup.respawnAt > now) {
              vfx.spawnNitroPickupBurst(
                pickup.x,
                getTrackRoadHeightAt(trackId, pickup.angle, pickup.x, pickup.z),
                pickup.z,
              );
            }
          });
        }
        winner = sixRaceWinner(entrants);
        if (winner) goAt = goAt || now;
      }

      nitroField.setActive((pickup) => pickup.respawnAt <= now);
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
        if (snapHeights) {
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
            ctrl?.boost === true &&
            entrant.car.nitro > 0 &&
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
      const cellW = Math.floor(viewportW / 3);
      const cellH = Math.floor(viewportH / 2);
      renderer.setScissorTest(true);
      const checkCameraObstruction = now - lastCameraObstructionAt > 90;
      if (checkCameraObstruction) lastCameraObstructionAt = now;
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
        );
        renderer.setViewport(x, y, cellW, cellH);
        renderer.setScissor(x, y, cellW, cellH);
        renderer.render(scene, camera);
      }
      renderer.setScissorTest(false);

      if (!winner) {
        if (countdownMs > 0) {
          const sec = Math.ceil(countdownMs / 1000);
          if ((sec === 3 || sec === 2 || sec === 1) && sec < lastCountdownTick) {
            lastCountdownTick = sec;
            playRaceCountdown(sec);
          }
        } else if (!goSoundPlayed) {
          goSoundPlayed = true;
          playRaceCountdown("go");
        }
      }
      const p1Laps = entrants[0]?.car.laps ?? 0;
      if (!sprint && p1Laps > lastP1Laps && p1Laps < targetLaps) {
        playRaceLap(p1Laps === targetLaps - 1);
      }
      lastP1Laps = p1Laps;
      if (winner && !finishSoundPlayed) {
        finishSoundPlayed = true;
        playRaceFinish(winner.seat === 0);
      }
      const p1 = vfxCars[0];
      if (p1) {
        const p1SpeedRatio = p1.speed / RACE_MAX_SPEED;
        const p1Drift =
          p1.speed >= 12
            ? Math.max(
                Math.abs(p1.yawRate) > 0.58
                  ? Math.min(1, (Math.abs(p1.yawRate) - 0.55) / 1.05)
                  : 0,
                p1.braking ? Math.min(0.85, p1SpeedRatio) : 0,
              )
            : 0;
        const p1Verge =
          p1.lateralRatio >= 0.66
            ? Math.min(1, (p1.lateralRatio - 0.66) / 0.34)
            : 0;
        const p1Dirt =
          p1.speed >= 6
            ? Math.min(1, (p1Verge + (vfx.surface.wetSpray ? 0.45 : 0)) * Math.min(1, p1SpeedRatio))
            : 0;
        engineAudio.update(p1SpeedRatio, p1.braking, countdownMs <= 0 && !winner, {
          boosting: p1.boosting,
          driftIntensity: p1Drift,
          dirtIntensity: p1Dirt,
          wetSurface: vfx.surface.wetSpray,
        });
      }

      if (now - lastHudAt > 50 || winner) {
        lastHudAt = now;
        const order = sixRaceOrder(entrants).map((entrant) => ({
          seat: entrant.seat,
          name: seatSpecs[entrant.seat].name,
          laps: entrant.car.laps,
          progress: entrant.car.progress,
          colorHex: SIX_RACE_PALETTE[entrant.seat],
        }));
        const carPositions = entrants.map((entrant) => ({
          seat: entrant.seat,
          x: entrant.car.x,
          z: entrant.car.z,
          heading: entrant.car.heading,
          colorHex: SIX_RACE_PALETTE[entrant.seat],
          nitro: entrant.car.nitro,
          boosting:
            controls[entrant.seat]?.boost === true &&
            entrant.car.nitro > 0 &&
            !entrant.car.finished,
        }));
        const next: SixHud = {
          countdownMs,
          showGo: !winner && goAt > 0 && now - goAt < 850,
          winner: winner
            ? { seat: winner.seat, name: seatSpecs[winner.seat].name }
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
                entry.nitro,
              )}:${entry.boosting ? 1 : 0}`,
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

    return () => {
      disposed = true;
      engineAudio.dispose();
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
        if (
          object instanceof THREE.Mesh &&
          !insideGlb(object)
        ) {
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
    // Rebuild on a new race or when the selected track/cars change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, envId, targetLaps, carIds]);

  const winner = hud.winner;

  return (
    <div className="relative h-screen w-screen touch-none overflow-hidden bg-[#04060d] text-white">
      <div ref={containerRef} className="absolute inset-0" />

      {/* Six viewport labels */}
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
                {seat === 0 && !remoteSeats[0] ? "Keyboard" : remoteSeats[seat] ? "Phone" : "AI"}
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

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onExit}>
          ← Racing Modes
        </Button>
        <Badge variant="accent" className="font-mono text-[10px]">
          6-Player · {RACE_TRACKS[trackId].name}
        </Badge>
        <Button variant="outline" size="sm" onClick={onRematch}>
          Rematch
        </Button>
      </div>

      <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2">
        <div className="rounded-xl border border-cyan-400/20 bg-black/60 px-5 py-2 text-center backdrop-blur-md">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
            {sprint ? "Point-to-point sprint" : `First to ${targetLaps} laps`}
          </div>
          <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-xs">
            {hud.order.slice(0, 3).map((entry) => (
              <span key={entry.seat} className="text-white/80">
                P{entry.seat + 1}{" "}
                {sprint
                  ? `${Math.round(entry.progress * 100)}%`
                  : `${entry.laps}/${targetLaps}`}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute right-4 top-20 z-20 w-48 rounded-xl border border-white/10 bg-black/55 p-3 backdrop-blur-md">
        <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-white/40">
          Leaderboard
        </div>
        <div className="mt-2 space-y-1">
          {hud.order.map((entry, index) => (
            <div
              key={entry.seat}
              className="flex items-center justify-between gap-2 font-mono text-[10px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="text-white/35">{index + 1}</span>
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.colorHex }}
                />
                <span className="truncate text-white/70">{entry.name}</span>
              </span>
              <span className="text-white/40">
                {sprint
                  ? `${Math.round(entry.progress * 100)}%`
                  : `${entry.laps}/${targetLaps}`}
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
          player: car.seat === 0,
        }))}
        className="absolute bottom-4 right-4 z-20 w-36 sm:w-40"
      />

      {hud.countdownMs > 0 && (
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
              P{winner.seat + 1} wins
            </h2>
            <p className="mt-1 text-sm text-white/55">{winner.name}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="accent" onClick={onRematch}>
                Rematch
              </Button>
              <Button variant="outline" onClick={onExit}>
                Exit
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-4 left-4 z-20 rounded-lg border border-white/10 bg-black/55 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-white/45 backdrop-blur-md">
        P1: W/S/A/D or arrows · Space/Shift nitro · empty seats race as AI
      </div>
    </div>
  );
}
