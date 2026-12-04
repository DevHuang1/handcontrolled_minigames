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

export type TrackRoadHeightProfile = {
  startAngle: number;
  finishAngle: number;
  heights: number[];
};

const ROAD_PROFILE_SAMPLES = 160;
const ROAD_MATERIAL_PATTERN = /road|asphalt|curb/i;
const roadHeightProfiles = new Map<RaceTrackId, TrackRoadHeightProfile>();

function meshMaterialName(mesh: THREE.Mesh): string {
  if (Array.isArray(mesh.material)) {
    return mesh.material.map((material) => material.name).join(" ");
  }
  return mesh.material?.name ?? "";
}

/**
 * Imported street circuits contain real elevation changes: the NFS maps have
 * sunken roads, ramps, and overhead bridges. Cars used to stay at y=0.05, so
 * they rendered underneath the map surface on Cornerstone and inside the
 * Chicago bridge trusses. Bake a height profile along the route once, then use
 * it to keep the car, camera, and pickups on the visible road.
 */
function sampleRoadHeightProfile(
  root: THREE.Object3D,
  trackId: RaceTrackId,
): TrackRoadHeightProfile | null {
  const track = RACE_TRACKS[trackId];
  if (!track?.sprint) return null;
  const startAngle = track.startAngle ?? 0;
  const finishAngle = track.finishAngle ?? Math.PI;
  if (!(finishAngle > startAngle)) return null;

  const meshes: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  if (!meshes.length) return null;

  const hasNamedRoadMaterials = meshes.some((mesh) =>
    ROAD_MATERIAL_PATTERN.test(meshMaterialName(mesh)),
  );
  const raycaster = new THREE.Raycaster();
  raycaster.far = 1000;
  const origin = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const samples: (number | null)[] = [];
  let previous: number | null = null;

  for (let index = 0; index < ROAD_PROFILE_SAMPLES; index += 1) {
    const fraction = index / (ROAD_PROFILE_SAMPLES - 1);
    const angle = startAngle + (finishAngle - startAngle) * fraction;
    const center = trackCenter(angle, trackId);
    origin.set(center.x, 500, center.z);
    raycaster.set(origin, down);
    const hits = raycaster.intersectObjects(meshes, false);
    let height: number | null = null;

    if (hits.length) {
      if (hasNamedRoadMaterials) {
        const roadHits = hits.filter((hit) =>
          ROAD_MATERIAL_PATTERN.test(
            meshMaterialName(hit.object as THREE.Mesh),
          ),
        );
        if (roadHits.length) {
          if (previous === null) {
            height = Math.max(...roadHits.map((hit) => hit.point.y));
          } else {
            // Follow the road layer we were already driving on instead of
            // snapping to a crossing overpass or an unrelated lower street.
            let best = roadHits[0].point.y;
            let bestDistance = Math.abs(best - previous);
            for (const hit of roadHits) {
              const distance = Math.abs(hit.point.y - previous);
              if (distance < bestDistance) {
                best = hit.point.y;
                bestDistance = distance;
              }
            }
            height = best;
          }
        }
      }
      if (height === null) {
        // Chicago and London use generic m3g materials, so the road is the
        // lowest surface and bridges/overpasses sit above it.
        height = hits[hits.length - 1].point.y;
      }
    }

    samples.push(height);
    if (height !== null) previous = height;
  }

  const firstKnown = samples.find((height) => height !== null);
  if (firstKnown === undefined || firstKnown === null) return null;
  let last = firstKnown;
  const heights = samples.map((height) => {
    if (height !== null) last = height;
    return last;
  });
  return { startAngle, finishAngle, heights };
}

function ensureRoadHeightProfile(
  root: THREE.Object3D,
  trackId: RaceTrackId,
): void {
  if (roadHeightProfiles.has(trackId)) return;
  const profile = sampleRoadHeightProfile(root, trackId);
  if (profile) roadHeightProfiles.set(trackId, profile);
}

/** Road surface height at a car's progress angle. Zero until the map loads. */
export function getTrackRoadHeightAt(
  trackId: RaceTrackId,
  angle: number,
): number {
  const profile = roadHeightProfiles.get(trackId);
  if (!profile) return 0;
  const span = profile.finishAngle - profile.startAngle;
  if (!(span > 0)) return 0;
  const fraction = Math.max(
    0,
    Math.min(1, (angle - profile.startAngle) / span),
  );
  const scaled = fraction * (profile.heights.length - 1);
  const index = Math.floor(scaled);
  const next = Math.min(profile.heights.length - 1, index + 1);
  const blend = scaled - index;
  return (
    profile.heights[index] +
    (profile.heights[next] - profile.heights[index]) * blend
  );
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
  trackId?: RaceTrackId,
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
  if (cached) {
    return cached.then((template) => {
      if (trackId) ensureRoadHeightProfile(template, trackId);
      return template.clone(true);
    });
  }

  const promise = loadRawMap(url).then((raw) => {
    const model = raw.clone(true);
    const inner = new THREE.Group();
    inner.add(model);
    inner.scale.setScalar(transform.scale);
    inner.position.set(transform.offsetX, 0, transform.offsetZ);
    inner.updateMatrixWorld(true);
    const merged = mergeMapMeshes(inner);
    if (trackId) ensureRoadHeightProfile(merged, trackId);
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
  trackId?: RaceTrackId,
): void {
  loadTrackMap(url, transform, trackId)?.catch(() => {
    // Keep the generated fallback surface if the imported map fails.
  });
}
