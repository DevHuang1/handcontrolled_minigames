import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinnedModel } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  RACE_CAR_UNIFORM_LENGTH,
  resolveRaceCar,
  type RaceCarId,
  type RaceCarSpec,
} from "./racingCars";

const gltfCache = new Map<string, Promise<THREE.Group>>();
let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }
  return sharedLoader;
}

function loadRawGlb(url: string): Promise<THREE.Group> {
  const existing = gltfCache.get(url);
  if (existing) return existing;

  const promise = new Promise<THREE.Group>((resolve, reject) => {
    getLoader().load(
      url,
      (gltf) => {
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        gltfCache.delete(url);
        reject(err);
      },
    );
  });

  gltfCache.set(url, promise);
  return promise;
}

/**
 * Clones a cached GLB scene, rotates it to face +Z, scales it to targetLength,
 * centers it on X/Z, and rests its lowest point cleanly at Y = 0.
 */
export async function loadNormalizedCarGlb(
  spec: RaceCarSpec,
  targetLength?: number,
): Promise<THREE.Group | null> {
  if (!spec.modelUrl) return null;
  const raw = await loadRawGlb(spec.modelUrl);
  // These GLBs contain skinned meshes (wheels/body rigs). A plain
  // Object3D.clone keeps the original skeleton, so every car renders at the
  // raw scene's origin. SkeletonUtils clones the bones too.
  const clone = cloneSkinnedModel(raw);

  const inner = new THREE.Group();
  inner.add(clone);
  if (spec.modelYawOffset) {
    inner.rotation.y = spec.modelYawOffset;
  }
  inner.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(inner);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const desiredLength = targetLength ?? spec.targetLength ?? RACE_CAR_UNIFORM_LENGTH;
  const longestHorizontal = Math.max(size.z, size.x, 1e-4);
  const width = Math.min(size.z, size.x);
  const scaleByLength = desiredLength / longestHorizontal;
  const scaleByWidth = width > 1e-4 ? 1.75 / width : scaleByLength;
  const scaleByHeight = size.y > 1e-4 ? 1.85 / size.y : scaleByLength;
  const scale = Math.min(scaleByLength, scaleByWidth, scaleByHeight);

  inner.scale.setScalar(scale);
  inner.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(inner);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  inner.position.set(
    -scaledCenter.x,
    -scaledBox.min.y,
    -scaledCenter.z,
  );

  inner.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (
          mat instanceof THREE.MeshStandardMaterial ||
          mat instanceof THREE.MeshPhysicalMaterial
        ) {
          mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1, 1.15);
          mat.needsUpdate = true;
        }
      }
    }
  });

  const root = new THREE.Group();
  root.add(inner);
  root.userData.isGlbCar = true;
  return root;
}

/** Preloads a list of car GLBs into the in-memory cache. */
export function preloadCarGlbs(cars: RaceCarSpec[]): void {
  for (const car of cars) {
    if (car.modelUrl) {
      loadRawGlb(car.modelUrl).catch(() => {
        // Ignore background preload errors; active view handles retry/fallback.
      });
    }
  }
}

/**
 * Replaces the procedural fallback children of a racing car group with the
 * normalized GLB model once loaded. Returns a cancel function for cleanup.
 */
export function upgradeCarMeshWithGlb(
  carGroup: THREE.Group,
  carId: RaceCarId,
): () => void {
  const spec = resolveRaceCar(carId);
  if (!spec.modelUrl) return () => {};

  let cancelled = false;
  loadNormalizedCarGlb(spec, spec.targetLength ?? RACE_CAR_UNIFORM_LENGTH)
    .then((glbModel) => {
      if (cancelled || !glbModel) return;
      // Hide procedural fallback meshes without disposing shared/untracked refs
      // until scene teardown.
      for (const child of [...carGroup.children]) {
        child.visible = false;
      }
      carGroup.scale.setScalar(1);
      carGroup.userData.wheels = [];
      carGroup.add(glbModel);
    })
    .catch(() => {
      // Keep procedural fallback visible if GLB fails to load.
    });

  return () => {
    cancelled = true;
  };
}
