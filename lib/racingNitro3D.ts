import * as THREE from "three";
import {
  createRaceNitroPickups,
  type RaceNitroPickup,
  type RaceTrackId,
} from "./racing";

export type RaceNitroPickupField = {
  pickups: RaceNitroPickup[];
  setActive: (isActive: (pickup: RaceNitroPickup) => boolean) => void;
  setGroundHeight: (
    heightAt: (angle: number, x: number, z: number) => number,
  ) => void;
  update: (now: number) => void;
};

/**
 * Floating PlayStation-inspired N2O pickups: a cyan canister ring orbited by
 * the four face-button colours. The same deterministic layout is rebuilt on
 * every client, so only the active/respawn state needs to travel over the wire.
 */
export function createRaceNitroPickupField({
  scene,
  trackId,
}: {
  scene: THREE.Scene;
  trackId: RaceTrackId;
}): RaceNitroPickupField {
  const pickups = createRaceNitroPickups(trackId);
  const group = new THREE.Group();
  group.name = "nitro-pickups";
  scene.add(group);

  const ringGeo = new THREE.TorusGeometry(0.95, 0.1, 8, 24);
  const coreGeo = new THREE.OctahedronGeometry(0.5, 0);
  const beamGeo = new THREE.CylinderGeometry(0.34, 0.58, 4.6, 12, 1, true);
  const padGeo = new THREE.RingGeometry(1.15, 1.62, 24);
  const symbolGeo = new THREE.OctahedronGeometry(0.13, 0);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const padMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const symbolMats = [0x22c55e, 0xef4444, 0x3b82f6, 0xec4899].map(
    (color) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
  );
  const symbolOffsets = [
    [0, 1.12],
    [1.12, 0],
    [0, -1.12],
    [-1.12, 0],
  ] as const;

  const entries = pickups.map((pickup) => {
    const root = new THREE.Group();
    root.position.set(pickup.x, 0, pickup.z);

    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 2.3;

    const pad = new THREE.Mesh(padGeo, padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.07;

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.3;

    const secondRing = new THREE.Mesh(ringGeo, ringMat);
    secondRing.rotation.x = Math.PI / 2;
    secondRing.rotation.z = Math.PI / 3;
    secondRing.position.y = 1.3;
    secondRing.scale.setScalar(0.72);

    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 1.3;

    root.add(beam, pad, ring, secondRing, core);
    symbolOffsets.forEach(([x, z], index) => {
      const symbol = new THREE.Mesh(symbolGeo, symbolMats[index]);
      symbol.position.set(x, 1.3, z);
      symbol.rotation.set(index * 0.7, index * 0.9, 0);
      root.add(symbol);
    });

    group.add(root);
    return { pickup, root, ring, secondRing, core, beam };
  });

  return {
    pickups,
    setActive(isActive) {
      for (const entry of entries) {
        entry.root.visible = isActive(entry.pickup);
      }
    },
    setGroundHeight(heightAt) {
      for (const entry of entries) {
        entry.root.position.y = heightAt(
          entry.pickup.angle,
          entry.pickup.x,
          entry.pickup.z,
        );
      }
    },
    update(now) {
      const seconds = now / 1000;
      for (const entry of entries) {
        if (!entry.root.visible) continue;
        const phase = seconds * 1.6 + entry.pickup.id * 0.8;
        const hover = Math.sin(phase) * 0.13;
        entry.ring.rotation.z = seconds * 1.9 + entry.pickup.id;
        entry.secondRing.rotation.z = -seconds * 1.4 + entry.pickup.id;
        entry.core.rotation.y = seconds * 2.4 + entry.pickup.id;
        entry.core.rotation.x = seconds * 0.9;
        entry.core.position.y = 1.3 + hover;
        entry.ring.position.y = 1.3 + hover;
        entry.secondRing.position.y = 1.3 - hover * 0.4;
        entry.beam.scale.y = 0.94 + Math.sin(phase * 0.7) * 0.06;
      }
    },
  };
}
