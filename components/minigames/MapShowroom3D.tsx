"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Button } from "@/components/ui/button";
import { playUiBack, playUiClick, playUiConfirm } from "@/lib/audio";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import { RACE_TRACK_LIST, type RaceTrackId } from "@/lib/racing";
import {
  IMPORTED_RACE_TRACKS,
  type ImportedRaceTrackId,
} from "@/lib/racingImportedTracks";
import { loadTrackMap } from "@/lib/racingMapGlb";

type MapShowroom3DProps = {
  trackId: RaceTrackId;
  onTrackChange: (next: RaceTrackId) => void;
  onContinue: () => void;
  onCancel: () => void;
};

const MAP_SPACING = 18;
const DISPLAY_SPAN = 15;
const SWIPE_THRESHOLD_PX = 52;

const MAP_TRACKS = RACE_TRACK_LIST.filter((track) => Boolean(track.mapUrl));

const MAP_ACCENTS: Record<string, number> = {
  "nfs-cornerstone": 0xf59e0b,
  "nfs-chicago": 0x38bdf8,
  "nfs-london": 0x94a3b8,
};

function wrappedDelta(index: number, focus: number, total: number): number {
  let d = index - focus;
  while (d > total / 2) d -= total;
  while (d < -total / 2) d += total;
  return d;
}

function indexForTrack(trackId: RaceTrackId): number {
  const idx = MAP_TRACKS.findIndex((track) => track.id === trackId);
  return idx >= 0 ? idx : 0;
}

function createRouteRibbon(
  points: readonly { x: number; z: number }[],
  width: number,
  y: number,
  color: number,
  opacity: number,
): THREE.Mesh | null {
  if (points.length < 2) return null;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length;
    const nz = dx / length;
    const half = width * 0.5;
    positions.push(points[i].x + nx * half, y, points[i].z + nz * half);
    positions.push(points[i].x - nx * half, y, points[i].z - nz * half);
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.renderOrder = 20;
  return mesh;
}

async function prepareMapDisplay(
  trackId: ImportedRaceTrackId,
): Promise<THREE.Group | null> {
  const spec = IMPORTED_RACE_TRACKS[trackId];
  if (!spec) return null;
  const raw = await loadTrackMap(
    spec.mapUrl,
    {
      scale: spec.mapScale,
      offsetX: spec.mapOffsetX,
      offsetZ: spec.mapOffsetZ,
    },
    trackId,
  );
  if (!raw) return null;

  raw.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(raw);
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 1);
  const scale = DISPLAY_SPAN / span;
  raw.scale.setScalar(scale);
  raw.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(raw);
  const center = scaledBox.getCenter(new THREE.Vector3());
  raw.position.set(-center.x, -scaledBox.min.y + 0.02, -center.z);

  const accent = MAP_ACCENTS[trackId] ?? 0x22d3ee;
  const y = -scaledBox.min.y + 0.28;
  const route = spec.route.map(([x, z]) => ({
    x: x * scale - center.x,
    z: z * scale - center.z,
  }));

  const group = new THREE.Group();
  group.add(raw);

  const glow = createRouteRibbon(route, 0.38, y - 0.01, accent, 0.2);
  if (glow) group.add(glow);
  const line = createRouteRibbon(route, 0.14, y, accent, 0.95);
  if (line) group.add(line);

  const start = route[0];
  const finish = route[route.length - 1];
  if (start && finish) {
    const startMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 16, 10),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, depthTest: false }),
    );
    startMarker.renderOrder = 21;
    startMarker.position.set(start.x, y + 0.03, start.z);
    group.add(startMarker);

    const finishMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 16, 10),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false }),
    );
    finishMarker.renderOrder = 21;
    finishMarker.position.set(finish.x, y + 0.03, finish.z);
    group.add(finishMarker);
  }

  return group;
}

export default function MapShowroom3D({
  trackId,
  onTrackChange,
  onContinue,
  onCancel,
}: MapShowroom3DProps) {
  const activeIndex = indexForTrack(trackId);
  const activeTrack = MAP_TRACKS[activeIndex] ?? MAP_TRACKS[0];

  const [loadedMap, setLoadedMap] = useState<Record<string, boolean>>({});
  const [errorMap, setErrorMap] = useState<Record<string, boolean>>({});
  const [isDragging, setIsDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const targetIndexRef = useRef(activeIndex);
  const dragOffsetMapsRef = useRef(0);
  const pointerRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    lastX: number;
    startTime: number;
  } | null>(null);
  const wheelCooldownRef = useRef(0);

  useEffect(() => {
    targetIndexRef.current = activeIndex;
  }, [activeIndex]);

  const selectIndex = useCallback(
    (nextIndex: number) => {
      const wrapped =
        ((nextIndex % MAP_TRACKS.length) + MAP_TRACKS.length) %
        MAP_TRACKS.length;
      const nextTrack = MAP_TRACKS[wrapped];
      if (!nextTrack) return;
      playUiClick();
      onTrackChange(nextTrack.id);
    },
    [onTrackChange],
  );

  const stepMap = useCallback(
    (delta: number) => {
      selectIndex(activeIndex + delta);
    },
    [activeIndex, selectIndex],
  );

  const confirm = useCallback(() => {
    playUiConfirm();
    if (activeTrack && activeTrack.id !== trackId) {
      onTrackChange(activeTrack.id);
    }
    onContinue();
  }, [activeTrack, onContinue, onTrackChange, trackId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        stepMap(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepMap(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        confirm();
      } else if (event.key === "Escape") {
        event.preventDefault();
        playUiBack();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirm, onCancel, stepMap]);

  useEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.35);
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070f);
    scene.fog = new THREE.Fog(0x05070f, 30, 72);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 200);
    camera.position.set(0, 17, 25);
    camera.lookAt(0, 1.8, 0);

    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x090d16, 0.78));

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(9, 18, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.1);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    const accentLight = new THREE.PointLight(0x22d3ee, 80, 42, 2);
    accentLight.position.set(0, 12, 3);
    scene.add(accentLight);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(55, 72),
      new THREE.MeshStandardMaterial({
        color: 0x070b13,
        roughness: 0.82,
        metalness: 0.2,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.38;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(100, 50, 0x1e293b, 0x0b1220);
    grid.position.y = -0.34;
    scene.add(grid);

    const pivots: THREE.Group[] = MAP_TRACKS.map((track) => {
      const pivot = new THREE.Group();
      const accent = MAP_ACCENTS[track.id] ?? 0x22d3ee;

      const podium = new THREE.Mesh(
        new THREE.CylinderGeometry(7.7, 8.0, 0.18, 64),
        new THREE.MeshStandardMaterial({
          color: 0x0c1320,
          roughness: 0.42,
          metalness: 0.62,
        }),
      );
      podium.position.y = -0.12;
      podium.receiveShadow = true;
      pivot.add(podium);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(7.58, 7.74, 72),
        new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.015;
      pivot.add(ring);

      scene.add(pivot);
      return pivot;
    });

    let disposed = false;

    for (const track of MAP_TRACKS) {
      const index = MAP_TRACKS.findIndex((entry) => entry.id === track.id);
      prepareMapDisplay(track.id as ImportedRaceTrackId)
        .then((display) => {
          if (disposed || !display) return;
          pivots[index]?.add(display);
          setLoadedMap((prev) =>
            prev[track.id] ? prev : { ...prev, [track.id]: true },
          );
        })
        .catch(() => {
          if (disposed) return;
          setErrorMap((prev) => ({ ...prev, [track.id]: true }));
        });
    }

    let smoothFocus = targetIndexRef.current;
    let spinAngle = 0.42;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let raf = 0;

    function animate() {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const total = MAP_TRACKS.length;
      const desiredFocus = targetIndexRef.current + dragOffsetMapsRef.current;
      const shortestStep = wrappedDelta(desiredFocus, smoothFocus, total);
      const lerpFactor = 1 - Math.exp(-10 * dt);
      smoothFocus = (smoothFocus + shortestStep * lerpFactor + total) % total;
      spinAngle = (spinAngle + dt * 0.24) % (Math.PI * 2);

      const focusAccent =
        MAP_ACCENTS[MAP_TRACKS[targetIndexRef.current]?.id ?? ""] ?? 0x22d3ee;
      accentLight.color.setHex(focusAccent);

      for (let i = 0; i < total; i += 1) {
        const pivot = pivots[i];
        const offset = wrappedDelta(i, smoothFocus, total);
        const absOffset = Math.abs(offset);

        pivot.position.x = offset * MAP_SPACING;
        pivot.position.z = -Math.min(absOffset, 1.5) * 1.4;
        pivot.visible = absOffset < 1.65;

        const scale = THREE.MathUtils.lerp(
          1.0,
          0.72,
          Math.min(1, absOffset),
        );
        pivot.scale.setScalar(scale);
        pivot.rotation.y =
          absOffset < 0.45 ? spinAngle : 0.16 * Math.sign(offset);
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
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.remove();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      // Map geometries and materials are shared with the racing cache, so only
      // drop this scene graph instead of disposing those shared resources.
      scene.clear();
    };
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      startTime: performance.now(),
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerRef.current;
    if (!state || !state.active || state.pointerId !== event.pointerId) return;
    state.lastX = event.clientX;
    const dx = event.clientX - state.startX;
    const width = Math.max(360, stageRef.current?.clientWidth ?? 900);
    dragOffsetMapsRef.current = THREE.MathUtils.clamp(
      -dx / (width * 0.42),
      -0.85,
      0.85,
    );
  };

  const finishPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerRef.current;
    if (!state || !state.active || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const elapsed = Math.max(1, performance.now() - state.startTime);
    const velocity = dx / elapsed;

    pointerRef.current = null;
    dragOffsetMapsRef.current = 0;
    setIsDragging(false);

    if (dx <= -SWIPE_THRESHOLD_PX || velocity < -0.45) {
      stepMap(1);
    } else if (dx >= SWIPE_THRESHOLD_PX || velocity > 0.45) {
      stepMap(-1);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const primary =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    if (Math.abs(primary) < 28) return;
    const now = performance.now();
    if (now - wheelCooldownRef.current < 340) return;
    wheelCooldownRef.current = now;
    stepMap(primary > 0 ? 1 : -1);
  };

  const isCurrentLoaded = Boolean(activeTrack && loadedMap[activeTrack.id]);
  const isCurrentError = Boolean(activeTrack && errorMap[activeTrack.id]);
  const accentCss = activeTrack
    ? `#${(MAP_ACCENTS[activeTrack.id] ?? 0x22d3ee)
        .toString(16)
        .padStart(6, "0")}`
    : "#22d3ee";
  const distance = activeTrack
    ? (activeTrack.raceLength ?? activeTrack.totalLength)
    : 0;

  return (
    <div className="fixed inset-0 z-[200] h-screen w-screen select-none overflow-hidden bg-[#05070f] text-white">
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        onWheel={handleWheel}
        className={`absolute inset-0 touch-pan-y ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        aria-label="3D NFS map gallery — swipe left or right to choose a map"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#05070f]/95 via-[#05070f]/45 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#05070f] via-[#05070f]/85 to-transparent" />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <div className="pointer-events-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              playUiBack();
              onCancel();
            }}
            className="border-white/15 bg-black/40 text-white/80 backdrop-blur-md hover:bg-white/10 hover:text-white"
          >
            ← Back to setup
          </Button>
        </div>
        <div className="pointer-events-none rounded-full border border-white/12 bg-black/50 px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-white/65 backdrop-blur-md">
          3D NFS map gallery
        </div>
        <div className="font-mono text-xs tracking-[0.22em] text-white/45">
          {String(activeIndex + 1).padStart(2, "0")} /{" "}
          {String(MAP_TRACKS.length).padStart(2, "0")}
        </div>
      </header>

      {!isCurrentLoaded && !isCurrentError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-full border border-white/12 bg-black/70 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-white/70 backdrop-blur-md">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-cyan-300/80" />
            Loading 3D map…
          </div>
        </div>
      )}

      {isCurrentError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="rounded-xl border border-rose-400/30 bg-black/75 px-4 py-2 font-mono text-xs text-rose-200">
            Could not load {activeTrack?.name ?? "this map"}
          </div>
        </div>
      )}

      <button
        type="button"
        aria-label="Previous map"
        onClick={() => stepMap(-1)}
        className="absolute left-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/12 bg-black/45 text-2xl text-white/70 backdrop-blur-md transition hover:scale-105 hover:border-white/30 hover:bg-white/10 hover:text-white sm:left-8"
      >
        ‹
      </button>
      <button
        type="button"
        aria-label="Next map"
        onClick={() => stepMap(1)}
        className="absolute right-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/12 bg-black/45 text-2xl text-white/70 backdrop-blur-md transition hover:scale-105 hover:border-white/30 hover:bg-white/10 hover:text-white sm:right-8"
      >
        ›
      </button>

      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-6 pb-7 sm:px-10 sm:pb-9">
        <div className="mx-auto flex max-w-5xl flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-lg">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: accentCss }}
              />
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.28em] text-white/55">
                NFS Sprint · {activeTrack?.difficulty ?? "Technical"}
              </span>
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-5xl">
              {activeTrack?.name ?? "NFS Map"}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55 sm:text-sm">
              {activeTrack?.tagline ?? "Point-to-point sprint"}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
              <span className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1">
                {distance >= 1000
                  ? `${(distance / 1000).toFixed(1)} km`
                  : `${Math.round(distance)} m`}
              </span>
              <span className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1">
                One run
              </span>
              <span className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1">
                Swipe to browse
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex flex-col items-start gap-3 sm:items-end">
            <div className="flex items-center gap-2">
              {MAP_TRACKS.map((track, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    key={track.id}
                    type="button"
                    aria-label={`Choose ${track.name}`}
                    aria-pressed={isActive}
                    onClick={() => selectIndex(index)}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      isActive
                        ? "w-7 bg-white"
                        : "w-2 bg-white/25 hover:bg-white/50"
                    }`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={confirm}
              className="flex items-center gap-3 rounded-full bg-white px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-[#06080f] shadow-[0_12px_36px_rgba(0,0,0,0.5)] transition hover:scale-[1.03] active:scale-[0.99]"
            >
              Race this map
              <span aria-hidden="true">→</span>
            </button>

            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/35">
              Swipe, drag, or press ← →
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
