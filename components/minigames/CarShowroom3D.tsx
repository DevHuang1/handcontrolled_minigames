"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Button } from "@/components/ui/button";
import { playUiBack, playUiClick, playUiConfirm } from "@/lib/audio";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import { loadNormalizedCarGlb, preloadCarGlbs } from "@/lib/racingCarGlb";
import {
  SHOWROOM_CAR_LIST,
  type RaceCarId,
  type RaceCarSpec,
} from "@/lib/racingCars";

type CarShowroom3DProps = {
  carW: RaceCarId;
  carB: RaceCarId;
  onCarWChange: (carId: RaceCarId) => void;
  onCarBChange: (carId: RaceCarId) => void;
  onContinue: () => void;
  onExit: () => void;
  /** Single-slot selection used by the pre-race car picker. */
  pickerMode?: boolean;
  pickerLabel?: string;
  onCancel?: () => void;
};

type SlotKey = "w" | "b";

const CAR_SPACING = 8.4;
const SWIPE_THRESHOLD_PX = 52;
const SHOWROOM_TARGET_LENGTH = 4.35;

function wrappedDelta(index: number, focus: number, total: number): number {
  let d = index - focus;
  while (d > total / 2) d -= total;
  while (d < -total / 2) d += total;
  return d;
}

function indexForCar(carId: RaceCarId, cars: RaceCarSpec[]): number {
  const idx = cars.findIndex((c) => c.id === carId);
  return idx >= 0 ? idx : 0;
}

function StatSegments({
  label,
  value,
  accentHex,
}: {
  label: string;
  value: number;
  accentHex: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
        {label}
      </span>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((step) => (
          <span
            key={step}
            className="h-1.5 w-4 rounded-full transition-colors duration-300"
            style={{
              backgroundColor:
                step <= value ? accentHex : "rgba(255,255,255,0.12)",
            }}
          />
        ))}
      </div>
    </div>
  );
}

export default function CarShowroom3D({
  carW,
  carB,
  onCarWChange,
  onCarBChange,
  onContinue,
  onExit,
  pickerMode = false,
  pickerLabel = "Choose your car",
  onCancel,
}: CarShowroom3DProps) {
  const cars = SHOWROOM_CAR_LIST;
  const [activeSlot, setActiveSlot] = useState<SlotKey>("w");
  const slot: SlotKey = pickerMode ? "w" : activeSlot;
  const selectedCarId = slot === "w" ? carW : carB;
  const activeIndex = indexForCar(selectedCarId, cars);
  const activeCar = cars[activeIndex] ?? cars[0];

  const [loadedMap, setLoadedMap] = useState<Record<string, boolean>>({});
  const [errorMap, setErrorMap] = useState<Record<string, boolean>>({});
  const [isDragging, setIsDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const targetIndexRef = useRef(activeIndex);
  const dragOffsetCarsRef = useRef(0);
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
      const wrapped = ((nextIndex % cars.length) + cars.length) % cars.length;
      const nextCar = cars[wrapped];
      if (!nextCar) return;
      playUiClick();
      if (slot === "w") {
        onCarWChange(nextCar.id);
      } else {
        onCarBChange(nextCar.id);
      }
    },
    [cars, onCarBChange, onCarWChange, slot],
  );

  const stepCar = useCallback(
    (delta: number) => {
      selectIndex(activeIndex + delta);
    },
    [activeIndex, selectIndex],
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        stepCar(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepCar(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        playUiConfirm();
        onContinue();
      } else if (event.key === "Escape") {
        event.preventDefault();
        playUiBack();
        if (pickerMode) onCancel?.();
        else onExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel, onContinue, onExit, pickerMode, stepCar]);

  // 3D Showroom WebGL scene
  useEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.75);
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
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06080f);
    scene.fog = new THREE.Fog(0x06080f, 15, 34);

    // Subtle studio HDR environment so car paint, glass & rims reflect cleanly
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    camera.position.set(0, 2.35, 7.2);
    camera.lookAt(0, 0.85, 0);

    // Studio lights
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x090d16, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4.5, 8.5, 5.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.45);
    rimLight.position.set(-5.5, 4.2, -5.0);
    scene.add(rimLight);

    const accentSpot = new THREE.PointLight(0xf97316, 1.2, 16);
    accentSpot.position.set(0, 3.8, 0.4);
    scene.add(accentSpot);

    // Dark matte studio floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(28, 64),
      new THREE.MeshStandardMaterial({
        color: 0x090c14,
        roughness: 0.78,
        metalness: 0.18,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    scene.add(floor);

    // Minimalist rotating turntable podium
    const podiumGroup = new THREE.Group();
    const podiumDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.75, 2.95, 0.08, 64),
      new THREE.MeshStandardMaterial({
        color: 0x101522,
        roughness: 0.35,
        metalness: 0.65,
      }),
    );
    podiumDisc.position.y = -0.04;
    podiumDisc.receiveShadow = true;
    podiumGroup.add(podiumDisc);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.75,
    });
    const podiumRing = new THREE.Mesh(
      new THREE.RingGeometry(2.74, 2.81, 72),
      ringMat,
    );
    podiumRing.rotation.x = -Math.PI / 2;
    podiumRing.position.y = 0.004;
    podiumGroup.add(podiumRing);

    const outerTickRing = new THREE.Mesh(
      new THREE.RingGeometry(3.15, 3.17, 72),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
      }),
    );
    outerTickRing.rotation.x = -Math.PI / 2;
    outerTickRing.position.y = 0.002;
    podiumGroup.add(outerTickRing);
    scene.add(podiumGroup);

    // Create one pivot group per GLB car
    const carPivots: THREE.Group[] = cars.map(() => {
      const pivot = new THREE.Group();
      scene.add(pivot);
      return pivot;
    });

    let disposed = false;

    // Load all 4 GLB cars (prioritize initial active car first, then preload rest)
    const loadOrder = [
      targetIndexRef.current,
      ...cars.map((_, idx) => idx).filter((idx) => idx !== targetIndexRef.current),
    ];

    preloadCarGlbs(cars);

    for (const idx of loadOrder) {
      const spec = cars[idx];
      if (!spec) continue;
      loadNormalizedCarGlb(spec, SHOWROOM_TARGET_LENGTH)
        .then((model) => {
          if (disposed || !model) return;
          carPivots[idx].add(model);
          setLoadedMap((prev) =>
            prev[spec.id] ? prev : { ...prev, [spec.id]: true },
          );
        })
        .catch(() => {
          if (disposed) return;
          setErrorMap((prev) => ({ ...prev, [spec.id]: true }));
        });
    }

    let smoothFocus = targetIndexRef.current;
    let spinAngle = 0.45;
    let lastFrame = performance.now();
    let lastRenderedAt = 0;
    let raf = 0;
    const targetAccentColor = new THREE.Color(cars[targetIndexRef.current]?.primaryHex ?? 0x22d3ee);
    const currentAccentColor = targetAccentColor.clone();

    function animate() {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
      lastFrame = now;

      const total = cars.length;
      const desiredFocus = targetIndexRef.current + dragOffsetCarsRef.current;
      const shortestStep = wrappedDelta(desiredFocus, smoothFocus, total);
      const lerpFactor = 1 - Math.exp(-11 * dt);
      smoothFocus = (smoothFocus + shortestStep * lerpFactor + total) % total;

      // Smooth spin for the featured 3D car
      spinAngle = (spinAngle + dt * 0.58) % (Math.PI * 2);

      // Update turntable accent color smoothly
      const activeSpec = cars[targetIndexRef.current] ?? cars[0];
      targetAccentColor.setHex(activeSpec.primaryHex);
      currentAccentColor.lerp(targetAccentColor, 1 - Math.exp(-6 * dt));
      ringMat.color.copy(currentAccentColor);
      accentSpot.color.copy(currentAccentColor);

      for (let i = 0; i < total; i += 1) {
        const pivot = carPivots[i];
        const offset = wrappedDelta(i, smoothFocus, total);
        const absOffset = Math.abs(offset);

        pivot.position.x = offset * CAR_SPACING;
        pivot.position.z = -Math.min(absOffset, 1.5) * 2.2;
        pivot.position.y = 0.006;

        const scale = THREE.MathUtils.lerp(
          1.0,
          0.76,
          Math.min(1, absOffset),
        );
        pivot.scale.setScalar(scale);

        // Center car spins smoothly; side cars rest at a crisp 3/4 showcase angle
        if (absOffset < 0.45) {
          pivot.rotation.y = spinAngle;
        } else {
          pivot.rotation.y = 0.52 * Math.sign(offset);
        }
        pivot.visible = absOffset < 1.65;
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
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material)
            ? obj.material
            : [obj.material];
          for (const mat of mats) mat.dispose();
        }
      });
      scene.clear();
    };
  }, [cars]);

  // Pointer swipe handlers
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
    // Dragging left (negative dx) previews the next car (+offset)
    const width = Math.max(320, stageRef.current?.clientWidth ?? 800);
    dragOffsetCarsRef.current = THREE.MathUtils.clamp(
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
    const velocity = dx / elapsed; // px per ms

    pointerRef.current = null;
    dragOffsetCarsRef.current = 0;
    setIsDragging(false);

    if (dx <= -SWIPE_THRESHOLD_PX || velocity < -0.45) {
      stepCar(1);
    } else if (dx >= SWIPE_THRESHOLD_PX || velocity > 0.45) {
      stepCar(-1);
    }
  };

  // Horizontal trackpad / mouse-wheel swipe support
  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const primary =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    if (Math.abs(primary) < 28) return;
    const now = performance.now();
    if (now - wheelCooldownRef.current < 340) return;
    wheelCooldownRef.current = now;
    stepCar(primary > 0 ? 1 : -1);
  };

  const isCurrentLoaded = Boolean(loadedMap[activeCar.id]);
  const isCurrentError = Boolean(errorMap[activeCar.id]);
  const accentCss = activeCar.swatch[0];

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-[#06080f] text-white">
      {/* Interactive 3D swipe stage */}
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
        aria-label="3D Car Showroom — swipe left or right to choose a car"
      />

      {/* Subtle top & bottom gradient scrims for crisp readability */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#06080f]/90 via-[#06080f]/40 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-[#06080f] via-[#06080f]/80 to-transparent" />

      {/* Top minimal bar */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <div className="pointer-events-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              playUiBack();
              if (pickerMode) onCancel?.();
              else onExit();
            }}
            className="border-white/15 bg-black/40 text-white/80 backdrop-blur-md hover:bg-white/10 hover:text-white"
          >
            ← {pickerMode ? "Cancel" : "All Games"}
          </Button>
        </div>

        {pickerMode ? (
          <div className="pointer-events-none rounded-full border border-white/12 bg-black/50 px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-white/65 backdrop-blur-md">
            {pickerLabel}
          </div>
        ) : (
          <div className="pointer-events-auto flex items-center rounded-full border border-white/12 bg-black/50 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                playUiClick();
                setActiveSlot("w");
              }}
              className={`rounded-full px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] transition ${
                activeSlot === "w"
                  ? "bg-white text-[#06080f]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              Your Car
            </button>
            <button
              type="button"
              onClick={() => {
                playUiClick();
                setActiveSlot("b");
              }}
              className={`rounded-full px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] transition ${
                activeSlot === "b"
                  ? "bg-white text-[#06080f]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              Rival / P2
            </button>
          </div>
        )}

        <div className="font-mono text-xs tracking-[0.22em] text-white/45">
          {String(activeIndex + 1).padStart(2, "0")} /{" "}
          {String(cars.length).padStart(2, "0")}
        </div>
      </header>

      {/* Center loading indicator when streaming a large GLB */}
      {!isCurrentLoaded && !isCurrentError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-full border border-white/12 bg-black/65 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-white/70 backdrop-blur-md">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-white/70" />
            Loading 3D car…
          </div>
        </div>
      )}

      {isCurrentError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="rounded-xl border border-rose-400/30 bg-black/75 px-4 py-2 font-mono text-xs text-rose-200">
            Could not load {activeCar.name} 3D model
          </div>
        </div>
      )}

      {/* Left / Right swipe arrows */}
      <button
        type="button"
        aria-label="Previous car"
        onClick={() => stepCar(-1)}
        className="absolute left-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/12 bg-black/45 text-2xl text-white/70 backdrop-blur-md transition hover:scale-105 hover:border-white/30 hover:bg-white/10 hover:text-white sm:left-8"
      >
        ‹
      </button>
      <button
        type="button"
        aria-label="Next car"
        onClick={() => stepCar(1)}
        className="absolute right-4 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/12 bg-black/45 text-2xl text-white/70 backdrop-blur-md transition hover:scale-105 hover:border-white/30 hover:bg-white/10 hover:text-white sm:right-8"
      >
        ›
      </button>

      {/* Bottom minimalist showroom HUD */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-6 pb-7 sm:px-10 sm:pb-9">
        <div className="mx-auto flex max-w-5xl flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          {/* Car title, tagline & compact stats */}
          <div className="max-w-lg">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: accentCss }}
              />
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.28em] text-white/55">
                {activeCar.classLabel}
              </span>
              <span className="rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.16em] text-emerald-200/90">
                Balanced spec
              </span>
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-5xl">
              {activeCar.name}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55 sm:text-sm">
              {activeCar.tagline}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
              <StatSegments
                label="SPD"
                value={activeCar.stats.speed}
                accentHex={accentCss}
              />
              <StatSegments
                label="ACC"
                value={activeCar.stats.accel}
                accentHex={accentCss}
              />
              <StatSegments
                label="GRP"
                value={activeCar.stats.grip}
                accentHex={accentCss}
              />
            </div>
          </div>

          {/* Right action block: dots + single clear primary CTA */}
          <div className="pointer-events-auto flex flex-col items-start gap-3 sm:items-end">
            <div className="flex items-center gap-2">
              {cars.map((car, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    key={car.id}
                    type="button"
                    aria-label={`Choose ${car.name}`}
                    aria-pressed={isActive}
                    onClick={() => selectIndex(index)}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      isActive ? "w-7 bg-white" : "w-2 bg-white/25 hover:bg-white/50"
                    }`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                playUiConfirm();
                onContinue();
              }}
              className="flex items-center gap-3 rounded-full bg-white px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] text-[#06080f] shadow-[0_12px_36px_rgba(0,0,0,0.5)] transition hover:scale-[1.03] active:scale-[0.99]"
            >
              {pickerMode ? "Select this car" : "Drive This Car"}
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
