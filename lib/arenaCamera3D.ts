import * as THREE from "three";

/**
 * Shared camera helpers for the 3D hand-controlled arenas.
 *
 * Every arena frames its playfield from an aspect-dependent distance so the
 * whole table/board/duel stays visible from ultrawide monitors down to
 * portrait phones. The rig centralises that math (previously copy-pasted with
 * slightly different constants per arena, and missing entirely in Wand Duel,
 * which cropped on portrait screens) and the exponential damping used for
 * follow-camera tracking, so motion is frame-rate independent.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Frame-rate independent exponential smoothing factor for a given lambda. */
export function dampFactor(lambda: number, dt: number): number {
  if (!Number.isFinite(lambda) || !Number.isFinite(dt) || dt <= 0) return 0;
  return 1 - Math.exp(-Math.max(0, lambda) * dt);
}

/** Move `current` toward `target` by an exponential, dt-based fraction. */
export function damp(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  if (!Number.isFinite(current) || !Number.isFinite(target)) return current;
  return current + (target - current) * dampFactor(lambda, dt);
}

/** Stateful smoothed scalar for camera follow / look-at tracking. */
export function createDampedValue(initial: number, lambda: number) {
  let value = initial;
  return {
    get value(): number {
      return value;
    },
    update(target: number, dt: number): number {
      value = damp(value, target, lambda, dt);
      return value;
    },
    snap(next: number): number {
      value = next;
      return value;
    },
  };
}

export type ArenaFramingOptions = {
  /** Aspect the base framing was tuned for (width / height). */
  designAspect?: number;
  minScale?: number;
  maxScale?: number;
};

/**
 * Distance multiplier that keeps a design framing intact as the aspect
 * narrows: scale = designAspect / aspect, clamped. Landscape displays sit at
 * (or near) the minimum; portrait displays pull back up to maxScale.
 */
export function arenaFramingScale(
  aspect: number,
  {
    designAspect = 1.4,
    minScale = 0.96,
    maxScale = 2.0,
  }: ArenaFramingOptions = {},
): number {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : designAspect;
  return clamp(designAspect / Math.max(0.45, safeAspect), minScale, maxScale);
}

export type ArenaCameraRigOptions = {
  fov: number;
  aspect: number;
  /** Where the camera looks. */
  target: readonly [number, number, number];
  /** Camera offset from the target at the design aspect. */
  offset: readonly [number, number, number];
  designAspect?: number;
  minScale?: number;
  maxScale?: number;
  near?: number;
  far?: number;
};

export type ArenaCameraRig = {
  camera: THREE.PerspectiveCamera;
  /** Camera position at the current aspect (before per-frame follow/shake). */
  basePosition: THREE.Vector3;
  target: THREE.Vector3;
  /** Current distance multiplier applied to the design offset. */
  framing: number;
  resize: (width: number, height: number) => void;
  placeCamera: () => void;
};

export function createArenaCameraRig({
  fov,
  aspect,
  target,
  offset,
  designAspect = 1.4,
  minScale = 0.96,
  maxScale = 2.0,
  near = 0.1,
  far = 120,
}: ArenaCameraRigOptions): ArenaCameraRig {
  const camera = new THREE.PerspectiveCamera(
    fov,
    Number.isFinite(aspect) && aspect > 0 ? aspect : designAspect,
    near,
    far,
  );
  const targetVec = new THREE.Vector3(...target);
  const offsetVec = new THREE.Vector3(...offset);
  const designDistance =
    offsetVec.length() > 1e-6 ? offsetVec.length() : 12;
  const direction = offsetVec.normalize();
  const basePosition = new THREE.Vector3();
  let framing = 1;

  const rig: ArenaCameraRig = {
    camera,
    basePosition,
    target: targetVec,
    get framing() {
      return framing;
    },
    resize(width: number, height: number) {
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return;
      }
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      applyFraming(camera.aspect);
      rig.placeCamera();
    },
    placeCamera() {
      camera.position.copy(basePosition);
      camera.lookAt(targetVec);
    },
  };

  function applyFraming(currentAspect: number) {
    framing = arenaFramingScale(currentAspect, {
      designAspect,
      minScale,
      maxScale,
    });
    basePosition
      .copy(direction)
      .multiplyScalar(designDistance * framing)
      .add(targetVec);
  }

  applyFraming(camera.aspect);
  rig.placeCamera();
  return rig;
}
