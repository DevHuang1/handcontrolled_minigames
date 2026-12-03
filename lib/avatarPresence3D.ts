import * as THREE from "three";

/**
 * Shared avatar presence animation for the minigames.
 *
 * The procedural characters are detailed, but without blinking, breathing and
 * gaze they can read as statues at game distance. This helper animates the
 * existing rig (eyes, jaw, chest, antenna, torso) without changing the arm and
 * spell poses owned by each arena.
 */

type AvatarIdle = {
  head?: THREE.Object3D;
  torso?: THREE.Object3D;
  chest?: THREE.Object3D;
  jaw?: THREE.Object3D;
  hair?: THREE.Object3D;
  eyeL?: THREE.Object3D;
  eyeR?: THREE.Object3D;
  chestCore?: THREE.Object3D;
  chestCoreRing?: THREE.Object3D;
  antennaBall?: THREE.Object3D;
  visor?: THREE.Object3D;
};

type BaseTransform = {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
  materialIntensities?: { material: THREE.Material; value: number }[];
};

export type AvatarPresenceOptions = {
  seed?: number;
  /** Model forward axis in local space: humans face -Z, most robots face +Z. */
  forward?: 1 | -1;
  /** Optional world-space point the head should follow. */
  lookAt?: THREE.Vector3 | null;
  /** Maximum head yaw/pitch in radians. */
  yawLimit?: number;
  pitchLimit?: number;
  /** Disable blinking (e.g. for a robot with a visor). */
  blink?: boolean;
};

function blinkAt(nowSec: number, seed: number): number {
  // Deterministic irregular cadence, with an occasional double blink.
  const cycle = 3.2 + ((seed * 7.31) % 2.4);
  const local = (nowSec + seed * 1.913) % cycle;
  const quick = 0.16;
  if (local < quick) {
    const t = local / quick;
    return 1 - Math.sin(t * Math.PI) * 0.92;
  }
  const secondStart = quick + 0.11;
  if (local > secondStart && local < secondStart + quick && seed % 3 < 1.2) {
    const t = (local - secondStart) / quick;
    return 1 - Math.sin(t * Math.PI) * 0.9;
  }
  return 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function collectGlowMaterials(
  root: THREE.Object3D | undefined,
): { material: THREE.Material; value: number }[] {
  const result: { material: THREE.Material; value: number }[] = [];
  if (!root) return result;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (typeof standard.emissiveIntensity === "number") {
        result.push({ material: standard, value: standard.emissiveIntensity });
      }
    }
  });
  return result;
}

export function createAvatarPresence(
  avatar: THREE.Group,
  options: AvatarPresenceOptions = {},
) {
  const idle = avatar.userData.idle as AvatarIdle | undefined;
  const seed = options.seed ?? 1;
  const forward = options.forward ?? -1;
  const yawLimit = options.yawLimit ?? 0.52;
  const pitchLimit = options.pitchLimit ?? 0.16;
  const base = new WeakMap<THREE.Object3D, BaseTransform>();
  const glowMaterials = new Map<THREE.Object3D, ReturnType<typeof collectGlowMaterials>>();

  function remember(object: THREE.Object3D | undefined): BaseTransform | null {
    if (!object) return null;
    const existing = base.get(object);
    if (existing) return existing;
    const entry: BaseTransform = {
      position: object.position.clone(),
      rotation: object.rotation.clone(),
      scale: object.scale.clone(),
    };
    base.set(object, entry);
    return entry;
  }

  for (const part of [
    idle?.head,
    idle?.torso,
    idle?.chest,
    idle?.jaw,
    idle?.hair,
    idle?.eyeL,
    idle?.eyeR,
    idle?.chestCore,
    idle?.chestCoreRing,
    idle?.antennaBall,
    idle?.visor,
  ]) {
    remember(part);
  }
  for (const part of [idle?.chestCore, idle?.chestCoreRing, idle?.visor]) {
    if (part) glowMaterials.set(part, collectGlowMaterials(part));
  }

  let lastBlink = 1;
  let yaw = 0;
  let pitch = 0;

  return {
    update(
      timeSec: number,
      deltaSeconds: number,
      frameOptions: AvatarPresenceOptions = {},
    ) {
      const activeIdle = idle;
      if (!activeIdle) return { blink: 1, yaw: 0, pitch: 0 };
      const target = frameOptions.lookAt ?? options.lookAt ?? null;
      const breath = Math.sin(timeSec * 1.65 + seed * 2.1);

      if (activeIdle.torso) {
        const torsoBase = remember(activeIdle.torso)!;
        activeIdle.torso.position.y =
          torsoBase.position.y + breath * 0.006;
        activeIdle.torso.rotation.z =
          torsoBase.rotation.z + Math.sin(timeSec * 0.83 + seed) * 0.008;
      }
      if (activeIdle.head) {
        const headBase = remember(activeIdle.head)!;
        let targetYaw = headBase.rotation.y;
        let targetPitch = headBase.rotation.x;
        if (target) {
          const dx = target.x - avatar.position.x;
          const dz = target.z - avatar.position.z;
          const dy = target.y - (avatar.position.y + 2.1);
          const worldYaw = Math.atan2(forward * dx, forward * dz);
          const localYaw = normalizeAngle(worldYaw - avatar.rotation.y);
          targetYaw = clamp(localYaw, -yawLimit, yawLimit);
          targetPitch = clamp(
            -Math.atan2(dy, Math.max(0.2, Math.hypot(dx, dz))) * 0.55,
            -pitchLimit,
            pitchLimit,
          );
        }
        const follow = 1 - Math.exp(-7 * Math.max(0.001, deltaSeconds));
        yaw += (targetYaw - yaw) * follow;
        pitch += (targetPitch - pitch) * follow;
        activeIdle.head.rotation.y = yaw;
        activeIdle.head.rotation.x = pitch + Math.sin(timeSec * 1.2 + seed) * 0.008;
        activeIdle.head.position.y =
          headBase.position.y + breath * 0.003;
      }
      if (activeIdle.eyeL && activeIdle.eyeR && options.blink !== false) {
        lastBlink = blinkAt(timeSec, seed);
        const left = remember(activeIdle.eyeL)!;
        const right = remember(activeIdle.eyeR)!;
        activeIdle.eyeL.scale.y = left.scale.y * lastBlink;
        activeIdle.eyeR.scale.y = right.scale.y * lastBlink;
      }
      if (activeIdle.jaw) {
        const jawBase = remember(activeIdle.jaw)!;
        activeIdle.jaw.rotation.x =
          jawBase.rotation.x + Math.sin(timeSec * 2.2 + seed) * 0.012;
      }
      if (activeIdle.hair) {
        const hairBase = remember(activeIdle.hair)!;
        activeIdle.hair.rotation.z =
          hairBase.rotation.z + Math.sin(timeSec * 1.1 + seed) * 0.006;
      }
      if (activeIdle.chest) {
        const chestBase = remember(activeIdle.chest)!;
        activeIdle.chest.rotation.x =
          chestBase.rotation.x + Math.sin(timeSec * 1.8 + seed) * 0.005;
      }
      if (activeIdle.antennaBall) {
        const antennaBase = remember(activeIdle.antennaBall)!;
        activeIdle.antennaBall.position.y =
          antennaBase.position.y + Math.sin(timeSec * 2.4 + seed) * 0.012;
      }
      for (const [root, materials] of glowMaterials) {
        const pulse =
          0.88 +
          Math.sin(timeSec * 2.1 + seed * 1.7) * 0.12 +
          (root === activeIdle.chestCore ? breath * 0.06 : 0);
        for (const entry of materials) {
          const material = entry.material as THREE.MeshStandardMaterial;
          material.emissiveIntensity = entry.value * pulse;
        }
      }
      return { blink: lastBlink, yaw, pitch };
    },

    setLookAt(point: THREE.Vector3 | null) {
      options.lookAt = point;
    },
  };
}

/**
 * Pure blink curve used by the presence animator and by unit tests.
 * Exposed so the animation can be validated without constructing a scene.
 */
export function avatarBlinkAt(timeSec: number, seed = 1): number {
  return blinkAt(timeSec, seed);
}
