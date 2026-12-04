import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RACE_TRACKS, trackCenter, type RaceTrackId } from "./racing";

const rawMapCache = new Map<string, Promise<THREE.Group>>();
const fittedMapCache = new Map<string, Promise<THREE.Group>>();
const trackMapCache = new Map<string, Promise<THREE.Group>>();
let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) sharedLoader = new GLTFLoader();
  return sharedLoader;
}

function loadRawMap(url: string): Promise<THREE.Group> {
  const existing = rawMapCache.get(url);
  if (existing) return existing;
  const promise = new Promise<THREE.Group>((resolve, reject) => {
    getLoader().load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (error) => {
        rawMapCache.delete(url);
        reject(error);
      },
    );
  });
  rawMapCache.set(url, promise);
  return promise;
}

type MapFitOptions = {
  trackId?: RaceTrackId;
  trackExtent: number;
  mapScale?: number;
  rotation?: number;
  yOffset?: number;
};

const trackSamplesCache = new Map<RaceTrackId, { x: number; z: number }[]>();

function trackSamples(trackId: RaceTrackId): { x: number; z: number }[] {
  const cached = trackSamplesCache.get(trackId);
  if (cached) return cached;
  const samples: { x: number; z: number }[] = [];
  const count = 512;
  for (let i = 0; i < count; i += 1) {
    const center = trackCenter((i / count) * Math.PI * 2, trackId);
    samples.push({ x: center.x, z: center.z });
  }
  trackSamplesCache.set(trackId, samples);
  return samples;
}

function trackDistanceSq(trackId: RaceTrackId, x: number, z: number): number {
  let best = Infinity;
  for (const sample of trackSamples(trackId)) {
    const dx = sample.x - x;
    const dz = sample.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Imported NFS maps have their own roads and grandstands. Our generated
 * circuit is the physics surface, so clear tall scenery that would otherwise
 * poke through the tarmac while keeping the rest as a trackside city.
 */
function clearBuildingsAlongTrack(root: THREE.Group, trackId: RaceTrackId) {
  const track = RACE_TRACKS[trackId];
  const corridor = track.halfWidth + 18;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox) return;
    box.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
    if (box.max.y < 0.6) return;
    const centerX = (box.min.x + box.max.x) * 0.5;
    const centerZ = (box.min.z + box.max.z) * 0.5;
    const reach =
      corridor + Math.min(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5;
    if (trackDistanceSq(trackId, centerX, centerZ) <= reach * reach) {
      object.visible = false;
    }
  });
}

/**
 * City maps are authored as hundreds of props. The six-player arena renders
 * six camera views of the same scene, so collapse the static map into one mesh
 * per material/attribute layout to keep draw calls low.
 */
export function mergeMapMeshes(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    { material: THREE.Material; geometries: THREE.BufferGeometry[] }
  >();
  const fallbacks: THREE.Object3D[] = [];

  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.visible) return;
    if (Array.isArray(object.material)) {
      fallbacks.push(object);
      return;
    }
    const geometry = object.geometry;
    if (!geometry.getAttribute("position")) return;
    const signature = [
      object.material.uuid,
      geometry.index ? "indexed" : "plain",
      ...Object.keys(geometry.attributes).sort(),
    ].join("|");
    const bucket = buckets.get(signature);
    const baked = geometry.clone();
    baked.applyMatrix4(object.matrixWorld);
    if (bucket) {
      bucket.geometries.push(baked);
    } else {
      buckets.set(signature, {
        material: object.material,
        geometries: [baked],
      });
    }
  });

  const mergedRoot = new THREE.Group();
  mergedRoot.userData = { ...root.userData };
  for (const { material, geometries } of buckets.values()) {
    const merged =
      geometries.length === 1
        ? geometries[0]
        : mergeGeometries(geometries, false);
    if (merged) {
      if (!merged.boundingSphere) merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mergedRoot.add(mesh);
      if (geometries.length > 1) {
        for (const geometry of geometries) geometry.dispose();
      }
    } else {
      for (const geometry of geometries) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mergedRoot.add(mesh);
      }
    }
  }

  // Preserve uncommon multi-material meshes with their baked world transform.
  for (const object of fallbacks) {
    object.matrix.copy(object.matrixWorld);
    object.matrixAutoUpdate = false;
    mergedRoot.add(object);
  }

  return mergedRoot;
}

function buildFittedMap(
  raw: THREE.Group,
  options: MapFitOptions,
): THREE.Group {
  const {
    trackId,
    trackExtent,
    mapScale = 3.2,
    rotation = 0,
    yOffset = -0.45,
  } = options;

  const model = raw.clone(true);
  const inner = new THREE.Group();
  inner.add(model);
  inner.rotation.y = rotation;
  inner.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 1);
  const targetSpan = Math.max(240, trackExtent * mapScale);
  const scale = targetSpan / span;
  inner.scale.setScalar(scale);
  inner.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(inner);
  const center = scaledBox.getCenter(new THREE.Vector3());
  inner.position.set(-center.x, yOffset - scaledBox.min.y, -center.z);

  const root = new THREE.Group();
  root.add(inner);
  root.userData.isRaceMap = true;

  if (trackId) clearBuildingsAlongTrack(root, trackId);

  root.updateMatrixWorld(true);
  return mergeMapMeshes(root);
}

/**
 * Loads a large NFS city/track GLB and fits it around the procedural circuit.
 * The map is scenery, not the physics surface: it is centred on the circuit,
 * scaled to `trackExtent * mapScale`, and its lowest point is placed just below
 * the tarmac so the generated track remains on top.
 *
 * Fitted maps are cached per track/transform and cloned, so the expensive fit
 * pass only happens once even when switching between games.
 */
export function loadFittedRaceMap(
  url: string,
  options: MapFitOptions,
): Promise<THREE.Group> | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  const {
    trackId,
    trackExtent,
    mapScale = 3.2,
    rotation = 0,
    yOffset = -0.45,
  } = options;
  const key = [
    url,
    trackId ?? "none",
    Math.round(trackExtent),
    mapScale,
    rotation,
    yOffset,
  ].join("|");

  const cached = fittedMapCache.get(key);
  if (cached) return cached.then((template) => template.clone(true));

  const promise = loadRawMap(url).then((raw) =>
    buildFittedMap(raw, {
      trackId,
      trackExtent,
      mapScale,
      rotation,
      yOffset,
    }),
  );
  fittedMapCache.set(key, promise);
  return promise
    .then((template) => template.clone(true))
    .catch((error) => {
      fittedMapCache.delete(key);
      throw error;
    });
}

/** Warm the map cache while the player is still browsing the garage. */
export function preloadRaceMap(
  url: string,
  options: MapFitOptions,
): void {
  loadFittedRaceMap(url, options)?.catch(() => {
    // Optional scenery: keep the generated circuit if the map cannot load.
  });
}

export type TrackMapTransform = {
  scale: number;
  offsetX: number;
  offsetZ: number;
};

/**
 * Loads an imported NFS map as the actual racing world. Unlike the scenery
 * fit, this uses the exact transform baked into the imported track's physics
 * centerline so the road surface and the car's track projection agree.
 */
export function loadTrackMap(
  url: string,
  transform: TrackMapTransform,
): Promise<THREE.Group> | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  const key = [
    url,
    transform.scale,
    Math.round(transform.offsetX * 100) / 100,
    Math.round(transform.offsetZ * 100) / 100,
  ].join("|");
  const cached = trackMapCache.get(key);
  if (cached) return cached.then((template) => template.clone(true));

  const promise = loadRawMap(url).then((raw) => {
    const model = raw.clone(true);
    const inner = new THREE.Group();
    inner.add(model);
    inner.scale.setScalar(transform.scale);
    inner.position.set(transform.offsetX, 0, transform.offsetZ);
    inner.updateMatrixWorld(true);
    const merged = mergeMapMeshes(inner);
    merged.userData.isRaceMap = true;
    merged.userData.mapUrl = url;
    return merged;
  });
  trackMapCache.set(key, promise);
  return promise
    .then((template) => template.clone(true))
    .catch((error) => {
      trackMapCache.delete(key);
      throw error;
    });
}

export function preloadTrackMap(
  url: string,
  transform: TrackMapTransform,
): void {
  loadTrackMap(url, transform)?.catch(() => {
    // Keep the generated fallback surface if the imported map fails.
  });
}
