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
  minDistance = 2.6,
  clearance = 0.7,
  maxCameraY,
}: {
  desired: THREE.Vector3;
  anchor: THREE.Vector3;
  mapRoot: THREE.Object3D | null;
  raycaster: THREE.Raycaster;
  direction: THREE.Vector3;
  minDistance?: number;
  clearance?: number;
  maxCameraY?: number;
}): void {
  if (maxCameraY !== undefined && Number.isFinite(maxCameraY)) {
    desired.y = Math.min(desired.y, maxCameraY);
  }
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
  const floorY = anchor.y + 0.35;
  desired.y =
    maxCameraY !== undefined && Number.isFinite(maxCameraY)
      ? Math.min(maxCameraY, Math.max(desired.y, floorY))
      : Math.max(desired.y, floorY);
}

/**
 * Computes a smooth pre-race starting-grid camera orbit that starts at a low
 * front-3/4 hero angle looking back at the car(s), sweeps around the side, and
 * settles seamlessly into the standard rear chase camera before GO.
 */
export function computeIntroOrbitCameraPose({
  carX,
  carZ,
  heading,
  groundY,
  countdownMs,
  totalPreRaceMs,
  chaseDist,
  chaseHeight,
  lookAhead,
  sprint,
  outPosition,
  outLookAt,
}: {
  carX: number;
  carZ: number;
  heading: number;
  groundY: number;
  countdownMs: number;
  totalPreRaceMs: number;
  chaseDist: number;
  chaseHeight: number;
  lookAhead: number;
  sprint: boolean;
  outPosition: THREE.Vector3;
  outLookAt: THREE.Vector3;
}): boolean {
  if (!(countdownMs > 0) || !(totalPreRaceMs > 0)) return false;

  const progress = Math.max(0, Math.min(1, 1 - countdownMs / totalPreRaceMs));
  // Complete the orbit by 88% of pre-race so the camera is locked behind the
  // car for the final beat of "1... GO!".
  const rawT = Math.max(0, Math.min(1, progress / 0.88));
  const ease =
    rawT < 0.5
      ? 4 * rawT * rawT * rawT
      : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  const rearX = -forwardX;
  const rearZ = -forwardZ;
  const rightX = forwardZ;
  const rightZ = -forwardX;

  // Sweep from front-left 3/4 (+210 deg) across the nose and right side to 0 (rear chase)
  const theta = Math.PI * 1.16 * (1 - ease);
  const orbitRadius = sprint ? 6.8 : 9.2;
  const radius = orbitRadius + (chaseDist - orbitRadius) * ease;
  const startHeight = sprint ? 1.85 : 2.65;
  // Gentle arc that lifts smoothly into the chase height
  const height =
    startHeight +
    (chaseHeight - startHeight) * ease +
    Math.sin(ease * Math.PI) * (sprint ? 0.35 : 0.75);

  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const dirX = rearX * cosT + rightX * sinT;
  const dirZ = rearZ * cosT + rightZ * sinT;

  outPosition.set(carX + dirX * radius, groundY + height, carZ + dirZ * radius);

  // Focus on the car body during the orbit, then shift smoothly to chase lookAhead
  const lookBlend = Math.pow(ease, 2);
  const targetLookAhead = lookAhead * lookBlend;
  const targetLookY = groundY + 0.92 + 0.23 * lookBlend;
  outLookAt.set(
    carX + forwardX * targetLookAhead,
    targetLookY,
    carZ + forwardZ * targetLookAhead,
  );
  return true;
}
