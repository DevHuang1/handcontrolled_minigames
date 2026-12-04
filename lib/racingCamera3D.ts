import * as THREE from "three";

/**
 * Pull a chase camera in front of any map/terrain geometry between it and the
 * car. Imported NFS city maps have raised ramps, overpasses, and bridge piers
 * that can otherwise swallow the camera and hide the car.
 *
 * The camera stays on its original car-to-camera line, so it never teleports
 * sideways. When even the minimum distance is blocked, it is lifted slightly
 * above the car roof to keep a readable view.
 */
export function resolveRaceCameraObstruction({
  desired,
  anchor,
  mapRoot,
  raycaster,
  direction,
  minDistance = 2.8,
  clearance = 0.7,
}: {
  desired: THREE.Vector3;
  anchor: THREE.Vector3;
  mapRoot: THREE.Object3D | null;
  raycaster: THREE.Raycaster;
  direction: THREE.Vector3;
  minDistance?: number;
  clearance?: number;
}): void {
  if (!mapRoot) return;
  direction.subVectors(desired, anchor);
  const distance = direction.length();
  if (distance < 0.001) return;
  direction.multiplyScalar(1 / distance);
  raycaster.set(anchor, direction);
  raycaster.far = distance;
  const hits = raycaster.intersectObject(mapRoot, true);
  if (!hits.length) return;
  const safeDistance = Math.max(minDistance, hits[0].distance - clearance);
  desired.copy(anchor).addScaledVector(direction, safeDistance);
  desired.y = Math.max(desired.y, anchor.y + 1.05);
}
