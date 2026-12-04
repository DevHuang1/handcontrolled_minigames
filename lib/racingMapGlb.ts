import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RACE_TRACKS, trackCenter, trackTangent, type RaceTrackId } from "./racing";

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
  halfWidth: number;
  lengthSamples: number;
  lateralSamples: number;
  /** Row-major [lengthIdx * lateralSamples + lateralIdx] surface heights. */
  grid: number[];
  /** Centerline height slice for fast 1D fallback. */
  heights: number[];
  /** Lowest overhead bridge/tunnel ceiling height per sample (Infinity if open sky). */
  ceilings: number[];
};

const ROAD_PROFILE_SAMPLES = 320;
const ROAD_LATERAL_SAMPLES = 5;
const ROAD_MATERIAL_PATTERN = /road|asphalt|curb|sidewalk|jump/i;
const SCENERY_IGNORE_PATTERN =
  /building|sign|billboard|light|tree|scaffolding|mailbox|booth|trash|bench|graffiti|overpass/i;
const roadHeightProfiles = new Map<RaceTrackId, TrackRoadHeightProfile>();
const surfaceNormalTemp = new THREE.Vector3();

function meshMaterialName(mesh: THREE.Mesh): string {
  if (Array.isArray(mesh.material)) {
    return mesh.material.map((material) => material.name).join(" ");
  }
  return mesh.material?.name ?? "";
}

function isUpwardHit(hit: THREE.Intersection): boolean {
  if (!hit.face) return true;
  surfaceNormalTemp
    .copy(hit.face.normal)
    .transformDirection(hit.object.matrixWorld);
  return surfaceNormalTemp.y > 0.45;
}

/**
 * Imported street circuits contain real elevation changes, ramps, cross-slopes,
 * and overhead bridges. Bake a 2D road-corridor height grid (length x width)
 * from upward-facing drivable surfaces so cars, nitro pickups, start/finish
 * gantries, and cameras stay cleanly on top of the visible road rather than
 * sinking underneath slopes, banked shoulders, or procedural ground planes.
 */
export function sampleRoadHeightProfile(
  root: THREE.Object3D,
  trackId: RaceTrackId,
): TrackRoadHeightProfile | null {
  const track = RACE_TRACKS[trackId];
  if (!track?.sprint) return null;
  const startAngle = track.startAngle ?? 0;
  const finishAngle = track.finishAngle ?? Math.PI;
  if (!(finishAngle > startAngle)) return null;

  const allMeshes: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.visible) {
      if (!object.geometry.boundingSphere) {
        object.geometry.computeBoundingSphere();
      }
      allMeshes.push(object);
    }
  });
  if (!allMeshes.length) return null;

  const hasNamedRoadMaterials = allMeshes.some((mesh) =>
    ROAD_MATERIAL_PATTERN.test(meshMaterialName(mesh)),
  );
  const drivableMeshes = hasNamedRoadMaterials
    ? allMeshes.filter(
        (mesh) => !SCENERY_IGNORE_PATTERN.test(meshMaterialName(mesh)),
      )
    : allMeshes;
  const meshes = drivableMeshes.length ? drivableMeshes : allMeshes;

  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const centerSamples: (number | null)[] = [];
  let previous: number | null = null;

  for (let index = 0; index < ROAD_PROFILE_SAMPLES; index += 1) {
    const fraction = index / (ROAD_PROFILE_SAMPLES - 1);
    const angle = startAngle + (finishAngle - startAngle) * fraction;
    const center = trackCenter(angle, trackId);
    origin.set(center.x, 500, center.z);
    raycaster.far = 1000;
    raycaster.set(origin, down);
    const hits = raycaster
      .intersectObjects(meshes, false)
      .filter(isUpwardHit);
    let height: number | null = null;

    if (hits.length) {
      const roadHits = hasNamedRoadMaterials
        ? hits.filter((hit) =>
            ROAD_MATERIAL_PATTERN.test(
              meshMaterialName(hit.object as THREE.Mesh),
            ),
          )
        : hits;
      const pool = roadHits.length ? roadHits : hits;
      if (previous === null) {
        height = hasNamedRoadMaterials
          ? Math.max(...pool.map((hit) => hit.point.y))
          : pool[pool.length - 1].point.y;
      } else {
        // Follow the road layer we were already driving on instead of
        // snapping to a crossing overpass or unrelated lower terrain.
        let best = pool[0].point.y;
        let bestDistance = Math.abs(best - previous);
        for (const hit of pool) {
          const distance = Math.abs(hit.point.y - previous);
          if (distance < bestDistance) {
            best = hit.point.y;
            bestDistance = distance;
          }
        }
        height = best;
      }
    }

    centerSamples.push(height);
    if (height !== null) previous = height;
  }

  const firstKnown = centerSamples.find((height) => height !== null);
  if (firstKnown === undefined || firstKnown === null) return null;
  let last = firstKnown;
  const heights = centerSamples.map((height) => {
    if (height !== null) last = height;
    return last;
  });

  // Sample lateral slices across [-halfWidth, +halfWidth] using a short ray
  // starting just above the centerline so overhead bridges are ignored while
  // banked roads, crowned asphalt, and raised shoulders are captured accurately.
  const halfWidth = track.halfWidth;
  const grid = new Array<number>(ROAD_PROFILE_SAMPLES * ROAD_LATERAL_SAMPLES);
  const ceilings = new Array<number>(ROAD_PROFILE_SAMPLES).fill(Infinity);
  const centerSlot = Math.floor(ROAD_LATERAL_SAMPLES / 2);
  const up = new THREE.Vector3(0, 1, 0);

  for (let index = 0; index < ROAD_PROFILE_SAMPLES; index += 1) {
    const fraction = index / (ROAD_PROFILE_SAMPLES - 1);
    const angle = startAngle + (finishAngle - startAngle) * fraction;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    const centerY = heights[index];
    const rowOffset = index * ROAD_LATERAL_SAMPLES;
    grid[rowOffset + centerSlot] = centerY;

    // Detect low tunnels, overpasses, and elevated L-train bridge girders (e.g.
    // Chicago's green steel rail decks) by raycasting both upward from car roof
    // height and downward from above so single-sided decks are caught too.
    let minCeiling = Infinity;
    for (const latOff of [-2.4, 0, 2.4]) {
      const sx = center.x + nx * latOff;
      const sz = center.z + nz * latOff;
      origin.set(sx, centerY + 1.15, sz);
      raycaster.far = 7.0;
      raycaster.set(origin, up);
      const upHits = raycaster.intersectObjects(allMeshes, false);
      if (upHits.length > 0) {
        const hitY = upHits[0].point.y;
        if (hitY > centerY + 1.25 && hitY < minCeiling) {
          minCeiling = hitY;
        }
      }
      origin.set(sx, centerY + 8.0, sz);
      raycaster.far = 6.7;
      raycaster.set(origin, down);
      const downHits = raycaster.intersectObjects(allMeshes, false);
      for (const hit of downHits) {
        const hitY = hit.point.y;
        if (hitY > centerY + 1.35 && hitY < minCeiling) {
          minCeiling = hitY;
        }
      }
    }
    ceilings[index] = minCeiling;

    for (let li = 0; li < ROAD_LATERAL_SAMPLES; li += 1) {
      if (li === centerSlot) continue;
      const latFrac = -1 + (2 * li) / (ROAD_LATERAL_SAMPLES - 1);
      const lat = latFrac * halfWidth;
      origin.set(center.x + nx * lat, centerY + 2.2, center.z + nz * lat);
      raycaster.far = 5.0;
      raycaster.set(origin, down);
      const hits = raycaster
        .intersectObjects(meshes, false)
        .filter(isUpwardHit);

      let latY = centerY;
      if (hits.length) {
        const roadHits = hasNamedRoadMaterials
          ? hits.filter((hit) =>
              ROAD_MATERIAL_PATTERN.test(
                meshMaterialName(hit.object as THREE.Mesh),
              ),
            )
          : hits;
        const pool = roadHits.length ? roadHits : hits;
        // Take the highest upward-facing drivable surface within a sensible
        // step range of the centerline so cars never clip under banked edges.
        let best: number | null = null;
        for (const hit of pool) {
          const y = hit.point.y;
          if (y >= centerY - 2.0 && y <= centerY + 1.8) {
            if (best === null || y > best) best = y;
          }
        }
        if (best !== null) latY = best;
      }
      grid[rowOffset + li] = latY;
    }
  }

  // Expand low-ceiling zones by ±3 samples so the chase camera ducks smoothly
  // before entering a tunnel or elevated bridge truss.
  const smoothedCeilings = ceilings.slice();
  for (let i = 0; i < ROAD_PROFILE_SAMPLES; i += 1) {
    let lowest = ceilings[i];
    for (let d = -3; d <= 3; d += 1) {
      const j = i + d;
      if (j >= 0 && j < ROAD_PROFILE_SAMPLES && ceilings[j] < lowest) {
        lowest = ceilings[j];
      }
    }
    smoothedCeilings[i] = lowest;
  }

  return {
    startAngle,
    finishAngle,
    halfWidth,
    lengthSamples: ROAD_PROFILE_SAMPLES,
    lateralSamples: ROAD_LATERAL_SAMPLES,
    grid,
    heights,
    ceilings: smoothedCeilings,
  };
}

function ensureRoadHeightProfile(
  root: THREE.Object3D,
  trackId: RaceTrackId,
): void {
  if (roadHeightProfiles.has(trackId)) return;
  const profile = sampleRoadHeightProfile(root, trackId);
  if (profile) roadHeightProfiles.set(trackId, profile);
}

/** True once an imported map's 3D road surface profile has been baked. */
export function hasTrackRoadHeightProfile(trackId: RaceTrackId): boolean {
  return roadHeightProfiles.has(trackId);
}

/** Lowest overhead bridge or tunnel ceiling height at `angle`, or null if open sky. */
export function getTrackCeilingHeightAt(
  trackId: RaceTrackId,
  angle: number,
): number | null {
  const profile = roadHeightProfiles.get(trackId);
  if (!profile) return null;
  const span = profile.finishAngle - profile.startAngle;
  if (!(span > 0)) return null;
  const sFrac = Math.max(0, Math.min(1, (angle - profile.startAngle) / span));
  const idx = Math.round(sFrac * (profile.lengthSamples - 1));
  const ceiling = profile.ceilings[idx];
  return Number.isFinite(ceiling) ? ceiling : null;
}

function sampleProfileGrid(
  profile: TrackRoadHeightProfile,
  angle: number,
  lateralNorm: number,
): number {
  const span = profile.finishAngle - profile.startAngle;
  if (!(span > 0)) return 0;
  const sFrac = Math.max(0, Math.min(1, (angle - profile.startAngle) / span));
  const sScaled = sFrac * (profile.lengthSamples - 1);
  const s0 = Math.floor(sScaled);
  const s1 = Math.min(profile.lengthSamples - 1, s0 + 1);
  const sBlend = sScaled - s0;

  const lFrac = Math.max(0, Math.min(1, (lateralNorm + 1) * 0.5));
  const lScaled = lFrac * (profile.lateralSamples - 1);
  const l0 = Math.floor(lScaled);
  const l1 = Math.min(profile.lateralSamples - 1, l0 + 1);
  const lBlend = lScaled - l0;

  const row0 = s0 * profile.lateralSamples;
  const row1 = s1 * profile.lateralSamples;
  const h00 = profile.grid[row0 + l0];
  const h01 = profile.grid[row0 + l1];
  const h10 = profile.grid[row1 + l0];
  const h11 = profile.grid[row1 + l1];

  const h0 = h00 + (h01 - h00) * lBlend;
  const h1 = h10 + (h11 - h10) * lBlend;
  return h0 + (h1 - h0) * sBlend;
}

/**
 * Road surface height at a car's progress angle (and optional world x/z for
 * accurate cross-track banking/shoulder height). Zero until the map loads.
 */
export function getTrackRoadHeightAt(
  trackId: RaceTrackId,
  angle: number,
  x?: number,
  z?: number,
): number {
  const profile = roadHeightProfiles.get(trackId);
  if (!profile) return 0;
  let lateralNorm = 0;
  if (x !== undefined && z !== undefined && profile.halfWidth > 0) {
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    const lateral = (x - center.x) * nx + (z - center.z) * nz;
    lateralNorm = Math.max(-1, Math.min(1, lateral / profile.halfWidth));
  }
  return sampleProfileGrid(profile, angle, lateralNorm);
}

/**
 * Computes ground elevation plus road-aligned pitch and roll for a car at
 * (x, z, heading) so the chassis sits flush on ramps and banked sections
 * instead of clipping its bumpers underneath the map.
 */
export function getTrackRoadPoseAt(
  trackId: RaceTrackId,
  x: number,
  z: number,
  angle: number,
  heading: number,
): { y: number; pitch: number; roll: number } {
  const profile = roadHeightProfiles.get(trackId);
  if (!profile) return { y: 0, pitch: 0, roll: 0 };

  const track = RACE_TRACKS[trackId];
  const span = profile.finishAngle - profile.startAngle;
  const raceLength = Math.max(1, track.raceLength ?? track.totalLength);
  const anglePerMeter = span / raceLength;

  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const tangent = trackTangent(angle, trackId);
  const forwardAlign = fx * tangent.x + fz * tangent.z;
  const rightAlign = rx * tangent.x + rz * tangent.z;

  const wheelBaseHalf = 1.45;
  const trackHalf = 0.85;

  const centerY = getTrackRoadHeightAt(trackId, angle, x, z);
  const frontY = getTrackRoadHeightAt(
    trackId,
    angle + forwardAlign * wheelBaseHalf * anglePerMeter,
    x + fx * wheelBaseHalf,
    z + fz * wheelBaseHalf,
  );
  const rearY = getTrackRoadHeightAt(
    trackId,
    angle - forwardAlign * wheelBaseHalf * anglePerMeter,
    x - fx * wheelBaseHalf,
    z - fz * wheelBaseHalf,
  );
  const rightY = getTrackRoadHeightAt(
    trackId,
    angle + rightAlign * trackHalf * anglePerMeter,
    x + rx * trackHalf,
    z + rz * trackHalf,
  );
  const leftY = getTrackRoadHeightAt(
    trackId,
    angle - rightAlign * trackHalf * anglePerMeter,
    x - rx * trackHalf,
    z - rz * trackHalf,
  );

  // Use the highest of center and axle midpoints so convex crests never poke
  // through the car floor.
  const y = Math.max(centerY, (frontY + rearY) * 0.5, (leftY + rightY) * 0.5);
  // In Three.js (+Z forward, +Y up), rotating around +X by a negative angle
  // pitches the nose (+Z) upward.
  const rawPitch = -Math.atan2(frontY - rearY, wheelBaseHalf * 2);
  const rawRoll = Math.atan2(rightY - leftY, trackHalf * 2);
  return {
    y,
    pitch: Math.max(-0.35, Math.min(0.35, rawPitch)),
    roll: Math.max(-0.22, Math.min(0.22, rawRoll)),
  };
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
    // Bake the 2D road surface grid on unmerged sub-meshes so per-mesh
    // bounding spheres keep raycasting fast before collapsing draw calls.
    if (trackId) ensureRoadHeightProfile(inner, trackId);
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
  trackId?: RaceTrackId,
): void {
  loadTrackMap(url, transform, trackId)?.catch(() => {
    // Keep the generated fallback surface if the imported map fails.
  });
}
