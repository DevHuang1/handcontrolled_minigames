import * as THREE from "three";

/**
 * Generates a soft radial-glow sprite CanvasTexture so additive particles render
 * as luminous energy orbs / sparks rather than harsh square pixels.
 * Safely returns null in Node/SSR/Vitest where `document` is undefined.
 */
export function createGlowSpriteTexture(size = 64): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.22, "rgba(255, 255, 255, 0.92)");
  grad.addColorStop(0.5, "rgba(255, 255, 255, 0.35)");
  grad.addColorStop(0.82, "rgba(255, 255, 255, 0.06)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

type DebrisShard = {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  baseScale: number;
};

type LandingRipple = {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  elapsed: number;
  duration: number;
  maxScale: number;
};

export type ArenaVfxController = {
  root: THREE.Group;
  glowTexture: THREE.CanvasTexture | null;
  spawnDebris: (origin: THREE.Vector3, primaryHex: number, count?: number) => void;
  spawnFireball: (origin: THREE.Vector3) => void;
  spawnLandingRipple: (origin: THREE.Vector3, colorHex: number, maxScale?: number) => void;
  updateTelepathyTether: (
    visible: boolean,
    startWorld: THREE.Vector3,
    endWorld: THREE.Vector3,
    timeSec: number,
  ) => void;
  setCheckSquare: (worldPos: THREE.Vector3 | null) => void;
  update: (deltaSeconds: number, nowSec: number) => void;
  clearTransient: () => void;
  dispose: () => void;
};

/**
 * Robust, pooled 3D VFX system for the Sentio Chess Arena:
 * - Bouncing 3D tumbling explosion debris shards
 * - Dual-shell volumetric plasma fireball + cooling molten scorch crater
 * - Ground-hugging landing shockwave ripples for every move
 * - Curved glowing telepathy tether arc connecting robot to levitating piece
 * - Pulsing crimson King-in-Check danger beacon
 * - Atmospheric floating arena energy motes
 */
export function createArenaVfx(
  scene: THREE.Scene,
  isLowPowerDevice = false,
): ArenaVfxController {
  const root = new THREE.Group();
  root.name = "arena-vfx-root";
  scene.add(root);

  const glowTexture = createGlowSpriteTexture(64);
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  // --- 1. Pooled 3D Tumbling & Bouncing Debris Shards ---
  const debrisCount = isLowPowerDevice ? 18 : 34;
  const shardGeo = new THREE.OctahedronGeometry(0.11, 0);
  ownedGeometries.push(shardGeo);
  const debrisPool: DebrisShard[] = [];
  let debrisCursor = 0;

  for (let i = 0; i < debrisCount; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff6b2b,
      emissive: 0xff3b30,
      emissiveIntensity: 1.4,
      roughness: 0.3,
      metalness: 0.4,
    });
    ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(shardGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    debrisPool.push({
      mesh,
      mat,
      active: false,
      life: 0,
      maxLife: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      baseScale: 1,
    });
  }

  function spawnDebris(origin: THREE.Vector3, primaryHex: number, count = 20) {
    const n = Math.min(count, debrisPool.length);
    for (let i = 0; i < n; i++) {
      const shard = debrisPool[debrisCursor];
      debrisCursor = (debrisCursor + 1) % debrisPool.length;
      shard.active = true;
      shard.maxLife = 0.75 + Math.random() * 0.75;
      shard.life = shard.maxLife;
      shard.baseScale = 0.55 + Math.random() * 0.9;
      shard.mesh.visible = true;
      shard.mesh.position.set(
        origin.x + (Math.random() - 0.5) * 0.25,
        origin.y + 0.15 + Math.random() * 0.35,
        origin.z + (Math.random() - 0.5) * 0.25,
      );
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.6 + Math.random() * 3.4;
      shard.vx = Math.cos(angle) * speed;
      shard.vy = 2.4 + Math.random() * 3.8;
      shard.vz = Math.sin(angle) * speed;
      shard.rx = (Math.random() - 0.5) * 14;
      shard.ry = (Math.random() - 0.5) * 14;
      shard.rz = (Math.random() - 0.5) * 14;
      shard.mat.color.setHex(i % 3 === 0 ? 0x1e2028 : primaryHex);
      shard.mat.emissive.setHex(i % 2 === 0 ? 0xff4d1a : 0xfbbf24);
      shard.mat.emissiveIntensity = 1.8;
      shard.mesh.scale.set(
        shard.baseScale * (0.7 + Math.random() * 0.6),
        shard.baseScale * (0.5 + Math.random() * 0.5),
        shard.baseScale * (0.7 + Math.random() * 0.6),
      );
    }
  }

  // --- 2. Volumetric Plasma Fireball + Cooling Molten Crater ---
  const fireballCoreGeo = new THREE.SphereGeometry(0.45, 20, 16);
  const fireballOuterGeo = new THREE.SphereGeometry(0.62, 20, 16);
  const craterGeo = new THREE.RingGeometry(0.06, 0.48, 28);
  ownedGeometries.push(fireballCoreGeo, fireballOuterGeo, craterGeo);

  const fireballCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireballOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff5500,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const craterMat = new THREE.MeshBasicMaterial({
    color: 0xff4500,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(fireballCoreMat, fireballOuterMat, craterMat);

  const fireballCore = new THREE.Mesh(fireballCoreGeo, fireballCoreMat);
  const fireballOuter = new THREE.Mesh(fireballOuterGeo, fireballOuterMat);
  const craterMesh = new THREE.Mesh(craterGeo, craterMat);
  craterMesh.rotation.x = -Math.PI / 2;
  fireballCore.visible = false;
  fireballOuter.visible = false;
  craterMesh.visible = false;
  root.add(fireballCore, fireballOuter, craterMesh);

  let fireballElapsed = -1;
  const FIREBALL_DURATION = 0.48;
  let craterElapsed = -1;
  const CRATER_DURATION = 2.8;

  function spawnFireball(origin: THREE.Vector3) {
    fireballElapsed = 0;
    craterElapsed = 0;
    fireballCore.position.set(origin.x, 0.42, origin.z);
    fireballOuter.position.set(origin.x, 0.42, origin.z);
    craterMesh.position.set(origin.x, 0.045, origin.z);
    fireballCore.visible = true;
    fireballOuter.visible = true;
    craterMesh.visible = true;
  }

  // --- 3. Pooled Ground-Hugging Landing Shockwave Ripples ---
  const rippleGeo = new THREE.RingGeometry(0.28, 0.4, 32);
  ownedGeometries.push(rippleGeo);
  const ripplePool: LandingRipple[] = [];
  let rippleCursor = 0;
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    root.add(mesh);
    ripplePool.push({
      mesh,
      mat,
      active: false,
      elapsed: 0,
      duration: 0.55,
      maxScale: 2.3,
    });
  }

  function spawnLandingRipple(origin: THREE.Vector3, colorHex: number, maxScale = 2.3) {
    const ripple = ripplePool[rippleCursor];
    rippleCursor = (rippleCursor + 1) % ripplePool.length;
    ripple.active = true;
    ripple.elapsed = 0;
    ripple.duration = 0.55;
    ripple.maxScale = maxScale;
    ripple.mat.color.setHex(colorHex);
    ripple.mat.opacity = 0.88;
    ripple.mesh.position.set(origin.x, 0.055, origin.z);
    ripple.mesh.scale.setScalar(0.5);
    ripple.mesh.visible = true;
  }

  // --- 4. Curved Psychic Telepathy Tether Arc ---
  const tetherSegments = 20;
  const tetherPositions = new Float32Array((tetherSegments + 1) * 3);
  const tetherGeo = new THREE.BufferGeometry();
  tetherGeo.setAttribute("position", new THREE.BufferAttribute(tetherPositions, 3));
  ownedGeometries.push(tetherGeo);
  const tetherMat = new THREE.LineBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(tetherMat);
  const tetherLine = new THREE.Line(tetherGeo, tetherMat);
  tetherLine.frustumCulled = false;
  tetherLine.visible = false;
  root.add(tetherLine);

  function updateTelepathyTether(
    visible: boolean,
    startWorld: THREE.Vector3,
    endWorld: THREE.Vector3,
    timeSec: number,
  ) {
    tetherLine.visible = visible;
    if (!visible) return;
    const midX = (startWorld.x + endWorld.x) * 0.5;
    const midY = Math.max(startWorld.y, endWorld.y) + 0.85;
    const midZ = (startWorld.z + endWorld.z) * 0.5;
    for (let i = 0; i <= tetherSegments; i++) {
      const t = i / tetherSegments;
      const inv = 1 - t;
      const wave = Math.sin(t * Math.PI * 4 - timeSec * 14) * 0.09 * Math.sin(t * Math.PI);
      const x = inv * inv * startWorld.x + 2 * inv * t * midX + t * t * endWorld.x + wave;
      const y = inv * inv * startWorld.y + 2 * inv * t * midY + t * t * endWorld.y + Math.abs(wave) * 0.4;
      const z = inv * inv * startWorld.z + 2 * inv * t * midZ + t * t * endWorld.z;
      tetherPositions[i * 3] = x;
      tetherPositions[i * 3 + 1] = y;
      tetherPositions[i * 3 + 2] = z;
    }
    tetherGeo.attributes.position.needsUpdate = true;
    tetherMat.opacity = 0.65 + Math.sin(timeSec * 16) * 0.25;
  }

  // --- 5. King-in-Check Pulsing Crimson Danger Beacon ---
  const checkGroup = new THREE.Group();
  checkGroup.visible = false;
  const checkPillarGeo = new THREE.CylinderGeometry(0.42, 0.46, 1.8, 24, 1, true);
  const checkRingGeo = new THREE.TorusGeometry(0.5, 0.032, 10, 32);
  ownedGeometries.push(checkPillarGeo, checkRingGeo);
  const checkPillarMat = new THREE.MeshBasicMaterial({
    color: 0xff2a55,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const checkRingMat = new THREE.MeshBasicMaterial({
    color: 0xff3b5c,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(checkPillarMat, checkRingMat);
  const checkPillar = new THREE.Mesh(checkPillarGeo, checkPillarMat);
  checkPillar.position.y = 0.92;
  const checkRing = new THREE.Mesh(checkRingGeo, checkRingMat);
  checkRing.rotation.x = Math.PI / 2;
  checkRing.position.y = 0.14;
  checkGroup.add(checkPillar, checkRing);
  root.add(checkGroup);

  function setCheckSquare(worldPos: THREE.Vector3 | null) {
    if (!worldPos) {
      checkGroup.visible = false;
      return;
    }
    checkGroup.position.set(worldPos.x, 0.02, worldPos.z);
    checkGroup.visible = true;
  }

  // --- 6. Atmospheric Floating Arena Energy Motes ---
  const moteCount = isLowPowerDevice ? 36 : 72;
  const motePositions = new Float32Array(moteCount * 3);
  const moteColors = new Float32Array(moteCount * 3);
  const moteAngles = new Float32Array(moteCount);
  const moteRadii = new Float32Array(moteCount);
  const moteHeights = new Float32Array(moteCount);
  const moteSpeeds = new Float32Array(moteCount);
  const moteColorA = new THREE.Color(0x38bdf8);
  const moteColorB = new THREE.Color(0xfbbf24);

  for (let i = 0; i < moteCount; i++) {
    moteAngles[i] = (i / moteCount) * Math.PI * 2 + Math.random() * 0.4;
    moteRadii[i] = 4.6 + Math.random() * 4.4;
    moteHeights[i] = 0.4 + Math.random() * 4.2;
    moteSpeeds[i] = (0.06 + Math.random() * 0.1) * (i % 2 === 0 ? 1 : -1);
    const c = i % 3 === 0 ? moteColorB : moteColorA;
    moteColors[i * 3] = c.r;
    moteColors[i * 3 + 1] = c.g;
    moteColors[i * 3 + 2] = c.b;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute("color", new THREE.BufferAttribute(moteColors, 3));
  ownedGeometries.push(moteGeo);
  const moteMat = new THREE.PointsMaterial({
    size: 0.14,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...(glowTexture ? { map: glowTexture } : {}),
  });
  ownedMaterials.push(moteMat);
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  root.add(motePoints);

  function update(deltaSeconds: number, nowSec: number) {
    // Update bouncing 3D debris shards
    for (const shard of debrisPool) {
      if (!shard.active) continue;
      shard.life -= deltaSeconds;
      if (shard.life <= 0) {
        shard.active = false;
        shard.mesh.visible = false;
        continue;
      }
      shard.vy -= 11.5 * deltaSeconds;
      shard.mesh.position.x += shard.vx * deltaSeconds;
      shard.mesh.position.y += shard.vy * deltaSeconds;
      shard.mesh.position.z += shard.vz * deltaSeconds;
      // Bounce off the chessboard plane
      if (shard.mesh.position.y < 0.08) {
        shard.mesh.position.y = 0.08;
        shard.vy = Math.abs(shard.vy) * 0.42;
        shard.vx *= 0.72;
        shard.vz *= 0.72;
      }
      shard.mesh.rotation.x += shard.rx * deltaSeconds;
      shard.mesh.rotation.y += shard.ry * deltaSeconds;
      shard.mesh.rotation.z += shard.rz * deltaSeconds;
      const lifeRatio = shard.life / shard.maxLife;
      shard.mesh.scale.setScalar(shard.baseScale * Math.min(1, lifeRatio * 1.4));
      shard.mat.emissiveIntensity = lifeRatio * 1.9;
    }

    // Update volumetric fireball
    if (fireballElapsed >= 0) {
      fireballElapsed += deltaSeconds;
      const t = fireballElapsed / FIREBALL_DURATION;
      if (t >= 1) {
        fireballElapsed = -1;
        fireballCore.visible = false;
        fireballOuter.visible = false;
      } else {
        const expand = 0.4 + Math.sin(t * Math.PI * 0.5) * 2.1;
        fireballCore.scale.setScalar(expand * 0.75);
        fireballOuter.scale.setScalar(expand * 1.15);
        fireballCoreMat.opacity = Math.max(0, (1 - t * 1.35) * 0.98);
        fireballOuterMat.opacity = Math.max(0, (1 - t) * 0.82);
      }
    }

    // Update cooling molten scorch crater
    if (craterElapsed >= 0) {
      craterElapsed += deltaSeconds;
      const t = craterElapsed / CRATER_DURATION;
      if (t >= 1) {
        craterElapsed = -1;
        craterMesh.visible = false;
      } else {
        craterMat.opacity = (1 - t) * (0.55 + Math.sin(nowSec * 9) * 0.12);
        craterMesh.scale.setScalar(1.0 + Math.sin(t * Math.PI) * 0.14);
      }
    }

    // Update landing ripples
    for (const ripple of ripplePool) {
      if (!ripple.active) continue;
      ripple.elapsed += deltaSeconds;
      const t = ripple.elapsed / ripple.duration;
      if (t >= 1) {
        ripple.active = false;
        ripple.mesh.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        ripple.mesh.scale.setScalar(0.55 + ease * ripple.maxScale);
        ripple.mat.opacity = (1 - t) * 0.88;
      }
    }

    // Update King-in-Check danger beacon
    if (checkGroup.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 7.5);
      checkPillarMat.opacity = 0.14 + pulse * 0.18;
      checkRingMat.opacity = 0.65 + pulse * 0.35;
      checkRing.scale.setScalar(0.95 + pulse * 0.16);
      checkRing.rotation.z += deltaSeconds * 3.2;
    }

    // Update floating ambient arena motes
    for (let i = 0; i < moteCount; i++) {
      const a = moteAngles[i] + nowSec * moteSpeeds[i];
      const r = moteRadii[i];
      motePositions[i * 3] = Math.cos(a) * r;
      motePositions[i * 3 + 1] = moteHeights[i] + Math.sin(nowSec * 0.9 + i) * 0.28;
      motePositions[i * 3 + 2] = Math.sin(a) * r;
    }
    moteGeo.attributes.position.needsUpdate = true;
  }

  function clearTransient() {
    tetherLine.visible = false;
    fireballElapsed = -1;
    fireballCore.visible = false;
    fireballOuter.visible = false;
  }

  function dispose() {
    scene.remove(root);
    for (const geo of ownedGeometries) geo.dispose();
    for (const mat of ownedMaterials) mat.dispose();
    glowTexture?.dispose();
  }

  return {
    root,
    glowTexture,
    spawnDebris,
    spawnFireball,
    spawnLandingRipple,
    updateTelepathyTether,
    setCheckSquare,
    update,
    clearTransient,
    dispose,
  };
}

export type SpriteBurstPool = {
  root: THREE.Group;
  burst: (
    origin: THREE.Vector3,
    colorHex: number,
    options?: {
      count?: number;
      speed?: number;
      life?: number;
      size?: number;
      gravity?: number;
      spreadY?: number;
    },
  ) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

type BurstParticle = {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
};

/**
 * Pooled additive glow-sprite bursts for lightweight arenas (Air Hockey puck
 * trail/impacts/goals, Checkers captures/crowns). One shared glow texture,
 * round-robin reuse, zero allocation during play.
 */
export function createSpriteBurstPool(
  scene: THREE.Scene,
  options?: { capacity?: number; lowPower?: boolean },
): SpriteBurstPool {
  const capacity = options?.lowPower
    ? 28
    : Math.max(8, options?.capacity ?? 56);
  const root = new THREE.Group();
  root.name = "sprite-burst-pool";
  scene.add(root);

  const glowTexture = createGlowSpriteTexture(64);
  const particles: BurstParticle[] = [];
  for (let i = 0; i < capacity; i += 1) {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture ?? undefined,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    root.add(sprite);
    particles.push({
      sprite,
      mat,
      active: false,
      life: 0,
      maxLife: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      baseScale: 0.3,
    });
  }
  let cursor = 0;

  function burst(
    origin: THREE.Vector3,
    colorHex: number,
    burstOptions?: {
      count?: number;
      speed?: number;
      life?: number;
      size?: number;
      gravity?: number;
      spreadY?: number;
    },
  ) {
    const count = Math.max(
      1,
      Math.min(burstOptions?.count ?? 10, particles.length),
    );
    const speed = burstOptions?.speed ?? 1.6;
    const life = Math.max(0.05, burstOptions?.life ?? 0.45);
    const size = burstOptions?.size ?? 0.32;
    const gravity = burstOptions?.gravity ?? 1.2;
    const spreadY = burstOptions?.spreadY ?? 0.55;
    for (let i = 0; i < count; i += 1) {
      const particle = particles[cursor];
      cursor = (cursor + 1) % particles.length;
      const angle = Math.random() * Math.PI * 2;
      const radial = speed * (0.25 + Math.random() * 0.75);
      particle.active = true;
      particle.life = 0;
      particle.maxLife = life * (0.7 + Math.random() * 0.6);
      particle.vx = Math.cos(angle) * radial;
      particle.vz = Math.sin(angle) * radial;
      particle.vy = (Math.random() * 2 - 1 + spreadY) * speed * 0.55;
      particle.gravity = gravity;
      particle.baseScale = size * (0.6 + Math.random() * 0.8);
      particle.mat.color.setHex(colorHex);
      particle.mat.opacity = 0.9;
      particle.sprite.position.copy(origin);
      particle.sprite.scale.setScalar(particle.baseScale);
      particle.sprite.visible = true;
    }
  }

  function update(dt: number) {
    const step = Math.min(0.05, Math.max(0, dt));
    for (const particle of particles) {
      if (!particle.active) continue;
      particle.life += step;
      if (particle.life >= particle.maxLife) {
        particle.active = false;
        particle.sprite.visible = false;
        particle.mat.opacity = 0;
        continue;
      }
      particle.vy -= particle.gravity * step;
      const drag = Math.exp(-1.6 * step);
      particle.vx *= drag;
      particle.vz *= drag;
      particle.sprite.position.x += particle.vx * step;
      particle.sprite.position.y += particle.vy * step;
      particle.sprite.position.z += particle.vz * step;
      const t = particle.life / particle.maxLife;
      particle.mat.opacity = 0.9 * (1 - t);
      particle.sprite.scale.setScalar(
        particle.baseScale * (1.25 - 0.55 * t),
      );
    }
  }

  function dispose() {
    scene.remove(root);
    for (const particle of particles) particle.mat.dispose();
    glowTexture?.dispose();
  }

  return { root, burst, update, dispose };
}
