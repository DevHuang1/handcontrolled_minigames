import * as THREE from "three";
import { createStudioFloorTexture } from "./arenaEnvironment3D";
import {
  RACE_TRACKS,
  trackCenter,
  trackOffset,
  trackTangent,
  type RaceTrackId,
} from "./racing";
import { resolveRaceEnv, type RaceEnvId, type RaceEnvTheme } from "./racingEnvironments";

const TRACK_SEGMENTS = 720;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createSkyTexture(theme: RaceEnvTheme): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, theme.skyTopCss);
  grad.addColorStop(0.54, theme.skyHorizonCss);
  grad.addColorStop(1, theme.groundBaseCss);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createOutdoorGroundTexture(
  theme: RaceEnvTheme,
  repeat = 22,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = theme.groundBaseCss;
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRandom(0x5e170);
  for (let i = 0; i < 1100; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 6;
    ctx.globalAlpha = 0.06 + rand() * 0.14;
    ctx.fillStyle = i % 3 === 0 ? "#ffffff" : theme.groundAccentCss;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTrackBand(
  trackId: RaceTrackId,
  offset: number,
  width: number,
  y: number,
  material: THREE.Material,
  segments = TRACK_SEGMENTS,
): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    for (const side of [-1, 1]) {
      const lateral = offset + side * width * 0.5;
      positions.push(center.x + nx * lateral, y, center.z + nz * lateral);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function createAlternatingCurbs(
  trackId: RaceTrackId,
  halfWidth: number,
  theme: RaceEnvTheme,
  segments = 480,
): THREE.Group {
  const group = new THREE.Group();
  const matA = new THREE.MeshStandardMaterial({
    color: theme.curbPrimaryHex,
    roughness: 0.72,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: theme.curbSecondaryHex,
    roughness: 0.72,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  for (const side of [-1, 1]) {
    const offset = side * (halfWidth - 0.5);
    const posA: number[] = [];
    const idxA: number[] = [];
    const posB: number[] = [];
    const idxB: number[] = [];
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = trackCenter(a0, trackId);
      const t0 = trackTangent(a0, trackId);
      const c1 = trackCenter(a1, trackId);
      const t1 = trackTangent(a1, trackId);
      const n0x = t0.z;
      const n0z = -t0.x;
      const n1x = t1.z;
      const n1z = -t1.x;
      const pos = i % 2 === 0 ? posA : posB;
      const idx = i % 2 === 0 ? idxA : idxB;
      const base = pos.length / 3;
      const inner = offset - 0.28;
      const outer = offset + 0.28;
      pos.push(
        c0.x + n0x * inner,
        0.036,
        c0.z + n0z * inner,
        c0.x + n0x * outer,
        0.036,
        c0.z + n0z * outer,
        c1.x + n1x * inner,
        0.036,
        c1.z + n1z * inner,
        c1.x + n1x * outer,
        0.036,
        c1.z + n1z * outer,
      );
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    for (const [pos, idx, mat] of [
      [posA, idxA, matA],
      [posB, idxB, matB],
    ] as const) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

function createStartLine(trackId: RaceTrackId, halfWidth: number): THREE.Group {
  const group = new THREE.Group();
  const tangent = trackTangent(0, trackId);
  const center = trackCenter(0, trackId);
  group.position.set(center.x, 0.055, center.z);
  group.rotation.y = Math.atan2(tangent.x, tangent.z);
  const tiles = Math.max(14, Math.round(halfWidth));
  const cell = (halfWidth * 2) / tiles;
  const white = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.7,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
  });
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < tiles; i += 1) {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(cell, 0.018, 0.56),
        (i + row) % 2 === 0 ? white : dark,
      );
      tile.position.set(
        -halfWidth + cell * (i + 0.5),
        0,
        (row - 0.5) * 0.56,
      );
      tile.receiveShadow = true;
      group.add(tile);
    }
  }

  // Overhead start/finish gantry arch
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.65,
    roughness: 0.35,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.4,
    roughness: 0.4,
  });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 0.4), postMat);
    post.position.set(side * (halfWidth + 0.65), 2.6, 0);
    post.castShadow = true;
    group.add(post);
  }
  const crossbar = new THREE.Mesh(
    new THREE.BoxGeometry(halfWidth * 2 + 1.8, 0.9, 0.48),
    bannerMat,
  );
  crossbar.position.set(0, 5.1, 0);
  crossbar.castShadow = true;
  group.add(crossbar);
  return group;
}

function createClouds(
  scene: THREE.Scene,
  rand: () => number,
  maxExtent: number,
): void {  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 0.88,
  });
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const dist = Math.max(110, maxExtent * (0.95 + rand() * 0.5));
    const group = new THREE.Group();
    group.position.set(
      Math.cos(angle) * dist,
      32 + maxExtent * 0.06 + rand() * 18,
      Math.sin(angle) * dist,
    );
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p += 1) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(3.2 + rand() * 2.8, 10, 8),
        cloudMat,
      );
      puff.position.set((p - 1.5) * 3.1, rand() * 1.4, (rand() - 0.5) * 2.4);
      puff.scale.set(1.3, 0.65, 1.0);
      group.add(puff);
    }
    scene.add(group);
  }
}

const CROWD_SHIRTS = [
  0xef4444,
  0xf59e0b,
  0x22d3ee,
  0x8b5cf6,
  0x22c55e,
  0xf8fafc,
  0xfb7185,
  0x38bdf8,
] as const;

const CROWD_SKIN = [0xf1c27d, 0xd9a066, 0xa86b3c, 0x6f4426] as const;

/**
 * Low-poly spectators with raised arms on both sides of the full circuit.
 * Uses three instanced meshes instead of one mesh per person, which matters
 * because the six-player view renders the scene six times per frame.
 */
function addTrackCrowd(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  totalLength: number,
): void {
  const rand = seededRandom(0xc0ffee);
  const perSide = Math.max(18, Math.round(totalLength / 17));
  const people: {
    x: number;
    z: number;
    yaw: number;
    shirt: number;
    skin: number;
  }[] = [];

  for (const side of [-1, 1] as const) {
    for (let i = 0; i < perSide; i += 1) {
      const angle =
        ((i + rand() * 0.35) / perSide) * Math.PI * 2;
      const center = trackCenter(angle, trackId);
      const tangent = trackTangent(angle, trackId);
      const nx = tangent.z;
      const nz = -tangent.x;
      const lateral = side * (halfWidth + 3.1 + rand() * 2.8);
      const along = (rand() - 0.5) * 4.5;
      const x = center.x + nx * lateral + tangent.x * along;
      const z = center.z + nz * lateral + tangent.z * along;

      // Compound circuits pass close to themselves. Keep the crowd off every
      // section, not just the nearest one at this angle.
      if (trackOffset(x, z, trackId) < halfWidth + 2.3) continue;
      people.push({
        x,
        z,
        yaw: Math.atan2(-nx * side, -nz * side),
        shirt: CROWD_SHIRTS[Math.floor(rand() * CROWD_SHIRTS.length)],
        skin: CROWD_SKIN[Math.floor(rand() * CROWD_SKIN.length)],
      });
    }
  }

  if (people.length === 0) return;

  const bodies = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.15, 0.21, 0.72, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.03 }),
    people.length,
  );
  const heads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.16, 8, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.02 }),
    people.length,
  );
  const arms = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.48, 5),
    new THREE.MeshStandardMaterial({
      color: 0xe8b98a,
      roughness: 0.78,
      metalness: 0.02,
    }),
    people.length * 2,
  );

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const armDir = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const yawQuat = new THREE.Quaternion();
  const armQuat = new THREE.Quaternion();
  const color = new THREE.Color();

  people.forEach((person, index) => {
    yawQuat.setFromAxisAngle(up, person.yaw);

    dummy.position.set(person.x, 0.36, person.z);
    dummy.rotation.set(0, person.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bodies.setMatrixAt(index, dummy.matrix);
    bodies.setColorAt(index, color.setHex(person.shirt));

    dummy.position.set(person.x, 0.87, person.z);
    dummy.rotation.set(0, person.yaw, 0);
    dummy.updateMatrix();
    heads.setMatrixAt(index, dummy.matrix);
    heads.setColorAt(index, color.setHex(person.skin));

    const rightX = Math.cos(person.yaw);
    const rightZ = -Math.sin(person.yaw);
    for (const side of [-1, 1] as const) {
      armDir.set(side * 0.55, 0.84, 0).normalize().applyQuaternion(yawQuat);
      shoulder.set(
        person.x + rightX * side * 0.17,
        0.68,
        person.z + rightZ * side * 0.17,
      );
      dummy.position.set(
        shoulder.x + armDir.x * 0.24,
        shoulder.y + armDir.y * 0.24,
        shoulder.z + armDir.z * 0.24,
      );
      dummy.quaternion.copy(armQuat.setFromUnitVectors(up, armDir));
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      arms.setMatrixAt(index * 2 + (side === 1 ? 1 : 0), dummy.matrix);
    }
  });

  bodies.instanceColor!.needsUpdate = true;
  heads.instanceColor!.needsUpdate = true;
  for (const mesh of [bodies, heads, arms]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}

function addOutdoorScenery(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  theme: RaceEnvTheme,
  maxExtent: number,
  halfWidth: number,
): void {
  const rand = seededRandom(0x20261203);
  const safeClearance = halfWidth + 7.2;
  const outerBase = maxExtent + 14;

  const isOffTrack = (x: number, z: number) =>
    trackOffset(x, z, trackId) > safeClearance;

  if (theme.propKind === "mountains") {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4a3121,
      roughness: 0.9,
    });
    const pineMatA = new THREE.MeshStandardMaterial({
      color: 0x1e4d2b,
      roughness: 0.85,
    });
    const pineMatB = new THREE.MeshStandardMaterial({
      color: 0x265e36,
      roughness: 0.85,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      flatShading: true,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.72,
      flatShading: true,
    });

    const addPine = (x: number, z: number, scale: number) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, 1.4 * scale, 6),
        trunkMat,
      );
      trunk.position.y = 0.7 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      const foliageMat = rand() > 0.5 ? pineMatA : pineMatB;
      for (let tier = 0; tier < 3; tier += 1) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(
            (1.6 - tier * 0.34) * scale,
            (2.2 - tier * 0.25) * scale,
            7,
          ),
          foliageMat,
        );
        cone.position.y = (2.1 + tier * 1.15) * scale;
        cone.castShadow = true;
        cone.receiveShadow = true;
        tree.add(cone);
      }
      scene.add(tree);
    };

    for (let i = 0; i < 80; i += 1) {
      const angle = (i / 80) * Math.PI * 2 + rand() * 0.25;
      const dist = 6 + rand() * (outerBase + 38);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (isOffTrack(x, z)) addPine(x, z, 0.9 + rand() * 0.75);
    }

    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2 + rand() * 0.2;
      const dist = outerBase + 26 + rand() * 24;
      const radius = 14 + rand() * 12;
      const height = 22 + rand() * 20;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(radius, height, 7),
        rockMat,
      );
      mountain.position.set(x, height * 0.45, z);
      mountain.rotation.y = rand() * Math.PI;
      mountain.castShadow = true;
      mountain.receiveShadow = true;
      scene.add(mountain);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.36, height * 0.34, 7),
        snowMat,
      );
      cap.position.set(x, height * 0.78, z);
      cap.rotation.y = mountain.rotation.y;
      scene.add(cap);
    }
  } else if (theme.propKind === "mesas") {
    const mesaMat = new THREE.MeshStandardMaterial({
      color: 0x9a4227,
      roughness: 0.9,
      flatShading: true,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xc25934,
      roughness: 0.85,
      flatShading: true,
    });
    const cactusMat = new THREE.MeshStandardMaterial({
      color: 0x3f7a44,
      roughness: 0.8,
    });

    for (let i = 0; i < 20; i += 1) {
      const angle = (i / 20) * Math.PI * 2 + rand() * 0.2;
      const dist = outerBase + 16 + rand() * 32;
      const r = 8 + rand() * 9;
      const h = 10 + rand() * 16;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.72, r, h, 8),
        mesaMat,
      );
      base.position.set(x, h * 0.48, z);
      base.rotation.y = rand() * Math.PI;
      base.castShadow = true;
      base.receiveShadow = true;
      scene.add(base);

      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.7, r * 0.74, 1.4, 8),
        capMat,
      );
      cap.position.set(x, h * 0.98, z);
      cap.rotation.y = base.rotation.y;
      cap.receiveShadow = true;
      scene.add(cap);
    }

    for (let i = 0; i < 56; i += 1) {
      const angle = (i / 56) * Math.PI * 2 + rand() * 0.3;
      const dist = 6 + rand() * (outerBase + 25);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (!isOffTrack(x, z)) continue;
      if (i % 2 === 0) {
        const boulder = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.9 + rand() * 1.4, 0),
          mesaMat,
        );
        boulder.position.set(x, 0.55, z);
        boulder.scale.set(1.3, 0.75, 1.1);
        boulder.castShadow = true;
        boulder.receiveShadow = true;
        scene.add(boulder);
      } else {
        const cactus = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.28, 2.6 + rand() * 1.6, 7),
          cactusMat,
        );
        cactus.position.set(x, 1.4, z);
        cactus.castShadow = true;
        scene.add(cactus);
      }
    }
  } else if (theme.propKind === "palms") {
    const sandMat = new THREE.MeshStandardMaterial({
      color: 0xe3c38a,
      roughness: 0.92,
    });
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.25,
      metalness: 0.15,
    });
    const sandRing = new THREE.Mesh(
      new THREE.RingGeometry(outerBase + 4, outerBase + 24, 64),
      sandMat,
    );
    sandRing.rotation.x = -Math.PI / 2;
    sandRing.position.y = -0.02;
    sandRing.receiveShadow = true;
    scene.add(sandRing);

    const oceanRing = new THREE.Mesh(
      new THREE.RingGeometry(outerBase + 20, Math.max(220, maxExtent * 3.4), 64),
      waterMat,
    );
    oceanRing.rotation.x = -Math.PI / 2;
    oceanRing.position.y = -0.04;
    oceanRing.receiveShadow = true;
    scene.add(oceanRing);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x7c5338,
      roughness: 0.88,
    });
    const frondMat = new THREE.MeshStandardMaterial({
      color: 0x228b22,
      roughness: 0.75,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 60; i += 1) {
      const angle = (i / 60) * Math.PI * 2 + rand() * 0.25;
      const dist = 6 + rand() * (outerBase + 14);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (!isOffTrack(x, z)) continue;
      const palm = new THREE.Group();
      palm.position.set(x, 0, z);
      const h = 4.2 + rand() * 2.2;
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.26, h, 7),
        trunkMat,
      );
      trunk.position.y = h * 0.5;
      trunk.rotation.z = (rand() - 0.5) * 0.22;
      trunk.castShadow = true;
      palm.add(trunk);
      for (let f = 0; f < 5; f += 1) {
        const frond = new THREE.Mesh(
          new THREE.ConeGeometry(0.65, 2.5, 5),
          frondMat,
        );
        const fAngle = (f / 5) * Math.PI * 2;
        frond.position.set(
          Math.cos(fAngle) * 1.0,
          h - 0.15,
          Math.sin(fAngle) * 1.0,
        );
        frond.rotation.z = -Math.cos(fAngle) * 1.15;
        frond.rotation.x = Math.sin(fAngle) * 1.15;
        frond.castShadow = true;
        palm.add(frond);
      }
      scene.add(palm);
    }
  } else {
    // Midnight Neon towers & grandstands
    const mastMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.7,
      roughness: 0.35,
    });
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xbef264 });
    const ringRadius = maxExtent + 12;
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2 + Math.PI / 14;
      const x = Math.cos(angle) * ringRadius;
      const z = Math.sin(angle) * ringRadius * 0.85;
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.28, 12, 8),
        mastMaterial,
      );
      mast.position.set(x, 6, z);
      mast.castShadow = true;
      scene.add(mast);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 12, 10),
        lampMaterial,
      );
      lamp.position.set(x, 12.2, z);
      scene.add(lamp);

      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(8, 2.4, 2.6),
        new THREE.MeshStandardMaterial({
          color: 0x0b1220,
          roughness: 0.8,
          metalness: 0.2,
        }),
      );
      stand.position.set(x * 1.03, 1.2, z * 1.05);
      stand.rotation.y = -angle + Math.PI / 2;
      stand.castShadow = true;
      stand.receiveShadow = true;
      scene.add(stand);
      const trimColor = i % 2 === 0 ? theme.outerRailHex : theme.innerRailHex;
      for (const side of [-1, 1]) {
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(8.06, 0.1, 0.08),
          new THREE.MeshBasicMaterial({
            color: trimColor,
            transparent: true,
            opacity: 0.7,
          }),
        );
        trim.position.set(0, 1.25, side * 1.32);
        stand.add(trim);
      }
    }
  }

  if (theme.clouds) {
    createClouds(scene, rand, maxExtent);
  }
}

export function buildRacingWorld({
  scene,
  trackId,
  envId,
}: {
  scene: THREE.Scene;
  trackId: RaceTrackId;
  envId: RaceEnvId;
}): { disposeTextures: () => void } {
  const theme = resolveRaceEnv(envId);
  const trackMeta = RACE_TRACKS[trackId];
  const disposables: THREE.Texture[] = [];
  const groundSize = Math.max(400, trackMeta.maxExtent * 4.4);
  const skyRadius = Math.max(260, trackMeta.maxExtent * 2.1);
  const worldScale = Math.max(1, trackMeta.maxExtent / 90);

  scene.background = new THREE.Color(theme.skyHorizonCss);
  scene.fog = new THREE.Fog(
    theme.fogHex,
    theme.fogNear * worldScale,
    theme.fogFar * worldScale,
  );

  const skyTexture = createSkyTexture(theme);
  if (skyTexture) {
    disposables.push(skyTexture);
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(skyRadius, 24, 16),
      new THREE.MeshBasicMaterial({
        map: skyTexture,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    scene.add(skyDome);
  }

  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(5.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: theme.sunCss, fog: false }),
  );
  sunDisc.position.set(...theme.sunPosition).multiplyScalar(2.1);
  scene.add(sunDisc);

  scene.add(
    new THREE.HemisphereLight(
      theme.hemiSkyHex,
      theme.hemiGroundHex,
      theme.hemiIntensity,
    ),
  );

  const sunLight = new THREE.DirectionalLight(theme.sunHex, theme.sunIntensity);
  sunLight.position.set(...theme.sunPosition);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = Math.max(340, trackMeta.maxExtent * 3.2);
  const shadowSpan = Math.max(85, trackMeta.maxExtent * 1.15);
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const rim = new THREE.DirectionalLight(theme.rimHex, theme.rimIntensity);
  rim.position.set(-theme.sunPosition[0] * 0.7, 22, -theme.sunPosition[2] * 0.7);
  scene.add(rim);

  const groundTexture = theme.outdoor
    ? createOutdoorGroundTexture(
        theme,
        Math.max(22, Math.round(groundSize / 15)),
      )
    : createStudioFloorTexture(theme.groundBaseCss, theme.groundAccentCss);
  if (groundTexture) disposables.push(groundTexture);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({
      color: groundTexture ? 0xffffff : theme.groundFallbackHex,
      map: groundTexture,
      roughness: theme.outdoor ? 0.96 : 0.92,
      metalness: 0.04,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  const asphalt = new THREE.MeshStandardMaterial({
    color: theme.asphaltHex,
    roughness: 0.84,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const trackMesh = createTrackBand(
    trackId,
    0,
    trackMeta.halfWidth * 2,
    0.02,
    asphalt,
  );
  trackMesh.receiveShadow = true;
  scene.add(trackMesh);

  scene.add(createAlternatingCurbs(trackId, trackMeta.halfWidth, theme));

  const edgeLineMaterial = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const edgeOffset = trackMeta.halfWidth - 0.95;
  scene.add(
    createTrackBand(trackId, edgeOffset, 0.34, 0.034, edgeLineMaterial),
    createTrackBand(trackId, -edgeOffset, 0.34, 0.034, edgeLineMaterial),
  );

  const outerRailMat = theme.outdoor
    ? new THREE.MeshStandardMaterial({
        color: theme.outerRailHex,
        roughness: 0.45,
        metalness: 0.35,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshBasicMaterial({
        color: theme.outerRailHex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
  const innerRailMat = theme.outdoor
    ? new THREE.MeshStandardMaterial({
        color: theme.innerRailHex,
        roughness: 0.45,
        metalness: 0.35,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshBasicMaterial({
        color: theme.innerRailHex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });

  const outerRail = createTrackBand(
    trackId,
    trackMeta.halfWidth - 0.1,
    0.18,
    0.16,
    outerRailMat,
  );
  const innerRail = createTrackBand(
    trackId,
    -(trackMeta.halfWidth - 0.1),
    0.18,
    0.16,
    innerRailMat,
  );
  outerRail.castShadow = true;
  innerRail.castShadow = true;
  scene.add(outerRail, innerRail);

  const dashCount = Math.max(84, Math.round(trackMeta.totalLength / 5.2));
  const dashMaterial = new THREE.MeshBasicMaterial({
    color: theme.dashHex,
    transparent: true,
    opacity: theme.dashOpacity,
    depthWrite: false,
  });
  for (let i = 0; i < dashCount; i += 1) {
    if (i % 2 === 1) continue;
    const angle = (i / dashCount) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.012, 1.15),
      dashMaterial,
    );
    dash.position.set(center.x, 0.046, center.z);
    dash.rotation.y = Math.atan2(tangent.x, tangent.z);
    scene.add(dash);
  }

  const postCount = Math.max(72, Math.round(trackMeta.totalLength / 9));
  for (let i = 0; i < postCount; i += 1) {
    const angle = (i / postCount) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    for (const side of [-1, 1]) {
      const lateral = side * (trackMeta.halfWidth + 0.45);
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.56, 0.14),
        side > 0 ? outerRailMat : innerRailMat,
      );
      post.position.set(
        center.x + nx * lateral,
        0.28,
        center.z + nz * lateral,
      );
      post.castShadow = true;
      scene.add(post);
    }
  }

  scene.add(createStartLine(trackId, trackMeta.halfWidth));
  addOutdoorScenery(scene, trackId, theme, trackMeta.maxExtent, trackMeta.halfWidth);
  addTrackCrowd(scene, trackId, trackMeta.halfWidth, trackMeta.totalLength);

  if (theme.stars) {
    const stars = new THREE.BufferGeometry();
    const starPositions: number[] = [];
    for (let i = 0; i < 280; i += 1) {
      const angle = (i / 280) * Math.PI * 2;
      const radius = trackMeta.maxExtent + 20 + ((i * 37) % 85);
      starPositions.push(
        Math.cos(angle) * radius,
        18 + ((i * 53) % 45),
        Math.sin(angle) * radius * 0.85,
      );
    }
    stars.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(starPositions, 3),
    );
    scene.add(
      new THREE.Points(
        stars,
        new THREE.PointsMaterial({
          color: theme.particleHex,
          size: 0.34,
          transparent: true,
          opacity: 0.65,
        }),
      ),
    );
  }

  return {
    disposeTextures: () => {
      for (const tex of disposables) tex.dispose();
    },
  };
}
